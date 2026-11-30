import { describe, expect, it } from "vitest";
import { cloneAleProfile } from "../../src/machine/profile";
import { GrblSession } from "../../src/grbl/session";
import { WebSerialTransport, type SerialApiLike, type SerialPortLike } from "../../src/grbl/web-serial";

const wait = (ms = 15) => new Promise((resolve) => setTimeout(resolve, ms));

class MockSerialPort implements SerialPortLike {
  readable: ReadableStream<Uint8Array> | null;
  writable: WritableStream<Uint8Array> | null;
  writes: string[] = [];
  opened: { baudRate: number; bufferSize?: number } | null = null;
  closed = false;
  probeActive = false;
  probeFailure = false;
  retractStatusPolls = 0;
  spindleRunning = false;
  private workXY = "0.000,0.000";
  fragmented = false;
  responseDelay = 0;
  startupDelay = 0;
  private retractPollsRemaining = 0;
  private readyAt = 0;
  private controller!: ReadableStreamDefaultController<Uint8Array>;
  private encoder = new TextEncoder();

  constructor(private banner = "Grbl 1.1h ['$' for help]\r\n") {
    this.readable = new ReadableStream<Uint8Array>({ start: (controller) => { this.controller = controller } });
    this.writable = new WritableStream<Uint8Array>({ write: async (chunk) => this.receiveWrite(chunk) });
  }
  async open(options: { baudRate: number; bufferSize?: number }) {
    this.opened = options;
    this.readyAt = Date.now() + this.startupDelay;
    if (this.banner) this.emit(this.banner);
  }
  async close() { this.closed = true }
  getInfo() { return { usbVendorId: 0x1a86, usbProductId: 0x7523 } }
  drop() { this.controller.error(new Error("USB removed")) }
  emit(text: string) {
    const action = () => {
      if (this.fragmented) for (const char of text) this.controller.enqueue(this.encoder.encode(char));
      else this.controller.enqueue(this.encoder.encode(text));
    };
    if (this.responseDelay) setTimeout(action, this.responseDelay); else action();
  }
  private async receiveWrite(bytes: Uint8Array) {
    if (bytes.length === 1 && bytes[0] === 0x85) { this.writes.push("<JOG_CANCEL>"); this.emit(this.status()); return }
    if (bytes.length === 1 && bytes[0] === 0x18) { this.writes.push("<RESET>"); this.emit("Grbl 1.1h ['$' for help]\r\n"); return }
    const value = new TextDecoder().decode(bytes);
    if (Date.now() < this.readyAt) {
      this.writes.push(value.trim() || "<REALTIME>");
      return;
    }
    if (value === "?") { this.writes.push("?"); this.emit(this.status()); return }
    if (value === "!") { this.writes.push("!"); this.emit("<Hold:0|MPos:0.000,0.000,0.000|WPos:0.000,0.000,0.000>\r\n"); return }
    const line = value.trim(); this.writes.push(line);
    const responses: Record<string, string> = {
      "$I": "[VER:1.1h.20261125:MOCK]\r\nok\r\n",
      "$$": "$6=0\r\n$20=0\r\n$21=0\r\n$22=0\r\n$30=10000\r\n$31=0\r\n$100=800\r\n$101=800\r\n$102=800\r\n$110=1000\r\n$111=1000\r\n$112=200\r\n$120=50\r\n$121=50\r\n$122=20\r\n$130=300\r\n$131=180\r\n$132=45\r\nok\r\n",
      "$G": this.spindleRunning ? "[GC:G0 G54 G17 G21 G90 G94 M3 M9]\r\nok\r\n" : "[GC:G0 G54 G17 G21 G90 G94 M5 M9]\r\nok\r\n",
      "$#": "[G54:0,0,0]\r\n[PRB:0,0,0:0]\r\nok\r\n",
      "$N": "$N0=\r\n$N1=\r\nok\r\n",
    };
    if (responses[line]) { this.emit(responses[line]); return }
    const knownXY = /^G21 G92 X(-?[\d.]+) Y(-?[\d.]+)$/.exec(line);
    if (knownXY) this.workXY = knownXY.slice(1).join(",");
    if (line === "G0 X0") this.workXY = `0.000,${this.workXY.split(",")[1]}`;
    if (line === "G0 Y0") this.workXY = `${this.workXY.split(",")[0]},0.000`;
    if (/^\$J=/.test(line)) { this.emit("ok\r\n<Idle|MPos:0.100,0.000,0.000|WPos:0.100,0.000,0.000>\r\n"); return }
    if (/G38\.2/.test(line)) {
      if (this.probeActive) { this.emit("ALARM:4\r\n"); return }
      if (this.probeFailure) { this.emit("ALARM:5\r\n"); return }
      this.probeActive = true;
      this.emit("[PRB:1.000,2.000,-1.250:1]\r\nok\r\n");
      return;
    }
    if (/^G0 Z/.test(line)) {
      this.retractPollsRemaining = this.retractStatusPolls;
      if (!this.retractPollsRemaining) this.probeActive = false;
    }
    this.emit("ok\r\n");
  }
  private status() {
    if (this.retractPollsRemaining > 0) {
      this.retractPollsRemaining--;
      return `<Run|MPos:0.000,0.000,-1.250|WPos:0.000,0.000,-1.250${this.probeActive ? "|Pn:P" : ""}>\r\n`;
    }
    if (this.probeActive && this.retractStatusPolls) this.probeActive = false;
    return `<Idle|MPos:0.000,0.000,0.000|WPos:${this.workXY},0.000${this.probeActive ? "|Pn:P" : ""}>\r\n`;
  }
}

