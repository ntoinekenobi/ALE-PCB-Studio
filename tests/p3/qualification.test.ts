import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { analyzeGcodeProgram } from "../../src/gcode/analyzer";
import { analyzeGeneratedGcode } from "../../src/verification/gcode";
import {
  cloneAleProfile,
  cloneGenericProfile,
  validateMachineProfile,
} from "../../src/machine/profile";
import { DEFAULT_MANUFACTURING } from "../../src/project/model";
import {
  heightMapIsCurrent,
  interpolateHeight,
  invalidateHeightMap,
  type HeightMap,
} from "../../src/probe/height-map";
import {
  planProbeGrid,
  repeatabilityStats,
  surfaceMachineZAtContact,
  validateProbeSettings,
  type ProbeSettings,
} from "../../src/probe/planning";
import { VirtualGrblTransport } from "../../src/grbl/virtual";
import { GrblSession } from "../../src/grbl/session";

const validProgram = `
(qualification P3)
G21 G17 G90 G94 G54
G0 Z5
G0 X10 Y0
M3 S1000
G1 Z-1 F100
G3 X0 Y10 I-10 J0
G2 X10 Y0 I0 J-10
G0 Z5
M5
M30
`;

const wait = (ms = 30) => new Promise((resolve) => setTimeout(resolve, ms));

