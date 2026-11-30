import { describe, expect, it } from "vitest";
import { addSpindleStabilization, createDryRunProgram } from "../../src/gcode/dry-run";
import { GrblSession, type RealProgramAuthorization } from "../../src/grbl/session";
import type { GrblRealtimeCommand, GrblTransport, GrblTransportEvent } from "../../src/grbl/transport";
import { cloneGenericProfile } from "../../src/machine/profile";

const engraving = [
  "G17 G21 G90 G94",
  "M3 S8000",
  "G0 Z2",
  "G0 X1 Y1",
  "G1 Z-0.06 F30",
  "G1 X5 Y1 F100",
  "G0 Z2",
  "M5",
  "M30",
].join("\n");

class RealMockTransport implements GrblTransport {
  readonly kind = "web-serial" as const;
  connected = false;
  writes: string[] = [];
  realtime: GrblRealtimeCommand[] = [];
  private listeners = new Set<(event: GrblTransportEvent) => void>();
  subscribe(listener: (event: GrblTransportEvent) => void) { this.listeners.add(listener); return () => this.listeners.delete(listener) }
  protected emit(data: string) { for (const listener of this.listeners) listener({ type: "data", data }) }
  async connect() { this.connected = true; this.emit("Grbl 1.1h ['$' for help]\r\n<Idle|MPos:0,0,0|WPos:0,0,0|Bf:15,128>\r\n") }
  async disconnect(reason = "test") { this.connected = false; for (const listener of this.listeners) listener({ type: "disconnected", reason }) }
  async writeRealtime(command: GrblRealtimeCommand) {
    this.realtime.push(command);
    if (command === "?") this.emit("<Idle|MPos:0,0,0|WPos:0,0,0|Bf:15,128>\r\n");
    if (command === "!") this.emit("<Hold:0|MPos:0,0,0|WPos:0,0,0>\r\n");
    if (command === "~") this.emit("<Run|MPos:0,0,0|WPos:0,0,0>\r\n");
  }
  async writeLine(line: string) {
    this.writes.push(line);
    if (line === "$I") this.emit("[VER:1.1h.20260101:P6-MOCK]\r\nok\r\n");
    else if (line === "$$") this.emit("$30=10000\r\n$110=1000\r\n$111=1000\r\n$112=200\r\nok\r\n");
    else if (line === "$G") this.emit("[GC:G0 G54 G17 G21 G90 G94 M5]\r\nok\r\n");
    else if (line === "$#") this.emit("[G54:0,0,0]\r\nok\r\n");
    else if (line === "$N") this.emit("$N0=\r\n$N1=\r\nok\r\n");
    else queueMicrotask(() => this.emit("ok\r\n<Idle|MPos:0,0,0|WPos:0,0,0|Bf:15,128>\r\n"));
  }
  inject(line: string) { this.emit(`${line}\r\n`) }
}

class StoppableTransport extends RealMockTransport {
  cutting = false;
  spindleReportedRunning = false;
  driftAfterReset = false;
  private stopState = "Run";
  private machine = "10,20,-1";
  private work = "4,6,-0.05";

  override async writeRealtime(command: GrblRealtimeCommand) {
    if (!this.cutting) return super.writeRealtime(command);
    this.realtime.push(command);
    if (command === "!") this.stopState = "Hold:1";
    if (command === "?") {
      const work = this.work.split(",").map(Number);
      const offset = this.machine.split(",").map((value, axis) => Number(value) - work[axis]);
      const wco = this.stopState === "Hold:1" ? "" : `|WCO:${offset.join(",")}`;
      this.emit(`<${this.stopState}|MPos:${this.machine}${wco}${this.spindleReportedRunning ? "|A:S" : ""}>\r\n`);
      if (this.stopState === "Hold:1") this.stopState = "Hold:0";
    }
    if (command === "spindle-stop") {
      if (this.stopState !== "Hold:0" || !this.spindleReportedRunning)
        throw new Error("Bascule de broche non confirmée");
      this.spindleReportedRunning = false;
    }
    if (command === "reset") {
      if (this.stopState !== "Hold:0") throw new Error("Reset avant immobilisation");
      this.stopState = "Idle";
      if (this.driftAfterReset) this.machine = "11,20,-1";
      this.work = this.machine;
      this.emit("Grbl 1.1h ['$' for help]\r\n");
    }
  }

