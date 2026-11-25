import type { MachineProfile } from "../machine/profile";
import type { GrblTransport, GrblTransportEvent } from "./transport";

export type SessionState =
  | "Disconnected"
  | "Connecting"
  | "Idle"
  | "Run"
  | "Hold"
  | "Alarm"
  | "Error"
  | "Interrupted";

export interface GrblLogEntry {
  id: number;
  direction: "TX" | "RX" | "SYS";
  text: string;
}
export interface GrblSnapshot {
  state: SessionState;
  connected: boolean;
  mpos: { x: number; y: number; z: number };
  wpos: { x: number; y: number; z: number };
  bufferUsed: number;
  bufferSize: number;
  bufferIndicative: boolean;
  positionConfirmed: boolean;
  completed: number;
  total: number;
  progress: number;
  requiresReload: boolean;
  log: GrblLogEntry[];
}

const executableLines = (text: string) =>
  text
    .split(/\r?\n/)
    .map((line) => line.replace(/\([^()]*\)/g, "").split(";")[0].trim())
    .filter(Boolean);

export class GrblSession {
  private listeners = new Set<(snapshot: GrblSnapshot) => void>();
  private unsubscribe: (() => void) | null = null;
  private receiveBuffer = "";
  private queue: string[] = [];
  private pending: { line: string; bytes: number }[] = [];
  private log: GrblLogEntry[] = [];
  private sequence = 0;
  private state: SessionState = "Disconnected";
  private mpos = { x: 0, y: 0, z: 0 };
  private wpos = { x: 0, y: 0, z: 0 };
  private completed = 0;
  private total = 0;
  private requiresReload = false;
  private positionConfirmed = false;

  constructor(
    private transport: GrblTransport,
    private profile: MachineProfile,
  ) {}

  subscribe(listener: (snapshot: GrblSnapshot) => void) {
    this.listeners.add(listener);
    listener(this.snapshot());
    return () => this.listeners.delete(listener);
  }

  snapshot(): GrblSnapshot {
    const used = this.pending.reduce((sum, item) => sum + item.bytes, 0);
    const bufferSize = this.profile.rxBuffer ?? 128;
    return {
      state: this.state,
      connected: this.transport.connected,
      mpos: { ...this.mpos },
      wpos: { ...this.wpos },
      bufferUsed: used,
      bufferSize,
      bufferIndicative: this.profile.rxBuffer === null,
      positionConfirmed: this.positionConfirmed,
      completed: this.completed,
      total: this.total,
      progress: this.total ? this.completed / this.total : 0,
      requiresReload: this.requiresReload,
      log: [...this.log],
    };
  }

  private publish() {
    const snapshot = this.snapshot();
    for (const listener of this.listeners) listener(snapshot);
  }

  private record(direction: GrblLogEntry["direction"], text: string) {
    this.log.push({ id: ++this.sequence, direction, text });
    this.log = this.log.slice(-300);
  }

  async connect() {
    if (this.transport.connected) return;
    this.state = "Connecting";
    this.record("SYS", "Connexion au contrôleur virtuel");
    this.unsubscribe = this.transport.subscribe((event) => this.receive(event));
    this.publish();
    await this.transport.connect();
  }

  async disconnect(reason = "Déconnexion virtuelle") {
    await this.transport.disconnect(reason);
  }

  private receive(event: GrblTransportEvent) {
    if (event.type === "disconnected") {
      this.record("SYS", event.reason);
      this.state = "Disconnected";
      this.queue = [];
      this.pending = [];
      this.requiresReload = true;
      this.positionConfirmed = false;
      this.publish();
      return;
    }
    this.receiveBuffer += event.data;
    while (/\r?\n/.test(this.receiveBuffer)) {
      const split = this.receiveBuffer.search(/\r?\n/),
        line = this.receiveBuffer.slice(0, split),
        newline = this.receiveBuffer.slice(split).match(/^\r?\n/)![0];
      this.receiveBuffer = this.receiveBuffer.slice(split + newline.length);
      if (line) this.receiveLine(line);
    }
  }