describe("P3 analyseur G-Code indépendant", () => {
  it("interprète états modaux, arcs G2/G3, broche et coordonnées", () => {
    const report = analyzeGcodeProgram(validProgram, {
      policy: "external",
      toolDiameter: 1,
    });
    expect(report.errors).toEqual([]);
    expect(report.ended).toBe(true);
    expect(report.segments.length).toBeGreaterThan(20);
    expect(report.states.some((state) => state.motion === "G3")).toBe(true);
    expect(report.states.some((state) => state.spindle === "cw")).toBe(true);
    expect(report.minZ).toBe(-1);
    expect(report.estimatedSeconds).toBeGreaterThan(0);
  });

  it("convertit G20 et cumule G91 sans modifier le texte", () => {
    const source = `G20 G17 G91 G94\nG0 Z0.2\nG0 X1\nM4 S500\nG1 X1 F10\nG0 Z0.1\nM5\nM2`;
    const report = analyzeGcodeProgram(source, { policy: "external" });
    expect(report.errors).toEqual([]);
    expect(report.states.find((state) => state.line === 5)?.position.x).toBeCloseTo(50.8, 8);
    expect(report.states.find((state) => state.line === 5)?.feed).toBeCloseTo(254, 8);
    expect(source).toContain("G20");
  });

  it("conserve le profil généré strict en mm absolu", () => {
    expect(() => analyzeGeneratedGcode(validProgram.replace("G21", "G20"))).toThrow(/G20/);
    expect(() => analyzeGeneratedGcode(validProgram.replace("G90", "G91"))).toThrow(/G91/);
  });

  it("refuse commandes inconnues, cycles fixes et géométrie d’arc impossible", () => {
    expect(analyzeGcodeProgram("G21 G90 G17 G94\nG81 X1\nM30").errors[0]?.code).toBe("UNSUPPORTED_G");
    const malformed = analyzeGcodeProgram(
      "G21 G90 G17 G94\nG0 Z5\nG0 X0 Y0\nM3 S1000\nG2 X10 Y0 R1 F100\nG0 Z5\nM5\nM30",
    );
    expect(malformed.errors.map((item) => item.code)).toContain("ARC_GEOMETRY");
  });

  it("distingue avertissements d’hypothèse et erreurs bloquantes", () => {
    const report = analyzeGcodeProgram("G0 Z5\nG0 X1\nM30");
    expect(report.warnings.some((item) => item.code === "ASSUMPTION")).toBe(true);
    expect(report.exportAllowed).toBe(true);
    const dangerous = analyzeGcodeProgram("G21 G90 G17 G94\nG0 Z-1\nM30");
    expect(dangerous.errors.map((item) => item.code)).toContain("RAPID_BELOW_ZERO");
    expect(dangerous.exportAllowed).toBe(false);
  });

  it("contrôle limites machine, plaque et zones interdites avec rayon outil", () => {
    const machine = cloneGenericProfile();
    machine.limitsX = { ...machine.limitsX!, max: 20 };
    const outside = analyzeGcodeProgram(validProgram.replace("X10 Y0", "X25 Y0"), {
      machine,
      toolDiameter: 1,
    });
    expect(outside.errors.map((item) => item.code)).toContain("MACHINE_LIMIT");
    const stock = {
      ...structuredClone(DEFAULT_MANUFACTURING),
      stockConfigured: true,
      stockWidth: 50,
      stockHeight: 50,
      forbiddenZones: [{ id: "clamp", name: "Bride", x: 9.6, y: -0.2, width: 0.2, height: 0.4 }],
    };
    const collision = analyzeGcodeProgram(validProgram, { stock, toolDiameter: 1 });
    expect(collision.errors.map((item) => item.code)).toContain("FORBIDDEN_ZONE");
    const distantCollinear = analyzeGcodeProgram(validProgram, {
      stock: {
        ...stock,
        stockWidth: 200,
        forbiddenZones: [{ id: "far", name: "Bride lointaine", x: 100, y: -0.2, width: 1, height: 0.4 }],
      },
      toolDiameter: 1,
    });
    expect(distantCollinear.errors.map((item) => item.code)).not.toContain("FORBIDDEN_ZONE");
  });

  it("simule les six programmes P2 à partir du texte réellement émis", () => {
    const files = [
      "01-isolation-coupon-f-cu-gbr-T1-SIMULATION-NON-VALIDE.nc",
      "02-percage-0-800-mm-coupon-pth-drl-T2-SIMULATION-NON-VALIDE.nc",
      "03-percage-1-000-mm-coupon-pth-drl-T3-SIMULATION-NON-VALIDE.nc",
      "04-percage-1-200-mm-coupon-pth-drl-T4-SIMULATION-NON-VALIDE.nc",
      "05-percage-3-200-mm-coupon-npth-drl-T5-SIMULATION-NON-VALIDE.nc",
      "06-decoupe-coupon-edge-cuts-gbr-T6-SIMULATION-NON-VALIDE.nc",
    ];
    for (const name of files) {
      const text = readFileSync(new URL(`../../reports/p2/gcode/${name}`, import.meta.url), "utf8"),
        report = analyzeGcodeProgram(text, { policy: "external" });
      expect(report.errors, name).toEqual([]);
      expect(report.segments.length, name).toBeGreaterThan(2);
      expect(report.ended, name).toBe(true);
    }
  });
});