  override async writeLine(line: string) {
    if (!this.cutting || line.startsWith("$")) return super.writeLine(line);
    this.writes.push(line);
    if (this.stopState !== "Idle") return;
    if (line.startsWith("G21 G90 G92")) this.work = "4,6,-0.05";
    this.emit("ok\r\n");
  }
}

const authorization: RealProgramAuthorization = {
  analysisPassed: true,
  operationKind: "isolation",
  referencesConfirmed: true,
  xyReferencePreserved: true,
  zReferenceConfirmed: true,
  pinsRemovedConfirmed: true,
  physicalStopReady: true,
  dryRun: false,
  spindleRotationAuthorized: true,
  experimentalTool: false,
  experimentalToolConfirmed: false,
  outerCutLastConfirmed: true,
};

async function armedSession() {
  const transport = new RealMockTransport(), session = new GrblSession(transport, cloneGenericProfile());
  await session.connect();
  await session.runReadOnlyDiagnostic();
  session.armRealMotion(true);
  return { transport, session };
}

describe("P6 parcours à vide", () => {
  it("neutralise la broche, relève Z et conserve XY", () => {
    const result = createDryRunProgram(engraving, 2, { policy: "external", safeZ: .5 });
    expect(result.gcode).not.toMatch(/\bM0?[34]\b/i);
    expect(result.gcode).toContain("G1 Z1.9400 F30");
    expect(result.gcode).toContain("G1 X5 Y1 F100");
    expect(result.report.minZ).toBeCloseTo(1.94, 6);
  });

  it("refuse tout Z relatif et un dégagement insuffisant", () => {
    expect(() => createDryRunProgram("G21 G91\nG1 Z-1 F10\nM30", 2)).toThrow(/Z relatif/);
    expect(() => createDryRunProgram(engraving, .1)).toThrow(/0,5/);
  });

  it("ajoute une temporisation bornée après la commande de broche", () => {
    const prepared = addSpindleStabilization(engraving, 2);
    expect(prepared).toMatch(/M3 S8000\n\(ALE P6 STABILISATION BROCHE 2\.0 S\)\nG4 P2\.000/);
    expect(() => addSpindleStabilization(engraving, 31)).toThrow(/0 et 30/);
  });
});