const create = (port = new MockSerialPort()) => {
  const serial: SerialApiLike = { requestPort: async () => port };
  const transport = new WebSerialTransport({ baudRate: 115200, serial });
  const session = new GrblSession(transport, cloneAleProfile());
  return { port, transport, session };
};

describe("P4A transport Web Serial et diagnostic", () => {
  it("n’ouvre le port que sur connexion et n’envoie aucune commande automatique", async () => {
    const { port, session } = create();
    expect(port.opened).toBeNull();
    await session.connect(); await wait();
    expect(port.opened?.baudRate).toBe(115200);
    expect(port.writes).toEqual([]);
    expect(session.snapshot().firmware).toContain("Grbl 1.1h");
    expect(session.snapshot().positionConfirmed).toBe(false);
  });

  it("assemble les réponses fragmentées et exporte les paramètres sans écriture", async () => {
    const port = new MockSerialPort(); port.fragmented = true;
    const { session } = create(port); await session.connect(); await wait();
    const report = await session.runReadOnlyDiagnostic();
    expect(report.derived.stepsPerMm).toEqual({ x: 800, y: 800, z: 800 });
    expect(report.derived.configuredTravel).toEqual({ x: 300, y: 180, z: 45 });
    expect(port.writes).toEqual(["$I", "$$", "$G", "$#", "$N", "?"]);
    expect(port.writes.some((line) => /^\$\d+=/.test(line))).toBe(false);
  });

  it("attend réellement la fin du démarrage GRBL avant le diagnostic", async () => {
    const port = new MockSerialPort();
    port.startupDelay = 650;
    const { session } = create(port);
    await session.connect();
    await session.waitForControllerReady(4000);
    const report = await session.runReadOnlyDiagnostic();
    expect(report.firmware).toContain("Grbl 1.1h");
    expect(port.writes.filter((line) => line === "?").length).toBeGreaterThanOrEqual(2);
    expect(port.writes).toContain("$I");
  });

  it("gère les réponses tardives, la fermeture et la perte de connexion", async () => {
    const port = new MockSerialPort(); port.responseDelay = 5;
    const { session } = create(port); await session.connect(); await wait();
    expect((await session.readDiagnosticCommand("$I", 100)).some((line) => line.includes("VER"))).toBe(true);
    port.drop(); await wait();
    expect(session.snapshot().state).toBe("Disconnected");
    expect(session.snapshot().realMotionArmed).toBe(false);
    expect(session.snapshot().positionConfirmed).toBe(false);
  });

  it("signale un délai dépassé sans débloquer une commande concurrente", async () => {
    const port = new MockSerialPort(); port.responseDelay = 30;
    const { session } = create(port); await session.connect(); await wait(40);
    await expect(session.readDiagnosticCommand("$I", 2)).rejects.toThrow(/Délai/);
    expect(session.snapshot().commandInFlight).toBe(false);
  });

  it("refuse l’armement si le firmware est incompatible", async () => {
    const { session } = create(new MockSerialPort("Grbl 0.9j ['$' for help]\r\n"));
    await session.connect(); await wait(); await session.runReadOnlyDiagnostic();
    expect(() => session.armRealMotion(true)).toThrow(/GRBL 1.1/);
  });

  it("invalide les références lors d’un reset à l’ouverture ou logiciel", async () => {
    const { port, session } = create(); await session.connect(); await wait();
    await session.runReadOnlyDiagnostic(); session.armRealMotion(true);
    expect(session.snapshot().realMotionArmed).toBe(true);
    await session.reset(); await wait();
    expect(port.writes.at(-1)).toBe("<RESET>");
    expect(session.snapshot().realMotionArmed).toBe(false);
  });
});