describe("P3 transport et contrôleur GRBL virtuels", () => {
  it("assemble les réponses fragmentées et identifie le firmware virtuel", async () => {
    const transport = new VirtualGrblTransport({ fragmentSize: 2 }),
      session = new GrblSession(transport, cloneGenericProfile());
    await session.connect();
    expect(session.snapshot().state).toBe("Idle");
    expect(session.snapshot().log.some((entry) => entry.text.includes("Grbl 1.1h"))).toBe(true);
    await transport.writeLine("$H");
    expect(session.snapshot().state).toBe("Error");
    expect(session.snapshot().requiresReload).toBe(true);
    session.dispose();
  });

  it("respecte le buffer, traite ok et termine un programme", async () => {
    const profile = cloneGenericProfile();
    profile.rxBuffer = 32;
    const session = new GrblSession(new VirtualGrblTransport({ responseDelayMs: 3 }), profile);
    await session.connect();
    session.load("G21\nG90\nG0 X1\nG0 X2\nG0 X3\nM30");
    await session.start();
    expect(session.snapshot().bufferUsed).toBeLessThanOrEqual(32);
    await wait(80);
    expect(session.snapshot().completed).toBe(6);
    expect(session.snapshot().state).toBe("Idle");
  });

  it("pause et reprend explicitement", async () => {
    const session = new GrblSession(
      new VirtualGrblTransport({ responseDelayMs: 30 }),
      cloneGenericProfile(),
    );
    await session.connect();
    session.load("G21\nG90\nG0 X1\nG0 X2\nG0 X3\nM30");
    await session.start();
    await session.pause();
    expect(session.snapshot().state).toBe("Hold");
    await session.resume();
    await wait(90);
    expect(session.snapshot().state).toBe("Idle");
  });

  it("interdit la reprise après déconnexion ou reset", async () => {
    const session = new GrblSession(
      new VirtualGrblTransport({ disconnectOnLine: 2 }),
      cloneGenericProfile(),
    );
    await session.connect();
    session.load("G21\nG90\nG0 X1\nM30");
    await session.start();
    await wait();
    expect(session.snapshot().state).toBe("Disconnected");
    expect(session.snapshot().requiresReload).toBe(true);
    await expect(session.resume()).rejects.toThrow(/interdite/);

    const resetSession = new GrblSession(new VirtualGrblTransport(), cloneGenericProfile());
    await resetSession.connect();
    resetSession.load("G0 X1\nM30");
    await resetSession.reset();
    expect(resetSession.snapshot().requiresReload).toBe(true);
    await expect(resetSession.start()).rejects.toThrow(/Relancer explicitement l’opération/);
  });

  it("gèle la file sur error et ALARM", async () => {
    const errorSession = new GrblSession(new VirtualGrblTransport({ errorOnLine: 2 }), cloneGenericProfile());
    await errorSession.connect();
    errorSession.load("G21\nBAD\nG0 X1\nM30");
    await errorSession.start();
    await wait();
    expect(errorSession.snapshot().state).toBe("Error");
    expect(errorSession.snapshot().requiresReload).toBe(true);

    const alarmSession = new GrblSession(new VirtualGrblTransport({ alarmOnLine: 2 }), cloneGenericProfile());
    await alarmSession.connect();
    alarmSession.load("G21\nG90\nG0 X1\nM30");
    await alarmSession.start();
    await wait();
    expect(alarmSession.snapshot().state).toBe("Alarm");
  });

  it("simule jog et origine sans transport physique", async () => {
    const session = new GrblSession(new VirtualGrblTransport(), cloneGenericProfile());
    await session.connect();
    await session.jog("X", 1, 100);
    await wait();
    await session.poll();
    expect(session.snapshot().mpos.x).toBeCloseTo(1, 3);
    await session.setWorkZero(["X"]);
    await wait();
    await session.poll();
    expect(session.snapshot().wpos.x).toBeCloseTo(0, 3);
    session.load("G20\nG91\nG0 X1\nM30");
    await session.start();
    await wait();
    expect(session.snapshot().mpos.x).toBeCloseTo(26.4, 3);
    session.confirmPosition();
    expect(session.snapshot().positionConfirmed).toBe(true);
    await session.returnToWorkOrigin(5);
    await wait();
    await session.poll();
    expect(session.snapshot().wpos.x).toBeCloseTo(0, 3);
    expect(session.snapshot().wpos.z).toBeCloseTo(5, 3);
    await session.cancelJog();
    await expect(session.jog("X", 0, 100)).rejects.toThrow(/Pas de jog/);
  });
});