  private receiveLine(line: string) {
    this.record("RX", line);
    if (/^Grbl\s/i.test(line)) {
      this.state = "Idle";
      this.queue = [];
      this.pending = [];
      if (this.completed || this.total) this.requiresReload = true;
      this.positionConfirmed = false;
    } else if (line === "ok") {
      if (this.pending.length) {
        this.pending.shift();
        this.completed++;
      }
      if (this.state === "Run") void this.pump();
      if (!this.queue.length && !this.pending.length && this.state === "Run")
        this.state = "Idle";
    } else if (/^error:/i.test(line)) {
      this.state = "Error";
      this.queue = [];
      this.requiresReload = true;
    } else if (/^ALARM:/i.test(line)) {
      this.state = "Alarm";
      this.queue = [];
      this.requiresReload = true;
    } else if (line.startsWith("<")) this.parseStatus(line);
    this.publish();
  }

  private parseStatus(line: string) {
    const state = /^<([^|>]+)/.exec(line)?.[1];
    if (state === "Hold") this.state = "Hold";
    else if (state === "Alarm") this.state = "Alarm";
    else if (state === "Run" && this.state !== "Interrupted") this.state = "Run";
    else if (state === "Idle" && !this.queue.length && !this.pending.length)
      this.state = "Idle";
    const parse = (label: string) => {
      const values = new RegExp(`${label}:([+-]?[\\d.]+),([+-]?[\\d.]+),([+-]?[\\d.]+)`).exec(line);
      return values
        ? { x: Number(values[1]), y: Number(values[2]), z: Number(values[3]) }
        : null;
    };
    this.mpos = parse("MPos") ?? this.mpos;
    this.wpos = parse("WPos") ?? this.wpos;
  }

  load(text: string) {
    if (this.state === "Run" || this.state === "Hold")
      throw new Error("Impossible de remplacer un programme en cours");
    this.queue = executableLines(text);
    if (!this.queue.length) throw new Error("Programme G-Code vide");
    this.pending = [];
    this.completed = 0;
    this.total = this.queue.length;
    this.requiresReload = false;
    this.record("SYS", `${this.total} ligne(s) chargée(s)`);
    this.publish();
  }

  async start() {
    if (!this.transport.connected) throw new Error("Contrôleur virtuel déconnecté");
    if (this.requiresReload) throw new Error("Rechargement explicite du programme requis");
    if (!this.queue.length && !this.pending.length)
      throw new Error("Aucun programme chargé");
    if (["Alarm", "Error", "Interrupted"].includes(this.state))
      throw new Error(`Démarrage interdit dans l’état ${this.state}`);
    this.state = "Run";
    await this.pump();
  }

  private async pump() {
    if (this.state !== "Run") return;
    let used = this.pending.reduce((sum, item) => sum + item.bytes, 0);
    while (this.queue.length) {
      const line = this.queue[0],
        bytes = new TextEncoder().encode(`${line}\n`).length;
      const bufferSize = this.profile.rxBuffer ?? 128;
      if (bytes > bufferSize)
        throw new Error("Ligne supérieure au buffer GRBL déclaré");
      if (used + bytes > bufferSize) break;
      this.queue.shift();
      this.pending.push({ line, bytes });
      used += bytes;
      this.record("TX", line);
      await this.transport.writeLine(line);
      if (!this.transport.connected || this.state !== "Run") break;
    }
    this.publish();
  }

  async pause() {
    if (this.state !== "Run") return;
    await this.transport.writeRealtime("!");
    this.state = "Hold";
    this.record("SYS", "Pause virtuelle demandée (!)");
    this.publish();
  }

