import type { MachineProfile } from "../machine/profile";
import type { OperationKind } from "../project/model";
import {
  buildDiagnosticReport,
  firmwareSupportsJogAndProbe,
  READ_ONLY_GRBL_COMMANDS,
  type GrblDiagnosticReport,
  type ReadOnlyGrblCommand,
} from "./diagnostic";
import type { GrblRealtimeCommand, GrblTransport, GrblTransportEvent } from "./transport";

export type SessionState =
  | "Disconnected" | "Connecting" | "Idle" | "Jog" | "Probe"
  | "Run" | "Hold" | "Alarm" | "Error" | "Interrupted";

export interface GrblLogEntry { id: number; direction: "TX" | "RX" | "SYS"; text: string }
export interface ProbeResult { x: number; y: number; z: number; success: boolean }
export interface RealProbeRequest {
  plateThickness: number; maxTravel: number; searchFeed: number; retractHeight: number;
  doubleProbe: boolean; secondFeed: number; spindleStoppedConfirmed: boolean;
  directCopperExperimentalConfirmed: boolean;
  /** Absolute work Z for XY transfers; descent to retractHeight happens at the probe point. */
  travelHeight?: number;
}
export interface HeightMapMeasurement { x: number; y: number; machineZ: number; surfaceWorkZ: number }
export interface RealProgramAuthorization {
  analysisPassed: boolean;
  operationKind: Exclude<OperationKind, "clear">;
  referencesConfirmed: boolean;
  xyReferencePreserved: boolean;
  zReferenceConfirmed: boolean;
  pinsRemovedConfirmed: boolean;
  physicalStopReady: boolean;
  dryRun: boolean;
  spindleRotationAuthorized: boolean;
  experimentalTool: boolean;
  experimentalToolConfirmed: boolean;
  outerCutLastConfirmed: boolean;
}
export interface GrblSnapshot {
  state: SessionState; connected: boolean; transportKind: GrblTransport["kind"];
  firmware: string | null; firmwareCompatible: boolean;
  mpos: { x: number; y: number; z: number }; wpos: { x: number; y: number; z: number };
  probeActive: boolean | null; lastProbe: ProbeResult | null;
  bufferUsed: number; bufferSize: number; bufferIndicative: boolean;
  positionConfirmed: boolean; realMotionArmed: boolean; commandInFlight: boolean;
  workOriginReady: boolean;
  workXYReady: boolean;
  stoppingManufacturing: boolean;
  programNeedsStop: boolean;
  probeNeedsStop: boolean;
  diagnosticCompleted: boolean;
  completed: number; sent: number; executedConfirmed: number; total: number; progress: number;
  awaitingIdle: boolean; requiresReload: boolean; log: GrblLogEntry[];
}

const executableLines = (text: string) => text.split(/\r?\n/)
  .map((line) => line.replace(/\([^()]*\)/g, "").split(";")[0].trim()).filter(Boolean);
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const statusVector = (frame: string, field: "MPos" | "WPos" | "WCO") => {
  const match = new RegExp(`\\|${field}:([+-]?[\\d.]+),([+-]?[\\d.]+),([+-]?[\\d.]+)`).exec(frame);
  if (!match) return null;
  const values = match.slice(1).map(Number);
  return values.every(Number.isFinite) ? values : null;
};
const statusPositions = (frame: string) => {
  const machine = statusVector(frame, "MPos");
  const work = statusVector(frame, "WPos");
  const offset = statusVector(frame, "WCO");
  return {
    machine: machine ?? (work && offset ? work.map((value, axis) => value + offset[axis]) : null),
    work: work ?? (machine && offset ? machine.map((value, axis) => value - offset[axis]) : null),
  };
};
const samePosition = (before: number[], after: number[]) =>
  before.every((value, axis) => Math.abs(value - after[axis]) <= 0.002);