describe("P4B pilotage manuel réel protégé", () => {
  it("bloque le mouvement avant diagnostic et armement", async () => {
    const { session } = create(); await session.connect(); await wait();
    await expect(session.jog("X", 0.1, 50)).rejects.toThrow(/non armés/);
    expect(() => session.armRealMotion(true)).toThrow(/diagnostic|identifié/i);
  });

  it("sérialise le jog, accepte l’annulation et utilise G92 sans EEPROM", async () => {
    const { port, session } = create(); await session.connect(); await wait();
    await session.runReadOnlyDiagnostic(); session.armRealMotion(true);
    await session.jog("X", 0.1, 50);
    await session.cancelJog();
    await session.setWorkZero(["X", "Y"]);
    expect(port.writes).toContain("$J=G91 G21 X0.100 F50");
    expect(port.writes).toContain("<JOG_CANCEL>");
    expect(port.writes).toContain("G92 X0 Y0");
    expect(port.writes.some((line) => /^\$\d+=/.test(line))).toBe(false);
  });

  it("rétablit XY sur un point connu sans mouvement et sans valider Z", async () => {
    const { port, session } = create();
    await session.connect();
    await session.runReadOnlyDiagnostic();
    session.armRealMotion(true);
    const start = port.writes.length;
    port.spindleRunning = true;
    await expect(session.setKnownWorkXY(39.375, 13.3)).rejects.toThrow(/broche/);
    expect(port.writes.slice(start)).toEqual(["$G"]);
    port.spindleRunning = false;
    await session.setKnownWorkXY(39.375, 13.3);
    expect(port.writes.slice(start + 1)).toEqual(["$G", "?", "G21 G92 X39.375 Y13.300", "?"]);
    expect(session.snapshot().wpos).toEqual({ x: 39.375, y: 13.3, z: 0 });
    expect(session.snapshot().workOriginReady).toBe(false);
  });
  it("interdit un retour sans références et une exécution sans autorisation", async () => {
    const { session } = create(); await session.connect(); await wait();
    expect(() => session.load("G0 X1")).toThrow(/interdite/);
    await session.runReadOnlyDiagnostic(); session.armRealMotion(true);
    await expect(session.returnToWorkOrigin(5)).rejects.toThrow(/références XY et Z/);
  });

  it("revient à XY0 à hauteur constante avec XY recalé et un zéro Z non validé", async () => {
    const { port, session } = create();
    await session.connect();
    await session.runReadOnlyDiagnostic();
    session.armRealMotion(true);
    await expect(session.returnToWorkOrigin("current")).rejects.toThrow(/repère XY valide/);
    await session.setKnownWorkXY(39.375, 13.3);
    expect(session.snapshot().workXYReady).toBe(true);
    expect(session.snapshot().workOriginReady).toBe(false);
    const start = port.writes.length;
    await session.returnToWorkOrigin("current");
    expect(port.writes.slice(start).filter((line) => line !== "?")).toEqual([
      "M5", "G90 G21", "G0 X0", "G0 Y0",
    ]);
    expect(session.snapshot().wpos).toEqual({ x: 0, y: 0, z: 0 });
    expect(session.snapshot().workOriginReady).toBe(false);
  });

  it("revient à XY0 après arrêt de broche et dégagement Z, sans réécrire les origines", async () => {
    const { port, session } = create(); await session.connect(); await wait();
    await session.runReadOnlyDiagnostic(); session.armRealMotion(true);
    await session.setWorkZero(["X", "Y", "Z"]);
    const start = port.writes.length;
    await session.returnToWorkOrigin(5);
    expect(port.writes.slice(start).filter((line) => line !== "?")).toEqual([
      "M5", "G90 G21", "G0 Z5.000", "G0 X0", "G0 Y0",
    ]);
    expect(session.snapshot().workOriginReady).toBe(true);
    await session.interrupt();
    await expect(session.returnToWorkOrigin(5)).rejects.toThrow(/Idle/);
  });
});