  async resume() {
    if (this.requiresReload) throw new Error("Reprise automatique interdite après reset ou déconnexion");
    if (this.state !== "Hold") throw new Error("Aucun programme virtuel en pause");
    this.state = "Run";
    await this.transport.writeRealtime("~");
    await this.pump();
  }

  async interrupt() {
    if (this.transport.connected) await this.transport.writeRealtime("!");
    this.queue = [];
    this.pending = [];
    this.state = "Interrupted";
    this.requiresReload = true;
    this.positionConfirmed = false;
    this.record("SYS", "Interruption logicielle — ce n’est pas un arrêt d’urgence physique");
    this.publish();
  }

  async reset() {
    if (!this.transport.connected) return;
    this.queue = [];
    this.pending = [];
    this.requiresReload = true;
    this.positionConfirmed = false;
    this.record("SYS", "Reset virtuel — reprise automatique interdite");
    await this.transport.writeRealtime("reset");
    this.publish();
  }

  async poll() {
    if (this.transport.connected) await this.transport.writeRealtime("?");
  }

  async jog(axis: "X" | "Y" | "Z", distance: number, feed: number) {
    if (!this.transport.connected || this.state !== "Idle")
      throw new Error("Jog virtuel autorisé uniquement en état Idle");
    if (!Number.isFinite(distance) || distance === 0 || Math.abs(distance) > 100)
      throw new Error("Pas de jog invalide");
    if (!Number.isFinite(feed) || feed < 1 || feed > 10_000)
      throw new Error("Vitesse de jog invalide");
    const declaredMax = axis === "Z" ? this.profile.maxFeedZ : this.profile.maxFeedXY;
    if (declaredMax !== null && feed > declaredMax)
      throw new Error("Vitesse de jog supérieure à la limite du profil");
    const line = `$J=G91 G21 ${axis}${distance.toFixed(3)} F${feed.toFixed(0)}`;
    this.record("TX", line);
    await this.transport.writeLine(line);
  }

  async cancelJog() {
    if (!this.transport.connected) throw new Error("Contrôleur virtuel déconnecté");
    await this.transport.writeRealtime("jog-cancel");
    this.record("SYS", "Annulation du jog virtuel demandée");
    this.publish();
  }

  confirmPosition() {
    if (!this.transport.connected || this.state !== "Idle")
      throw new Error("Confirmation de position autorisée uniquement en état Idle");
    this.positionConfirmed = true;
    this.record("SYS", "Position et espace disponibles confirmés manuellement — simulation uniquement");
    this.publish();
  }

  async returnToWorkOrigin(clearance: number) {
    if (!this.transport.connected || this.state !== "Idle")
      throw new Error("Retour origine autorisé uniquement en état Idle");
    if (!this.positionConfirmed)
      throw new Error("Confirmer manuellement la position et l’espace disponible avant le retour");
    if (!Number.isFinite(clearance) || clearance <= 0 || clearance > 100)
      throw new Error("Hauteur de dégagement invalide");
    if (this.profile.limitsZ && (clearance < this.profile.limitsZ.min || clearance > this.profile.limitsZ.max))
      throw new Error("Hauteur de dégagement hors limites du profil");
    for (const line of ["G90 G21", `G0 Z${clearance.toFixed(3)}`, "G0 X0 Y0"]) {
      this.record("TX", line);
      await this.transport.writeLine(line);
    }
    this.record("SYS", "Retour virtuel à XY0 après dégagement Z demandé");
    this.publish();
  }

  async setWorkZero(axes: ("X" | "Y" | "Z")[]) {
    if (!this.transport.connected || this.state !== "Idle")
      throw new Error("Origine virtuelle autorisée uniquement en état Idle");
    const line = `G92 ${axes.map((axis) => `${axis}0`).join(" ")}`;
    this.record("TX", line);
    await this.transport.writeLine(line);
  }

  dispose() {
    this.unsubscribe?.();
    this.unsubscribe = null;
    this.listeners.clear();
  }
}