interface ResponseWaiter {
  lines: string[]; accept: (line: string) => boolean; resolve: (lines: string[]) => void;
  reject: (error: Error) => void; timer: ReturnType<typeof setTimeout>;
}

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
  private probeActive: boolean | null = null;
  private lastProbe: ProbeResult | null = null;
  private firmware: string | null = null;
  private completed = 0;
  private total = 0;
  private requiresReload = false;
  private positionConfirmed = false;
  private realMotionArmed = false;
  private workZeroAxes = new Set<"X" | "Y" | "Z">();
  private stoppingManufacturing = false;
  private commandInFlight = false;
  private diagnosticCompleted = false;
  private startupBlocksEmpty = false;
  private reportsInches = false;
  private mappingCancelRequested = false;
  private probingActive = false;
  private probeNeedsStop = false;
  private recoverableProbeAlarm = false;
  private waiter: ResponseWaiter | null = null;
  private realProgramAuthorized = false;
  private programNeedsStop = false;
  private awaitingProgramIdle = false;
  private executedConfirmed = 0;
  private finalPollTimer: ReturnType<typeof setTimeout> | null = null;
  private lastStartupAt = 0;
  private startupCount = 0;

  constructor(private transport: GrblTransport, private profile: MachineProfile) {}

  updateProfile(profile: MachineProfile) { this.profile = profile; this.publish() }

  subscribe(listener: (snapshot: GrblSnapshot) => void) {
    this.listeners.add(listener); listener(this.snapshot()); return () => this.listeners.delete(listener);
  }
  snapshot(): GrblSnapshot {
    const used = this.pending.reduce((sum, item) => sum + item.bytes, 0), bufferSize = this.profile.rxBuffer ?? 128;
    return {
      state: this.state, connected: this.transport.connected, transportKind: this.transport.kind,
      firmware: this.firmware, firmwareCompatible: firmwareSupportsJogAndProbe(this.firmware),
      mpos: { ...this.mpos }, wpos: { ...this.wpos }, probeActive: this.probeActive,
      lastProbe: this.lastProbe ? { ...this.lastProbe } : null,
      bufferUsed: used, bufferSize, bufferIndicative: this.profile.rxBuffer === null,
      positionConfirmed: this.positionConfirmed, realMotionArmed: this.realMotionArmed,
      workOriginReady: this.workZeroAxes.size === 3,
      workXYReady: this.workZeroAxes.has("X") && this.workZeroAxes.has("Y"),
      stoppingManufacturing: this.stoppingManufacturing,
      programNeedsStop: this.programNeedsStop,
      probeNeedsStop: this.probeNeedsStop || this.probingActive,
      commandInFlight: this.commandInFlight, diagnosticCompleted: this.diagnosticCompleted,
      completed: this.completed, sent: this.total - this.queue.length,
      executedConfirmed: this.executedConfirmed, total: this.total,
      progress: this.total ? this.completed / this.total : 0, requiresReload: this.requiresReload, log: [...this.log],
      awaitingIdle: this.awaitingProgramIdle,
    };
  }
  private publish() { const snapshot = this.snapshot(); for (const listener of this.listeners) listener(snapshot) }
  private record(direction: GrblLogEntry["direction"], text: string) {
    this.log.push({ id: ++this.sequence, direction, text }); this.log = this.log.slice(-500);
  }
  private disarm(reason?: string) {
    this.recoverableProbeAlarm = false;
    this.workZeroAxes.clear();
    this.realMotionArmed = false; this.positionConfirmed = false; if (reason) this.record("SYS", reason);
  }
  private clearFinalPoll() {
    if (this.finalPollTimer) clearTimeout(this.finalPollTimer);
    this.finalPollTimer = null;
  }
  private scheduleFinalPoll() {
    if (!this.awaitingProgramIdle || this.finalPollTimer || !this.transport.connected) return;
    this.finalPollTimer = setTimeout(async () => {
      this.finalPollTimer = null;
      if (!this.awaitingProgramIdle || !this.transport.connected) return;
      try { await this.transport.writeRealtime("?") } catch { return }
      this.scheduleFinalPoll();
    }, 200);
  }
  private failProgram(reason: string) {
    this.queue = []; this.pending = []; this.requiresReload = true;
    this.awaitingProgramIdle = false; this.realProgramAuthorized = false; this.clearFinalPoll();
    this.disarm(reason);
  }

  async connect() {
    if (this.transport.connected) return;
    this.state = "Connecting"; this.disarm(); this.diagnosticCompleted = false;
    this.startupBlocksEmpty = false;
    this.programNeedsStop = false;
    this.probeNeedsStop = false;
    this.mappingCancelRequested = false;
    this.reportsInches = false;
    this.record("SYS", this.transport.kind === "virtual" ? "Connexion au contrôleur virtuel" : "Ouverture manuelle du port USB — aucune commande automatique");
    this.unsubscribe = this.transport.subscribe((event) => this.receive(event)); this.publish();
    try {
      await this.transport.connect();
      if (this.state === "Connecting") this.state = "Idle";
      this.record("SYS", "Transport connecté — position absolue non fiable"); this.publish();
    } catch (error) {
      this.state = "Disconnected"; this.unsubscribe?.(); this.unsubscribe = null; this.publish(); throw error;
    }
  }
  async disconnect(reason = this.transport.kind === "virtual" ? "Déconnexion virtuelle" : "Déconnexion USB demandée") {
    this.disarm("Références et armement invalidés par la déconnexion"); await this.transport.disconnect(reason);
  }
  private rejectWaiter(error: Error) {
    if (!this.waiter) return; const waiter = this.waiter; this.waiter = null; clearTimeout(waiter.timer); waiter.reject(error);
  }
  private receive(event: GrblTransportEvent) {
    if (event.type === "disconnected") {
      this.record("SYS", event.reason); this.state = "Disconnected"; this.queue = []; this.pending = [];
      this.failProgram("Aucune reprise automatique après perte de connexion");
      this.diagnosticCompleted = false;
      this.probeNeedsStop = false;
      this.rejectWaiter(new Error(event.reason)); this.commandInFlight = false; this.publish(); return;
    }
    this.receiveBuffer += event.data;
    while (/\r?\n/.test(this.receiveBuffer)) {
      const split = this.receiveBuffer.search(/\r?\n/), line = this.receiveBuffer.slice(0, split),
        newline = this.receiveBuffer.slice(split).match(/^\r?\n/)![0];
      this.receiveBuffer = this.receiveBuffer.slice(split + newline.length); if (line) this.receiveLine(line);
    }
  }
  private receiveLine(line: string) {
    this.record("RX", line);
    if (/^Grbl\s/i.test(line)) {
      if (this.probingActive) {
        this.mappingCancelRequested = true;
        this.rejectWaiter(new Error("GRBL a redémarré pendant le palpage"));
      }
      this.startupCount++;
      this.lastStartupAt = Date.now();
      this.firmware = line; this.state = "Idle"; this.queue = []; this.pending = [];
      if (this.completed || this.total) this.requiresReload = true;
      this.disarm("Reset/démarrage GRBL détecté — références invalidées");
      this.diagnosticCompleted = false;
      this.awaitingProgramIdle = false; this.realProgramAuthorized = false; this.clearFinalPoll();
      this.programNeedsStop = false;
    } else if (/^\[VER:/i.test(line) && !this.firmware) this.firmware = line.slice(1, -1);
    else if (/^\[PRB:/i.test(line)) {
      const match = /^\[PRB:([+-]?[\d.]+),([+-]?[\d.]+),([+-]?[\d.]+):(\d)\]/i.exec(line);
      if (match) this.lastProbe = { x: Number(match[1]), y: Number(match[2]), z: Number(match[3]), success: match[4] === "1" };
    } else if (line === "ok") {
      const acknowledgedProgramLine = !!this.pending.shift();
      if (acknowledgedProgramLine) this.completed++;
      if (acknowledgedProgramLine && this.state === "Run") void this.pump();
      if (acknowledgedProgramLine && !this.queue.length && !this.pending.length && this.state === "Run") {
        this.awaitingProgramIdle = true;
        this.scheduleFinalPoll();
      }
    } else if (/^error:/i.test(line)) {
      this.state = "Error"; this.failProgram("Erreur GRBL — références invalidées et programme interrompu");
    } else if (/^ALARM:/i.test(line)) {
      this.state = "Alarm";
      if (this.probingActive && /^ALARM:[45]$/.test(line.trim())) {
        this.recoverableProbeAlarm = true;
        this.probeNeedsStop = true;
        this.record("SYS", "Échec de contact : palpage interrompu, repère conservé en attente de récupération");
      } else this.failProgram("Alarme GRBL — aucun déverrouillage automatique");
    } else if (line.startsWith("<")) this.parseStatus(line);
    if (this.waiter) {
      const waiter = this.waiter; waiter.lines.push(line);
      if (/^(?:error:|ALARM:)/i.test(line)) this.rejectWaiter(new Error(`GRBL : ${line}`));
      else if (waiter.accept(line)) {
        this.waiter = null; clearTimeout(waiter.timer); waiter.resolve([...waiter.lines]);
      }
    }
    this.publish();
  }
  private parseStatus(line: string) {
    const machineState = /^<([^|>]+)/.exec(line)?.[1] ?? "";
    if (machineState.startsWith("Hold")) this.state = "Hold";
    else if (machineState === "Alarm") this.state = "Alarm";
    else if (machineState === "Jog") this.state = "Jog";
    else if (machineState === "Run" && this.state !== "Interrupted" && this.state !== "Probe") this.state = "Run";
    else if (machineState === "Idle" && !this.queue.length && !this.pending.length &&
             !["Alarm", "Error", "Interrupted"].includes(this.state)) {
      this.state = "Idle";
      if (this.awaitingProgramIdle) {
        this.awaitingProgramIdle = false; this.executedConfirmed = this.total; this.realProgramAuthorized = false;
        this.programNeedsStop = false;
        this.clearFinalPoll(); this.record("SYS", "Programme entièrement accepté puis état Idle confirmé par GRBL");
      }
    }
    const parse = (label: string) => {
      const values = new RegExp(`${label}:([+-]?[\\d.]+),([+-]?[\\d.]+),([+-]?[\\d.]+)`).exec(line);
      return values ? { x: Number(values[1]), y: Number(values[2]), z: Number(values[3]) } : null;
    };
    const mpos = parse("MPos"), wpos = parse("WPos"), wco = parse("WCO");
    if (mpos) this.mpos = mpos;
    if (wpos) this.wpos = wpos;
    else if (mpos && wco) this.wpos = { x: mpos.x - wco.x, y: mpos.y - wco.y, z: mpos.z - wco.z };
    this.probeActive = /(?:^|\|)Pn:[A-Z]*P/i.test(line);
  }
  private waitForResponse(accept: (line: string) => boolean, timeoutMs: number) {
    if (this.waiter) throw new Error("Une réponse GRBL est déjà attendue");
    return new Promise<string[]>((resolve, reject) => {
      const timer = setTimeout(() => { if (this.waiter) this.waiter = null; reject(new Error("Délai de réponse GRBL dépassé")) }, timeoutMs);
      this.waiter = { lines: [], accept, resolve, reject, timer };
    });
  }
  private async lineAndWaitOk(line: string, timeoutMs = 2500) {
    if (this.probingActive && this.mappingCancelRequested) throw new Error("Cartographie interrompue par l’utilisateur");
    const response = this.waitForResponse((value) => value === "ok", timeoutMs);
    this.record("TX", line);
    try { await this.transport.writeLine(line) }
    catch (error) { this.rejectWaiter(error instanceof Error ? error : new Error(String(error))); throw error }
    return response;
  }
  private async exclusive<T>(action: () => Promise<T>) {
    if (this.commandInFlight) throw new Error("Une commande est déjà en cours");
    this.commandInFlight = true; this.publish();
    try { return await action() } finally { this.commandInFlight = false; this.publish() }
  }

  armRealMotion(confirmed: boolean) {
    if (this.transport.kind !== "web-serial") throw new Error("L’armement réel ne concerne pas le simulateur");
    if (!this.transport.connected || this.state !== "Idle") throw new Error("Armement possible uniquement connecté et Idle");
    if (!confirmed) throw new Error("Confirmation explicite de la zone libre requise");
    if (!this.diagnosticCompleted) throw new Error("Diagnostic initial en lecture seule requis avant armement");
    if (!firmwareSupportsJogAndProbe(this.firmware)) throw new Error("GRBL 1.1 compatible non identifié — exécuter le diagnostic d’abord");
    this.mappingCancelRequested = false; this.realMotionArmed = true; this.positionConfirmed = true;
    this.record("SYS", "MOUVEMENTS RÉELS ARMÉS par confirmation explicite — mouvements unitaires uniquement"); this.publish();
  }
  disarmRealMotion() { this.disarm("Mouvements réels désarmés"); this.publish() }

  async readDiagnosticCommand(command: ReadOnlyGrblCommand, timeoutMs = 2500) {
    if (!READ_ONLY_GRBL_COMMANDS.includes(command)) throw new Error("Commande non autorisée en diagnostic");
    if (!this.transport.connected) throw new Error("Contrôleur déconnecté");
    return this.exclusive(async () => {
      const response = this.waitForResponse(command === "?" ? (line) => line.startsWith("<") : (line) => line === "ok", timeoutMs);
      this.record("TX", command);
      if (command === "?") await this.transport.writeRealtime("?"); else await this.transport.writeLine(command);
      return response;
    });
  }
  async runReadOnlyDiagnostic(timeoutMs = 2500): Promise<GrblDiagnosticReport> {
    const raw: Partial<Record<ReadOnlyGrblCommand, string[]>> = {};
    for (const command of READ_ONLY_GRBL_COMMANDS)
      raw[command] = (await this.readDiagnosticCommand(command, timeoutMs)).filter((line) => line !== "ok");
    const report = buildDiagnosticReport(this.firmware, raw);
    this.startupBlocksEmpty = ["$N0=", "$N1="].every((line) => raw.$N?.includes(line)) &&
      raw.$N?.length === 2;
    this.reportsInches = raw.$$?.includes("$13=1") ?? false;
    this.diagnosticCompleted = true;
    this.record("SYS", "Diagnostic initial en lecture seule terminé");
    this.publish();
    return report;
  }

  async waitForControllerReady(timeoutMs = 6000) {
    if (!this.transport.connected) throw new Error("Contrôleur déconnecté");
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const quietFor = Date.now() - this.lastStartupAt;
      if (this.lastStartupAt && quietFor < 400) {
        await sleep(Math.min(400 - quietFor, 100));
        continue;
      }
      try {
        await this.readDiagnosticCommand("?", Math.min(1200, deadline - Date.now()));
        this.record("SYS", "Contrôleur GRBL prêt");
        this.publish();
        return;
      } catch (error) {
        if (!this.transport.connected) throw error;
        if (Date.now() >= deadline) break;
        await sleep(250);
      }
    }
    throw new Error("GRBL ne répond pas après son démarrage — vérifier le port et le débit série");
  }

  load(text: string, authorization?: RealProgramAuthorization) {
    if (this.stoppingManufacturing) throw new Error("Arrêt CNC en cours");
    if (this.commandInFlight) throw new Error("Attendre la fin de la commande CNC en cours");
    if (this.probeNeedsStop || this.probingActive) throw new Error("Terminer l’arrêt du palpage avant le programme");
    if (this.programNeedsStop) throw new Error("Arrêter le programme CNC précédent");
    if (this.state === "Run" || this.state === "Hold") throw new Error("Impossible de remplacer un programme en cours");
    this.realProgramAuthorized = false;
    if (this.transport.kind === "web-serial") {
      if (!authorization || !authorization.analysisPassed ||
          !["isolation", "drill", "cutout"].includes(authorization.operationKind) ||
          !authorization.referencesConfirmed || !authorization.pinsRemovedConfirmed || !authorization.physicalStopReady ||
          !authorization.xyReferencePreserved || !authorization.zReferenceConfirmed ||
          (authorization.experimentalTool && !authorization.experimentalToolConfirmed) ||
          (authorization.operationKind === "cutout" && !authorization.outerCutLastConfirmed) ||
          (!authorization.dryRun && !authorization.spindleRotationAuthorized))
        throw new Error("Exécution réelle interdite sans toutes les confirmations de fabrication");
      if (!this.transport.connected || !this.realMotionArmed || !this.positionConfirmed || !this.diagnosticCompleted)
        throw new Error("Diagnostic, armement et références réelles confirmées requis");
    }
    const nextQueue = executableLines(text); if (!nextQueue.length) throw new Error("Programme G-Code vide");
    if (this.transport.kind === "web-serial") {
      const forbidden = nextQueue.find((line) => /^\s*\$|\bG(?:10|28|30)(?:\.0+)?\b/i.test(line));
      if (forbidden) throw new Error(`Commande interdite dans un programme réel : ${forbidden}`);
      if (authorization?.dryRun && nextQueue.some((line) => /\bM0?[34]\b/i.test(line)))
        throw new Error("Parcours à vide refusé : commande de rotation de broche détectée");
    }
    this.queue = nextQueue;
    this.realProgramAuthorized = this.transport.kind === "web-serial";
    this.pending = []; this.completed = 0; this.executedConfirmed = 0; this.total = this.queue.length;
    this.awaitingProgramIdle = false; this.clearFinalPoll(); this.requiresReload = false;
    this.record("SYS", `${this.total} ligne(s) chargée(s)`); this.publish();
  }
  async start() {
    if (!this.transport.connected) throw new Error("Contrôleur déconnecté");
    if (this.transport.kind === "web-serial" && (!this.realProgramAuthorized || !this.realMotionArmed || !this.positionConfirmed))
      throw new Error("Programme réel non autorisé ou références invalides");
    if (this.requiresReload) throw new Error("Relancer explicitement l’opération depuis son début");
    if (!this.queue.length && !this.pending.length) throw new Error("Aucun programme chargé");
    if (["Alarm", "Error", "Interrupted"].includes(this.state)) throw new Error(`Démarrage interdit dans l’état ${this.state}`);
    this.programNeedsStop = this.transport.kind === "web-serial";
    this.state = "Run"; await this.pump();
  }
  private async pump() {
    if (this.state !== "Run") return;
    let used = this.pending.reduce((sum, item) => sum + item.bytes, 0);
    while (this.queue.length) {
      const line = this.queue[0], bytes = new TextEncoder().encode(`${line}\n`).length, bufferSize = this.profile.rxBuffer ?? 128;
      if (bytes > bufferSize) throw new Error("Ligne supérieure au buffer GRBL déclaré");
      if (used + bytes > bufferSize) break;
      this.queue.shift(); this.pending.push({ line, bytes }); used += bytes; this.record("TX", line);
      try { await this.transport.writeLine(line) }
      catch (error) {
        this.state = "Error"; this.failProgram("Échec d’écriture USB — aucune reprise automatique"); this.publish(); throw error;
      }
      if (!this.transport.connected || this.state !== "Run") break;
    }
    this.publish();
  }
  async pause() {
    if (!this.transport.connected || this.state !== "Run") throw new Error("Aucun programme en cours à mettre en pause");
    await this.transport.writeRealtime("!"); this.state = "Hold";
    this.record("SYS", "Pause logicielle demandée (!) — ce n’est pas un arrêt d’urgence"); this.publish();
  }
  async resume() {
    if (this.requiresReload) throw new Error("Reprise automatique interdite après reset ou déconnexion");
    if (this.state !== "Hold") throw new Error("Aucun programme en pause");
    if (this.transport.kind === "web-serial" && (!this.realProgramAuthorized || !this.realMotionArmed || !this.positionConfirmed))
      throw new Error("Reprise réelle interdite : armement ou références invalides");
    this.state = "Run"; await this.transport.writeRealtime("~"); await this.pump();
  }
  async interrupt() {
    if (this.probingActive || this.probeNeedsStop) { await this.cancelHeightMapping(); return }
    if (this.transport.connected) await this.transport.writeRealtime("!");
    this.state = "Interrupted"; this.failProgram("Interruption logicielle — ce n’est pas un arrêt d’urgence physique"); this.publish();
  }

  private async realtimeAndWait(command: GrblRealtimeCommand, accepts: (line: string) => boolean, timeoutMs = 1200) {
    const response = this.waitForResponse(accepts, timeoutMs);
    const [lines] = await Promise.all([response, this.transport.writeRealtime(command)]);
    return lines.at(-1) ?? "";
  }

  private async stationaryPosition(
    allowHold: boolean,
    startupCount: number,
    onHoldComplete?: (frame: string) => Promise<void>,
    allowProbeAlarm = false,
  ) {
    let frame = "";
    for (let attempt = 0; attempt < (allowHold ? 32 : 16); attempt++) {
      frame = await this.realtimeAndWait("?", (line) => line.startsWith("<"));
      if (this.startupCount !== startupCount)
        throw new Error("GRBL a redémarré pendant l’arrêt");
      const probeAlarm = allowProbeAlarm && this.recoverableProbeAlarm && /^<Alarm[|>]/.test(frame);
      if (!probeAlarm && /^<(?:Alarm|Door|Sleep|Check)[|:>]/.test(frame))
        throw new Error("État GRBL incompatible avec la récupération du repère");
      if (allowHold && /^<Hold:0[|>]/.test(frame)) await onHoldComplete?.(frame);
      if (probeAlarm || /^<Idle[|>]/.test(frame) || (allowHold && /^<Hold:0[|>]/.test(frame))) {
        const positions = statusPositions(frame);
        if (positions.machine && positions.work) return { ...positions, stationary: true };
      }
      await sleep(200);
    }
    return {
      ...statusPositions(frame),
      stationary: /^<Idle[|>]/.test(frame) || (allowHold && /^<Hold:0[|>]/.test(frame)),
    };
  }

  async readIdleWorkPosition() {
    this.assertMotionAllowed();
    if (this.reportsInches) throw new Error("Coordonnées de travail attendues en millimètres");
    return this.exclusive(async () => {
      const position = await this.stationaryPosition(false, this.startupCount);
      if (!position.stationary || !position.work || !this.positionConfirmed)
        throw new Error("Position de travail indisponible pour le palpage");
      const [x, y, z] = position.work;
      return { x, y, z };
    });
  }

  async stopManufacturing(): Promise<boolean> {
    const probing = this.probingActive || this.probeNeedsStop;
    if (!this.transport.connected || (!probing && !this.programNeedsStop))
      throw new Error("Aucun travail CNC en cours");
    if (this.stoppingManufacturing) throw new Error("Arrêt CNC en cours");
    this.stoppingManufacturing = true;
    this.publish();
    try {
      if (probing) {
        this.mappingCancelRequested = true;
        // Real-time stop must bypass the exclusive command currently awaiting G38.2.
        await this.transport.writeRealtime("!");
        this.rejectWaiter(new Error("Cartographie interrompue par l’utilisateur"));
        const deadline = Date.now() + 1500;
        while ((this.commandInFlight || this.probingActive) && Date.now() < deadline) await sleep(10);
        if (this.commandInFlight || this.probingActive) throw new Error("Commande de palpage encore en cours après demande d’arrêt");
      }
      return await this.exclusive(async () => {
        const axes = [...this.workZeroAxes];
        const canRestore = this.positionConfirmed && this.realMotionArmed && axes.includes("X") && axes.includes("Y") && !this.reportsInches;
        const initialStartup = this.startupCount;
        if (!this.recoverableProbeAlarm) this.state = "Hold";
        this.requiresReload = true;
        this.awaitingProgramIdle = false;
        this.clearFinalPoll();
        this.queue = [];
        this.pending = [];
        this.realProgramAuthorized = false;
        this.publish();
        try {
          this.record("TX", "! · arrêt des axes");
          await this.transport.writeRealtime("!");
          let spindleStopSent = false;
          const before = await this.stationaryPosition(true, initialStartup, async (frame) => {
            // 0x9E bascule l’état : ne l’envoyer que si GRBL annonce la broche active.
            if (!spindleStopSent && /\|A:[A-Z]*[SC]/.test(frame)) {
              spindleStopSent = true;
              this.record("TX", "0x9E · coupure de la broche confirmée active par GRBL");
              await this.transport.writeRealtime("spindle-stop");
            }
          }, probing);
          if (!before.stationary)
            throw new Error("Arrêt des axes non confirmé. Utilise la coupure physique.");
          if (!this.startupBlocksEmpty)
            throw new Error("Scripts de démarrage GRBL non confirmés vides. Utilise la coupure physique.");
          if (probing && (this.recoverableProbeAlarm || this.state === "Idle")) {
            if (this.recoverableProbeAlarm) await this.lineAndWaitOk("$X");
            this.state = "Idle";
            await this.lineAndWaitOk("G90 G21");
            await this.lineAndWaitOk("M5");
            const after = await this.stationaryPosition(false, initialStartup);
            if (!canRestore || !before.machine || !before.work || !after.machine || !after.work ||
                !samePosition(before.machine, after.machine) || !samePosition(before.work, after.work)) {
              this.disarm("Repère non confirmé après récupération du palpage");
              return false;
            }
            this.record("SYS", "Palpage arrêté, repère conservé et vérifié sans reset ni modification d’origine");
            return true;
          }
          this.record("TX", "Ctrl-X · vidage du programme après immobilisation");
          await this.realtimeAndWait("reset", (line) => /^Grbl\s/i.test(line), 4000);
          await sleep(400);
          const after = await this.stationaryPosition(false, initialStartup + 1);
          if (!after.stationary)
            throw new Error("GRBL ne confirme pas l’état Idle après l’arrêt");
          await this.lineAndWaitOk("M5");
          const modal = await this.lineAndWaitOk("$G");
          if (!modal.some((line) => /^\[GC:.*\bM5\b/i.test(line)))
            throw new Error("Arrêt de la broche non confirmé. Utilise la coupure physique.");
          if (!canRestore || !before.machine || !before.work || !after.machine ||
              !samePosition(before.machine, after.machine)) return false;

          const [x, y, z] = before.work;
          await this.lineAndWaitOk(`G21 G90 G92 X${x.toFixed(3)} Y${y.toFixed(3)} Z${z.toFixed(3)}`);
          const restored = await this.stationaryPosition(false, initialStartup + 1);
          if (!restored.stationary || !restored.machine || !restored.work ||
              !samePosition(restored.machine, before.machine) || !samePosition(restored.work, before.work))
            return false;
          this.workZeroAxes = new Set(axes);
          this.positionConfirmed = true;
          this.realMotionArmed = true;
          this.diagnosticCompleted = true;
          this.record("SYS", "Programme arrêté, broche commandée à l’arrêt, repère restauré et vérifié");
          return true;
        } catch (error) {
          this.disarm("Arrêt CNC incomplet ou repère incertain");
          throw error;
        }
      });
    } catch (error) {
      this.disarm("Récupération du palpage ou arrêt CNC non confirmé");
      throw error;
    } finally {
      this.stoppingManufacturing = false;
      this.probeNeedsStop = false;
      this.recoverableProbeAlarm = false;
      this.mappingCancelRequested = false;
      this.publish();
    }
  }
  async reset() {
    if (!this.transport.connected) return; this.failProgram("Reset logiciel demandé — références invalidées, aucune reprise automatique");
    this.diagnosticCompleted = false;
    await this.transport.writeRealtime("reset"); this.publish();
  }
  async poll() { if (this.transport.connected) await this.transport.writeRealtime("?") }

  async startSpindle(rpm: number, pinsRemovedConfirmed: boolean, physicalStopReady: boolean) {
    if (this.transport.kind !== "web-serial") throw new Error("La commande manuelle de broche concerne la CNC réelle");
    if (!this.transport.connected || this.state !== "Idle" || !this.realMotionArmed || !this.positionConfirmed)
      throw new Error("Broche autorisée uniquement connectée, armée, référencée et Idle");
    if (!pinsRemovedConfirmed) throw new Error("Confirmer le retrait de toutes les pinces de palpage");
    if (!physicalStopReady) throw new Error("Confirmer l’accès immédiat à la coupure physique");
    if (!Number.isFinite(rpm) || rpm <= 0 || rpm > 100_000) throw new Error("Vitesse de broche invalide");
    if (this.profile.maxSpindle !== null && rpm > this.profile.maxSpindle)
      throw new Error("Vitesse de broche supérieure à la limite lue dans le profil");
    await this.exclusive(() => this.lineAndWaitOk(`M3 S${Math.round(rpm)}`));
    this.record("SYS", `Broche demandée à S${Math.round(rpm)} après confirmations explicites`); this.publish();
  }
  async stopSpindle() {
    if (!this.transport.connected) throw new Error("Contrôleur déconnecté");
    if (this.state !== "Idle") throw new Error("M5 manuel autorisé uniquement en état Idle ; en pause utiliser la coupure physique");
    await this.exclusive(() => this.lineAndWaitOk("M5"));
    this.record("SYS", "Arrêt de broche M5 demandé"); this.publish();
  }

  async prepareToolChange(clearance: number) {
    this.assertMotionAllowed();
    if (!Number.isFinite(clearance) || clearance < 0.5 || clearance > 100)
      throw new Error("Hauteur de dégagement pour changement d’outil invalide");
    if (
      this.profile.limitsZ &&
      (clearance < this.profile.limitsZ.min ||
        clearance > this.profile.limitsZ.max)
    )
      throw new Error("Hauteur de changement d’outil hors limites Z");
    await this.stopSpindle();
    await this.exclusive(async () => {
      await this.lineAndWaitOk("G90 G21");
      this.state = "Run";
      await this.lineAndWaitOk(`G0 Z${clearance.toFixed(3)}`, 15_000);
      await this.waitUntilIdle(20_000);
    });
    this.record(
      "SYS",
      "Changement d’outil préparé : M5 et dégagement Z uniquement, origine XY conservée",
    );
    this.publish();
  }

  private assertMotionAllowed() {
    if (this.probeNeedsStop || this.stoppingManufacturing) throw new Error("Terminer l’arrêt du palpage avant tout mouvement");
    if (!this.transport.connected || this.state !== "Idle") throw new Error("Mouvement autorisé uniquement connecté et Idle");
    if (this.transport.kind === "web-serial" && !this.realMotionArmed) throw new Error("Mouvements réels non armés");
    if (this.transport.kind === "web-serial" && !firmwareSupportsJogAndProbe(this.firmware)) throw new Error("Compatibilité $J= non confirmée");
  }
  private async waitUntilIdle(timeoutMs = 10_000) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if (this.mappingCancelRequested) throw new Error("Cartographie interrompue par l’utilisateur");
      await this.transport.writeRealtime("?"); await sleep(80);
      if (this.state === "Idle") return;
      if (["Alarm", "Error", "Disconnected", "Interrupted", "Hold"].includes(this.state)) throw new Error(`Mouvement interrompu dans l’état ${this.state}`);
    }
    throw new Error("Fin du mouvement non confirmée dans le délai imparti");
  }
  async jog(axis: "X" | "Y" | "Z", distance: number, feed: number) {
    this.assertMotionAllowed();
    if (!Number.isFinite(distance) || distance === 0 || Math.abs(distance) > 100) throw new Error("Pas de jog invalide");
    if (this.transport.kind === "web-serial" && Math.abs(distance) > 10) throw new Error("Jog réel limité à 10 mm pendant P4");
    if (!Number.isFinite(feed) || feed < 1 || feed > 10_000) throw new Error("Vitesse de jog invalide");
    const declaredMax = axis === "Z" ? this.profile.maxFeedZ : this.profile.maxFeedXY;
    if (declaredMax !== null && feed > declaredMax) throw new Error("Vitesse de jog supérieure à la limite du profil");
    return this.exclusive(async () => {
      const line = `$J=G91 G21 ${axis}${distance.toFixed(3)} F${feed.toFixed(0)}`;
      this.state = "Jog"; await this.lineAndWaitOk(line); await this.waitUntilIdle();
    });
  }
  async cancelJog() {
    if (!this.transport.connected) throw new Error("Contrôleur déconnecté");
    await this.transport.writeRealtime("jog-cancel"); this.record("SYS", "Annulation du jog demandée (0x85)"); this.publish();
  }
  confirmPosition() {
    if (!this.transport.connected || this.state !== "Idle") throw new Error("Confirmation de position autorisée uniquement en état Idle");
    this.positionConfirmed = true; this.record("SYS", "Position et espace disponibles confirmés manuellement"); this.publish();
  }
  async returnToWorkOrigin(clearance: number | "current") {
    if (this.transport.kind === "web-serial") {
      this.assertMotionAllowed();
      if (this.reportsInches) throw new Error("Retour XY0 indisponible avec les rapports GRBL en pouces");
      const atCurrentHeight = clearance === "current";
      if (!this.positionConfirmed || !this.workZeroAxes.has("X") || !this.workZeroAxes.has("Y") ||
          (!atCurrentHeight && !this.workZeroAxes.has("Z")))
        throw new Error(atCurrentHeight
          ? "Le retour à hauteur actuelle exige un repère XY valide"
          : "Le retour XY0 exige des références XY et Z valides dans cette session");
      if (this.programNeedsStop || this.pending.length || this.queue.length)
        throw new Error("Arrêter le programme CNC avant le retour XY0");
      if (!atCurrentHeight && (!Number.isFinite(clearance) || clearance < 0.5 || clearance > 50))
        throw new Error("Hauteur de retour invalide");
      return this.exclusive(async () => {
        const startup = this.startupCount;
        const { limitsX, limitsY, limitsZ } = this.profile;
        const needsOffset = !!(limitsX || limitsY || limitsZ);
        const positionAvailable = (line: string) =>
          (line.includes("WPos:") && !needsOffset) ||
          (line.includes("WCO:") && (line.includes("MPos:") || line.includes("WPos:"))) ||
          (line.includes("MPos:") && line.includes("WPos:"));
        // GRBL peut ne rapporter WCO qu'à intervalles espacés.
        let frame = "";
        for (let attempt = 0; attempt < 24; attempt++) {
          const response = this.waitForResponse((line) => line.startsWith("<"), 1200);
          await this.transport.writeRealtime("?");
          frame = (await response).at(-1) ?? "";
          if (!/^<Idle[|>]/.test(frame)) throw new Error("GRBL doit être Idle pour revenir à XY0");
          if (positionAvailable(frame)) break;
          await sleep(100);
        }
        if (!positionAvailable(frame))
          throw new Error("Coordonnées de travail fraîches indisponibles");
        if (/\|Pn:[A-Z]*P/i.test(frame)) throw new Error("Sonde active : retour XY0 bloqué");
        const initialZ = this.wpos.z;
        const targetZ = atCurrentHeight ? initialZ : Math.max(clearance, Math.ceil(initialZ * 1000) / 1000);
        if (needsOffset) {
          const offset = /\|WCO:([+-]?[\d.]+),([+-]?[\d.]+),([+-]?[\d.]+)/.exec(frame);
          const [x, y, z] = offset ? offset.slice(1).map(Number) :
            [this.mpos.x - this.wpos.x, this.mpos.y - this.wpos.y, this.mpos.z - this.wpos.z];
          if ([[x, limitsX], [y, limitsY], [targetZ + z, limitsZ]].some(([value, limit]) =>
            typeof value === "number" && limit && typeof limit === "object" &&
            (value < limit.min || value > limit.max)))
            throw new Error("Retour XY0 hors limites du profil CNC");
        }
        try {
          await this.lineAndWaitOk("M5");
          await this.lineAndWaitOk("G90 G21");
          const moves = atCurrentHeight ? ["G0 X0", "G0 Y0"] : [`G0 Z${targetZ.toFixed(3)}`, "G0 X0", "G0 Y0"];
          for (const line of moves) {
            this.assertMotionAllowed();
            this.state = "Run";
            await this.lineAndWaitOk(line);
            await this.waitUntilIdle(30_000);
          }
          if (atCurrentHeight) {
            const final = await this.stationaryPosition(false, startup);
            if (!final.stationary || !final.work || !samePosition(final.work, [0, 0, initialZ]))
              throw new Error("La position finale XY0 à hauteur constante n’a pas été confirmée");
          }
          this.record("SYS", "Retour XY0 terminé, origines conservées");
        } catch (error) {
          this.disarm("Retour XY0 interrompu — références invalidées");
          if (this.transport.connected && this.state === "Run") {
            try { await this.transport.writeRealtime("!"); }
            catch { /* la perte du port interdit toute autre commande */ }
          }
          throw error;
        }
      });
    }
    if (!this.transport.connected || this.state !== "Idle") throw new Error("Retour origine autorisé uniquement en état Idle");
    if (!this.positionConfirmed) throw new Error("Confirmer manuellement la position et l’espace disponible avant le retour");
    if (clearance === "current" || !Number.isFinite(clearance) || clearance <= 0 || clearance > 100) throw new Error("Hauteur de dégagement invalide");
    if (this.profile.limitsZ && (clearance < this.profile.limitsZ.min || clearance > this.profile.limitsZ.max)) throw new Error("Hauteur de dégagement hors limites du profil");
    for (const line of ["G90 G21", `G0 Z${clearance.toFixed(3)}`, "G0 X0 Y0"]) { this.record("TX", line); await this.transport.writeLine(line) }
    this.record("SYS", "Retour virtuel à XY0 après dégagement Z demandé"); this.publish();
  }
  async setWorkZero(axes: ("X" | "Y" | "Z")[]) {
    if (!this.transport.connected || this.state !== "Idle") throw new Error("Origine autorisée uniquement connecté et Idle");
    if (this.transport.kind === "web-serial" && !this.realMotionArmed) throw new Error("Origines réelles non armées");
    const line = `G92 ${axes.map((axis) => `${axis}0`).join(" ")}`;
    await this.exclusive(() => this.lineAndWaitOk(line));
    for (const axis of axes) this.workZeroAxes.add(axis);
    this.record("SYS", "Origine de travail temporaire définie avec G92 — aucune écriture EEPROM"); await this.poll();
  }
  async setKnownWorkXY(x: number, y: number) {
    this.assertMotionAllowed();
    if (this.transport.kind !== "web-serial" || !this.positionConfirmed || this.reportsInches ||
        this.programNeedsStop || this.pending.length || this.queue.length)
      throw new Error("Recalage XY disponible à l’arrêt, avec une session CNC préparée en millimètres");
    if (![x, y].every((value) => Number.isFinite(value) && Math.abs(value) <= 10_000))
      throw new Error("Coordonnées XY du point connu invalides");
    const targetX = x.toFixed(3), targetY = y.toFixed(3);
    await this.exclusive(async () => {
      const startup = this.startupCount;
      const modal = await this.lineAndWaitOk("$G");
      if (!modal.some((line) => /^\[GC:.*\bM5\b/.test(line)))
        throw new Error("Arrêter la broche avant de recaler XY");
      const before = await this.stationaryPosition(false, startup);
      if (!before.stationary || !before.machine || !before.work || !this.positionConfirmed)
        throw new Error("Position machine indisponible pour le recalage XY");
      try {
        await this.lineAndWaitOk(`G21 G92 X${targetX} Y${targetY}`);
        const after = await this.stationaryPosition(false, startup);
        const expected = [Number(targetX), Number(targetY), before.work[2]];
        if (!after.stationary || !after.machine || !after.work ||
            !samePosition(after.machine, before.machine) || !samePosition(after.work, expected))
          throw new Error("Le contrôleur n’a pas confirmé le recalage XY");
        this.workZeroAxes.add("X");
        this.workZeroAxes.add("Y");
        this.wpos = { x: after.work[0], y: after.work[1], z: after.work[2] };
        this.record("SYS", `Repère XY rétabli au point connu X${targetX} Y${targetY} sans mouvement`);
      } catch (error) {
        this.disarm("Repère incertain après échec du recalage XY");
        throw error;
      }
    });
  }
  async testProbeContact() {
    if (!this.transport.connected) throw new Error("Contrôleur déconnecté");
    await this.readDiagnosticCommand("?");
    if (this.probeActive === null) throw new Error("État de l’entrée PROBE non disponible");
    return this.probeActive;
  }
  async probeZ(request: RealProbeRequest): Promise<ProbeResult[]> {
    this.assertMotionAllowed();
    if (!firmwareSupportsJogAndProbe(this.firmware)) throw new Error("G38.2 exige un firmware GRBL 1.1 identifié");
    if (!request.spindleStoppedConfirmed) throw new Error("Confirmer que la broche est arrêtée");
    if (request.plateThickness === 0 && !request.directCopperExperimentalConfirmed) throw new Error("Confirmer explicitement le mode cuivre direct expérimental");
    for (const [value, min, max, label] of [
      [request.plateThickness, 0, 20, "Épaisseur"], [request.maxTravel, 0.1, 50, "Distance"],
      [request.searchFeed, 1, 500, "Vitesse"], [request.retractHeight, 0.1, 20, "Remontée"],
      [request.secondFeed, 1, 500, "Seconde vitesse"],
    ] as const) if (!Number.isFinite(value) || value < min || value > max) throw new Error(`${label} de palpage invalide`);
    return this.probeAction(async () => {
      const modal = await this.lineAndWaitOk("$G");
      if (!modal.some((line) => /^\[GC:.*\bM5\b/i.test(line)))
        throw new Error("Arrêt de broche M5 non confirmé par l’état modal GRBL");
      const status = this.waitForResponse((line) => line.startsWith("<"), 2500);
      await this.transport.writeRealtime("?"); await status;
      if (this.probeActive) throw new Error("Sonde déjà active avant le palpage — vérifier les pinces");
      const results: ProbeResult[] = [];
      const pass = async (feed: number) => {
        this.lastProbe = null; this.state = "Probe";
        await this.lineAndWaitOk("G91");
        await this.lineAndWaitOk(`G38.2 Z-${request.maxTravel.toFixed(3)} F${feed.toFixed(0)}`, 30_000);
        const result = this.lastProbe as ProbeResult | null;
        if (!result?.success) throw new Error("Palpage sans contact — origine Z inchangée");
        results.push({ ...result });
        this.state = "Run";
        await this.lineAndWaitOk(`G0 Z${request.retractHeight.toFixed(3)}`, 10_000);
        await this.waitUntilIdle(15_000);
        await this.lineAndWaitOk("G90");
        const inactive = this.waitForResponse((line) => line.startsWith("<"), 2500);
        await this.transport.writeRealtime("?"); await inactive;
        if (this.probeActive) throw new Error("La sonde reste active après remontée — origine Z inchangée");
      };
      await pass(request.searchFeed); if (request.doubleProbe) await pass(request.secondFeed);
      const retractedWorkZ = request.plateThickness + request.retractHeight;
      await this.lineAndWaitOk(`G92 Z${retractedWorkZ.toFixed(3)}`); this.positionConfirmed = true;
      this.workZeroAxes.add("Z");
      this.record("SYS", `Zéro Z temporaire défini au contact ; position remontée Z${retractedWorkZ.toFixed(3)} mm`);
      this.record("SYS", "Retirer les pinces crocodiles avant toute future utilisation de la broche"); await this.poll();
      return results;
    });
  }
  async mapSurface(
    points: { x: number; y: number }[],
    request: RealProbeRequest,
    referenceProbeVerified: boolean,
    onProgress?: (completed: number, total: number, measurement: HeightMapMeasurement) => void,
  ): Promise<HeightMapMeasurement[]> {
    this.assertMotionAllowed();
    if (this.reportsInches) throw new Error("Cartographie indisponible avec les rapports GRBL en pouces");
    if (!referenceProbeVerified) throw new Error("Palpage de référence Z0 requis avant cartographie");
    if (!request.spindleStoppedConfirmed) throw new Error("Confirmer que la broche est arrêtée");
    if (request.plateThickness === 0 && !request.directCopperExperimentalConfirmed)
      throw new Error("Confirmer le palpage direct du cuivre");
    for (const [value, min, max, label] of [
      [request.plateThickness, 0, 20, "Épaisseur"], [request.maxTravel, 0.1, 50, "Distance"],
      [request.searchFeed, 1, 500, "Vitesse"], [request.retractHeight, 0.1, 20, "Remontée"],
      [request.secondFeed, 1, 500, "Seconde vitesse"],
    ] as const) if (!Number.isFinite(value) || value < min || value > max) throw new Error(`${label} de cartographie invalide`);
    const travelHeight = Math.max(request.retractHeight, request.travelHeight ?? request.retractHeight);
    if (!Number.isFinite(travelHeight) || travelHeight > 50)
      throw new Error("Hauteur de déplacement de cartographie invalide");
    if (!points.length || points.length > 10_000 || points.some((point) => !Number.isFinite(point.x) || !Number.isFinite(point.y)))
      throw new Error("Liste de points de cartographie invalide");
    return this.probeAction(async () => {
      const modal = await this.lineAndWaitOk("$G");
      if (!modal.some((line) => /^\[GC:.*\bM5\b/i.test(line)))
        throw new Error("Arrêt de broche M5 non confirmé avant cartographie");
      const measurements: HeightMapMeasurement[] = [];
      const reference = await this.stationaryPosition(false, this.startupCount);
      if (!reference.stationary || !reference.machine || !reference.work)
        throw new Error("Décalage machine/travail indisponible pour la cartographie");
      if (this.probeActive) throw new Error("Sonde active avant cartographie");
      const workOffset = {
        x: reference.machine[0] - reference.work[0],
        y: reference.machine[1] - reference.work[1],
        z: reference.machine[2] - reference.work[2],
      };
      const outside = points.find((point) =>
        (this.profile.limitsX && (point.x + workOffset.x < this.profile.limitsX.min || point.x + workOffset.x > this.profile.limitsX.max)) ||
        (this.profile.limitsY && (point.y + workOffset.y < this.profile.limitsY.min || point.y + workOffset.y > this.profile.limitsY.max))
      );
      if (outside) throw new Error(`Point hors enveloppe logicielle : X${outside.x} Y${outside.y}`);
      if (this.profile.limitsZ && (request.retractHeight + workOffset.z < this.profile.limitsZ.min || travelHeight + workOffset.z > this.profile.limitsZ.max))
        throw new Error("Hauteur de dégagement hors enveloppe Z du profil");
      await this.lineAndWaitOk("G90 G21");
      for (const point of points) {
        if (this.mappingCancelRequested) throw new Error("Cartographie interrompue par l’utilisateur");
        this.state = "Run";
        await this.lineAndWaitOk(`G0 Z${travelHeight.toFixed(3)}`, 10_000);
        await this.waitUntilIdle(15_000);
        this.state = "Run";
        await this.lineAndWaitOk(`G0 X${point.x.toFixed(3)} Y${point.y.toFixed(3)}`, 15_000);
        await this.waitUntilIdle(20_000);
        if (travelHeight > request.retractHeight) {
          this.state = "Run";
          await this.lineAndWaitOk(`G0 Z${request.retractHeight.toFixed(3)}`, 10_000);
          await this.waitUntilIdle(15_000);
        }
        let finalProbe: ProbeResult | null = null;
        const probeOnce = async (feed: number) => {
          this.lastProbe = null; this.state = "Probe";
          await this.lineAndWaitOk("G91");
          await this.lineAndWaitOk(`G38.2 Z-${request.maxTravel.toFixed(3)} F${feed.toFixed(0)}`, 30_000);
          const result = this.lastProbe as ProbeResult | null;
          if (!result?.success) throw new Error(`Palpage sans contact au point X${point.x} Y${point.y}`);
          finalProbe = { ...result };
          this.state = "Run";
          await this.lineAndWaitOk(`G0 Z${request.retractHeight.toFixed(3)}`, 10_000);
          await this.waitUntilIdle(15_000);
          await this.lineAndWaitOk("G90");
          const inactive = this.waitForResponse((line) => line.startsWith("<"), 2500);
          await this.transport.writeRealtime("?"); await inactive;
          if (this.probeActive) throw new Error(`Sonde encore active après X${point.x} Y${point.y}`);
        };
        await probeOnce(request.searchFeed);
        if (request.doubleProbe) await probeOnce(request.secondFeed);
        const measured = finalProbe as ProbeResult | null;
        if (!measured) throw new Error("Résultat de palpage absent");
        const measurement = {
          x: point.x, y: point.y, machineZ: measured.z,
          surfaceWorkZ: measured.z - workOffset.z - request.plateThickness,
        };
        measurements.push(measurement);
        onProgress?.(measurements.length, points.length, measurement);
      }
      this.state = "Idle";
      this.record("SYS", `Cartographie terminée : ${measurements.length} point(s), aucune origine modifiée`);
      this.record("SYS", "Retirer les pinces crocodiles avant tout futur usinage");
      return measurements;
    });
  }
  private async probeAction<T>(action: () => Promise<T>): Promise<T> {
    if (this.commandInFlight || this.probeNeedsStop) throw new Error("Terminer la commande CNC précédente");
    this.mappingCancelRequested = false;
    this.probingActive = true;
    try {
      return await this.exclusive(action);
    } catch (error) {
      this.probeNeedsStop = this.transport.connected;
      if (!this.stoppingManufacturing && this.transport.connected && !this.recoverableProbeAlarm) {
        try { await this.transport.writeRealtime("!") } catch { /* port perdu */ }
      }
      this.record("SYS", "Palpage interrompu. Utiliser Arrêter pour libérer le contrôleur ; aucune reprise automatique.");
      throw error;
    } finally {
      this.probingActive = false;
      this.publish();
    }
  }
  async cancelHeightMapping() {
    return this.stopManufacturing();
  }
  dispose() {
    this.clearFinalPoll(); this.rejectWaiter(new Error("Session fermée")); this.unsubscribe?.(); this.unsubscribe = null; this.listeners.clear();
  }
}