describe("P4C palpage Z simple", () => {
  const request = {
    plateThickness: 0.8, maxTravel: 5, searchFeed: 40, retractHeight: 1,
    doubleProbe: false, secondFeed: 10, spindleStoppedConfirmed: true,
    directCopperExperimentalConfirmed: false,
  };

  it("refuse une sonde déjà active et un palpage sans contact", async () => {
    const active = new MockSerialPort(); active.probeActive = true;
    const activeSession = create(active).session; await activeSession.connect(); await wait();
    await activeSession.runReadOnlyDiagnostic(); activeSession.armRealMotion(true);
    await expect(activeSession.probeZ(request)).rejects.toThrow(/déjà active/);

    const failed = new MockSerialPort(); failed.probeFailure = true;
    const failedSession = create(failed).session; await failedSession.connect(); await wait();
    await failedSession.runReadOnlyDiagnostic(); failedSession.armRealMotion(true);
    await expect(failedSession.probeZ(request)).rejects.toThrow(/ALARM:5/);
    expect(failed.writes.some((line) => /^G92 Z/.test(line))).toBe(false);
  });

  it("valide [PRB], remonte et applique exactement 0,80 mm avec G92", async () => {
    const { port, session } = create(); await session.connect(); await wait();
    await session.runReadOnlyDiagnostic(); session.armRealMotion(true);
    const results = await session.probeZ(request);
    expect(results).toEqual([{ x: 1, y: 2, z: -1.25, success: true }]);
    expect(port.writes).toContain("G38.2 Z-5.000 F40");
    expect(port.writes).toContain("G0 Z1.000");
    expect(port.writes).toContain("G92 Z1.800");
    const probeIndex = port.writes.indexOf("G38.2 Z-5.000 F40");
    expect(port.writes[probeIndex - 1]).toBe("G91");
    const retractIndex = port.writes.indexOf("G0 Z1.000", probeIndex);
    expect(retractIndex).toBeGreaterThan(probeIndex);
    expect(port.writes.indexOf("G90", retractIndex)).toBeGreaterThan(retractIndex);
  });

  it("attend la fin physique de la remontée avant de relire PROBE", async () => {
    const port = new MockSerialPort(); port.retractStatusPolls = 1;
    const { session } = create(port); await session.connect(); await wait();
    await session.runReadOnlyDiagnostic(); session.armRealMotion(true);
    await expect(session.probeZ(request)).resolves.toHaveLength(1);
    const retractIndex = port.writes.indexOf("G0 Z1.000");
    const absoluteIndex = port.writes.indexOf("G90", retractIndex);
    expect(port.writes.slice(retractIndex + 1, absoluteIndex)).toContain("?");
    expect(port.writes.slice(retractIndex + 1, absoluteIndex).filter((line)=>line==="?").length).toBeGreaterThanOrEqual(2);
  });

  it("exige une confirmation supplémentaire pour le cuivre direct", async () => {
    const { session } = create(); await session.connect(); await wait();
    await session.runReadOnlyDiagnostic(); session.armRealMotion(true);
    await expect(session.probeZ({ ...request, plateThickness: 0 })).rejects.toThrow(/cuivre direct/);
  });

  it("refuse G38.2 si l’état modal ne confirme pas M5", async () => {
    const port = new MockSerialPort(); port.spindleRunning = true;
    const { session } = create(port); await session.connect(); await wait();
    await session.runReadOnlyDiagnostic(); session.armRealMotion(true);
    await expect(session.probeZ(request)).rejects.toThrow(/M5/);
    expect(port.writes.some((line) => line.startsWith("G38.2"))).toBe(false);
  });

  it("effectue deux contacts explicites avant la compensation finale", async () => {
    const { port, session } = create(); await session.connect(); await wait();
    await session.runReadOnlyDiagnostic(); session.armRealMotion(true);
    const results = await session.probeZ({ ...request, doubleProbe: true });
    expect(results).toHaveLength(2);
    expect(port.writes.filter((line) => line.startsWith("G38.2"))).toHaveLength(2);
    expect(port.writes.filter((line) => line === "G92 Z1.800")).toHaveLength(1);
  });
});