describe("P3 profils machine et préparation du palpage", () => {
  it("valide le profil CNC 3018 indicatif et refuse des limites inversées", () => {
    const profile = cloneGenericProfile();
    expect(validateMachineProfile(profile).indicative).toBe(true);
    expect(() => validateMachineProfile({ ...profile, limitsX: { min: 10, max: 0 } })).toThrow(/inversé/);
    const ale = validateMachineProfile(cloneAleProfile());
    expect(ale.name).toBe("ALE CNC 3018");
    expect(ale.limitSwitches).toBe(false);
    expect(ale.homingAvailable).toBe(false);
    expect(ale.origin).toBe("manual-xy");
    expect(ale.zProbe).toBe(true);
    expect(ale.probePlateThickness).toBe(0.8);
    expect(ale.travelX).toBeNull();
    expect(ale.maxFeedXY).toBeNull();
    expect(ale.firmware).toBeNull();
    const aleSession = new GrblSession(new VirtualGrblTransport(), ale);
    expect(aleSession.snapshot().bufferSize).toBe(128);
    expect(aleSession.snapshot().bufferIndicative).toBe(true);
    aleSession.dispose();
  });

  it("prépare les deux modes de palpage et corrige l’épaisseur de contact", () => {
    const plate: ProbeSettings = {
      mode: "plate",
      plateThickness: 0.8,
      searchFeed: 50,
      maxTravel: 10,
      retractHeight: 2,
      doubleProbe: true,
      secondFeed: 10,
    };
    expect(validateProbeSettings(plate).plateThickness).toBe(0.8);
    expect(surfaceMachineZAtContact(12.345, plate)).toBeCloseTo(11.545, 12);
    expect(surfaceMachineZAtContact(12.345, { ...plate, mode: "direct-copper", plateThickness: 0 })).toBeCloseTo(12.345, 12);
    expect(() => validateProbeSettings({ ...plate, mode: "direct-copper" })).toThrow(/0 mm/);
  });

  it("calcule la répétabilité et planifie une grille hors fixations", () => {
    const stats = repeatabilityStats([1, 1.01, 0.99, 1]);
    expect(stats.mean).toBeCloseTo(1, 12);
    expect(stats.maxSpread).toBeCloseTo(0.02, 12);
    expect(stats.standardDeviation).toBeCloseTo(Math.sqrt(0.00005), 12);
    const plan = planProbeGrid(
      { minX: 0, maxX: 10, minY: 0, maxY: 10 },
      5,
      [{ id: "clamp", name: "Bride", x: 4.5, y: 4.5, width: 1, height: 1 }],
      {
        mode: "plate",
        plateThickness: 0.8,
        searchFeed: 50,
        maxTravel: 10,
        retractHeight: 2,
        doubleProbe: false,
        secondFeed: 10,
      },
    );
    expect(plan.points).toHaveLength(9);
    expect(plan.blockedCount).toBe(1);
    expect(plan.measurableCount).toBe(8);
    expect(plan.points.find((point) => point.x === 5 && point.y === 5)?.blockedBy).toBe("Bride");
    expect(plan.estimatedSeconds).toBeGreaterThan(0);
  });

  it("interpole bilinéairement, refuse l’extrapolation et invalide au changement d’outil", () => {
    const map: HeightMap = {
      id: "synthetic",
      source: "synthetic",
      x: [0, 10],
      y: [0, 10],
      points: [
        { x: 0, y: 0, z: 0, valid: true },
        { x: 10, y: 0, z: 1, valid: true },
        { x: 0, y: 10, z: 2, valid: true },
        { x: 10, y: 10, z: 3, valid: true },
      ],
      referenceFingerprint: "ref-a",
      toolId: "tool-a",
      createdAt: new Date().toISOString(),
      invalidatedReason: null,
    };
    expect(interpolateHeight(map, 5, 5)).toBeCloseTo(1.5, 12);
    expect(() => interpolateHeight(map, 11, 5)).toThrow(/hors/);
    expect(heightMapIsCurrent(map, "ref-a", "tool-a")).toBe(true);
    expect(heightMapIsCurrent(map, "ref-a", "tool-b")).toBe(false);
    expect(() => interpolateHeight(invalidateHeightMap(map, "origine modifiée"), 5, 5)).toThrow(/invalidée/);
  });
});