describe("P6 streaming GRBL réel", () => {
  it.each([false, true])("immobilise et arrête sans déplacement après reset, position changée : %s", async (drift) => {
    const transport = new StoppableTransport();
    const session = new GrblSession(transport, cloneGenericProfile());
    await session.connect();
    await session.runReadOnlyDiagnostic();
    session.armRealMotion(true);
    await session.setWorkZero(["X", "Y", "Z"]);
    transport.cutting = true;
    transport.driftAfterReset = drift;
    session.load(engraving, authorization);
    await session.start();
    const start = transport.writes.length;
    expect(await session.stopManufacturing()).toBe(!drift);
    expect(transport.realtime.filter((value) => value !== "?")).toEqual(["!", "reset"]);
    expect(transport.writes.slice(start)).toEqual(drift
      ? ["M5", "$G"]
      : ["M5", "$G", "G21 G90 G92 X4.000 Y6.000 Z-0.050"]);
    expect(session.snapshot().workOriginReady).toBe(!drift);
    expect(session.snapshot().requiresReload).toBe(true);
    await expect(session.resume()).rejects.toThrow(/Reprise automatique interdite/);
    session.dispose();
  });
  it("garde l’arrêt de broche accessible après une erreur pendant un perçage", async () => {
    const transport = new StoppableTransport();
    const session = new GrblSession(transport, cloneGenericProfile());
    await session.connect();
    await session.runReadOnlyDiagnostic();
    session.armRealMotion(true);
    await session.setWorkZero(["X", "Y", "Z"]);
    transport.cutting = true;
    transport.spindleReportedRunning = true;
    session.load(engraving, { ...authorization, operationKind: "drill" });
    await session.start();
    transport.inject("error:20");
    expect(session.snapshot().programNeedsStop).toBe(true);
    expect(await session.stopManufacturing()).toBe(false);
    expect(transport.realtime.filter((command) => command !== "?"))
      .toEqual(["!", "spindle-stop", "reset"]);
    expect(transport.writes).toContain("M5");
    expect(session.snapshot().workOriginReady).toBe(false);
    expect(session.snapshot().programNeedsStop).toBe(false);
    session.dispose();
  });
  it("exige les confirmations puis confirme l’exécution uniquement à Idle", async () => {
    const { session } = await armedSession();
    expect(() => session.load(engraving)).toThrow(/confirmations de fabrication/);
    expect(() => session.load("G10 L20 P1 X0", authorization)).toThrow(/Commande interdite/);
    await expect(session.start()).rejects.toThrow(/non autorisé/);
    expect(() => session.load("M3 S1000\nM30", { ...authorization, dryRun: true, spindleRotationAuthorized: false })).toThrow(/Parcours à vide/);
    session.load(engraving, authorization);
    await session.start();
    await new Promise((resolve) => setTimeout(resolve, 20));
    const snapshot = session.snapshot();
    expect(snapshot.sent).toBe(snapshot.total);
    expect(snapshot.completed).toBe(snapshot.total);
    expect(snapshot.executedConfirmed).toBe(snapshot.total);
    expect(snapshot.state).toBe("Idle");
    session.dispose();
  });

  it("commande M3/M5 sous confirmations et désarme sur erreur", async () => {
    const { transport, session } = await armedSession();
    await expect(session.startSpindle(8000, false, true)).rejects.toThrow(/pinces/);
    await session.startSpindle(8000, true, true);
    await session.stopSpindle();
    expect(transport.writes).toContain("M3 S8000");
    expect(transport.writes).toContain("M5");
    transport.inject("error:20");
    expect(session.snapshot().state).toBe("Error");
    expect(session.snapshot().realMotionArmed).toBe(false);
    expect(session.snapshot().requiresReload).toBe(true);
    await expect(session.resume()).rejects.toThrow(/Reprise automatique interdite/);
    session.dispose();
  });

  it("prépare un changement d’outil par M5 et dégagement Z sans toucher XY", async () => {
    const { transport, session } = await armedSession();
    await session.prepareToolChange(8);
    expect(transport.writes).toContain("M5");
    expect(transport.writes).toContain("G90 G21");
    expect(transport.writes).toContain("G0 Z8.000");
    expect(transport.writes.join("\n")).not.toMatch(/G92\s+[XY]|G10|G28|G30/i);
    session.dispose();
  });

  it("exige la confirmation expérimentale pour T02 et garde la découpe extérieure en dernier", async () => {
    const { session } = await armedSession();
    expect(() => session.load(engraving, {
      ...authorization,
      operationKind: "drill",
      experimentalTool: true,
      experimentalToolConfirmed: false,
    })).toThrow(/confirmations de fabrication/);
    expect(() => session.load(engraving, {
      ...authorization,
      operationKind: "cutout",
      outerCutLastConfirmed: false,
    })).toThrow(/confirmations de fabrication/);
    session.load(engraving, {
      ...authorization,
      operationKind: "drill",
      experimentalTool: true,
      experimentalToolConfirmed: true,
    });
    session.dispose();
  });
});
