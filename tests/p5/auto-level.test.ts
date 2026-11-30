import { describe, expect, it } from "vitest";
import { GrblSession } from "../../src/grbl/session";
import { VirtualGrblTransport } from "../../src/grbl/virtual";
import { cloneAleProfile } from "../../src/machine/profile";
import { compensateGcodeWithHeightMap } from "../../src/probe/compensation";
import {
  heightMapStats,
  interpolateHeight,
  type HeightMap,
} from "../../src/probe/height-map";
import { planProbeGrid, type ProbeSettings } from "../../src/probe/planning";
import {
  newProject,
  projectPhysicalFingerprint,
} from "../../src/project/model";
import { decodeProject, encodeProject } from "../../src/project/validation";

const direct: ProbeSettings = {
  mode: "direct-copper",
  plateThickness: 0,
  searchFeed: 50,
  maxTravel: 5,
  retractHeight: 2,
  doubleProbe: false,
  secondFeed: 10,
};

const map = (): HeightMap => ({
  id: "p5-map",
  source: "real-probe",
  x: [0, 5, 10],
  y: [0, 5, 10],
  points: [
    0, 0.05, 0.1,
    0.1, 0.15, 0.2,
    0.2, 0.25, 0.3,
  ].map((z, index) => ({
    x: [0, 5, 10][index % 3],
    y: [0, 5, 10][Math.floor(index / 3)],
    z,
    valid: true,
  })),
  referenceFingerprint: "physical-a",
  toolId: "v30",
  createdAt: "2026-11-25T15:00:00.000Z",
  invalidatedReason: null,
  mode: "direct-copper",
  plateThickness: 0,
  referenceZ: 0,
  spacing: 5,
});

const gcode = [
  "G17 G21 G90 G94",
  "M3 S10000",
  "G0 X0 Y0 Z2",
  "G1 Z-0.1 F30",
  "G1 X10 Y0 F100",
  "G1 X10 Y10",
  "G1 X0 Y10",
  "G1 X0 Y0",
  "G0 Z2",
  "M5",
  "M30",
].join("\n");

describe("P5 planification et carte de hauteur", () => {
  it("prépare le premier essai 20 × 20 mm à 5 mm avec exactement 25 points", () => {
    const plan = planProbeGrid(
      { minX: 0, maxX: 20, minY: 0, maxY: 20 },
      5,
      [],
      direct,
    );
    expect(plan.x).toEqual([0, 5, 10, 15, 20]);
    expect(plan.y).toEqual([0, 5, 10, 15, 20]);
    expect(plan.points).toHaveLength(25);
    expect(plan.measurableCount).toBe(25);
    expect(plan.estimatedSeconds).toBeGreaterThan(0);
  });

  it("calcule les statistiques et l’interpolation bilinéaire de la surface", () => {
    const stats = heightMapStats(map());
    expect(stats).toEqual({ count: 9, invalid: 0, min: 0, max: 0.3, spread: 0.3 });
    expect(interpolateHeight(map(), 2.5, 7.5)).toBeCloseTo(0.175, 12);
  });

  it("refuse toute extrapolation et toute cellule contenant un point invalide", () => {
    expect(() => interpolateHeight(map(), 10.01, 5)).toThrow(/hors de la grille/);
    const incomplete = map();
    incomplete.points[4] = { ...incomplete.points[4], z: null, valid: false };
    expect(() => interpolateHeight(incomplete, 4, 4)).toThrow(/cellule incomplète/);
  });

  it("persiste la carte et les deux versions du programme dans le projet", () => {
    const project = newProject();
    const fingerprint = projectPhysicalFingerprint(project);
    const storedMap = { ...map(), referenceFingerprint: fingerprint };
    project.autoLevel = {
      map: storedMap,
      compensatedPrograms: [{
        name: "isolation.nc",
        toolId: "v30",
        originalGcode: gcode,
        compensatedGcode: `${gcode}\n(P5)`,
        mapId: storedMap.id,
        createdAt: "2026-11-25T15:01:00.000Z",
        segmentLength: 0.25,
        analysisErrors: [],
      }],
    };
    const restored = decodeProject(encodeProject(project));
    expect(restored.autoLevel.map?.points).toHaveLength(9);
    expect(restored.autoLevel.compensatedPrograms[0].originalGcode).toBe(gcode);
    expect(restored.autoLevel.compensatedPrograms[0].compensatedGcode).toContain("(P5)");
  });

  it("fait varier l’empreinte quand la plaque, les origines ou les opérations changent", () => {
    const project = newProject();
    const before = projectPhysicalFingerprint(project);
    project.manufacturing.placementX = 0.01;
    expect(projectPhysicalFingerprint(project)).not.toBe(before);
  });
});

describe("P5 compensation G-Code", () => {
  it("segmente, corrige Z, conserve l’original et repasse l’analyseur P3", () => {
    const result = compensateGcodeWithHeightMap(gcode, map(), {
      maxSegmentLength: 2.5,
      toolDiameter: 3.175,
      toolAngle: 30,
      toolTipDiameter: 0.1,
    });
    expect(result.original).toBe(gcode);
    expect(result.generatedSegments).toBeGreaterThan(result.originalAnalysis.segments.length);
    expect(result.minCorrection).toBeCloseTo(0, 12);
    expect(result.maxCorrection).toBeCloseTo(0.3, 12);
    expect(result.compensatedAnalysis.errors).toEqual([]);
    expect(result.compensated).toContain("ALE PCB STUDIO P5");
    expect(result.compensated).toContain("X5.0000");
    expect(result.effectiveVBitDiameter).toBeCloseTo(0.1535898, 6);
  });

  it("laisse les déplacements de sécurité hors grille sans extrapoler la coupe", () => {
    const withOutsideRapid = gcode.replace("G0 X0 Y0 Z2", "G0 Z2\nG0 X-2 Y-2\nG0 X0 Y0");
    const result = compensateGcodeWithHeightMap(withOutsideRapid, map(), {
      maxSegmentLength: 2.5,
      toolDiameter: 3.175,
      toolAngle: 30,
      toolTipDiameter: 0.1,
    });
    expect(result.compensated).toContain("G0 X-2.0000 Y-2.0000 Z2.0000");
    expect(result.compensatedAnalysis.errors).toEqual([]);
  });

  it("conserve le Z0 palpeur si la première mesure de cuivre est basse", () => {
    const measured = map();
    measured.referenceZ = -0.15;
    measured.points = measured.points.map((point) => ({ ...point, z: point.z! - 0.15 }));
    const result = compensateGcodeWithHeightMap(gcode, measured, {
      maxSegmentLength: 0.25, toolDiameter: 0.1, toolAngle: 30, toolTipDiameter: 0.1,
    });
    expect(result.compensated).toContain("G1 X0.0000 Y0.0000 Z-0.2500");
    expect(result.minCorrection).toBeCloseTo(-0.15);
    expect(result.maxCorrection).toBeCloseTo(0.15);
  });

  it("refuse une carte incomplète, invalidée ou trop déformée", () => {
    const incomplete = map();
    incomplete.points[0] = { ...incomplete.points[0], valid: false, z: null };
    expect(() => compensateGcodeWithHeightMap(gcode, incomplete, {
      maxSegmentLength: 0.25, toolDiameter: 1, toolAngle: 0, toolTipDiameter: 0,
    })).toThrow(/incomplète/);
    const invalidated = { ...map(), invalidatedReason: "origine Z modifiée" };
    expect(() => compensateGcodeWithHeightMap(gcode, invalidated, {
      maxSegmentLength: 0.25, toolDiameter: 1, toolAngle: 0, toolTipDiameter: 0,
    })).toThrow(/invalidée/);
    const distorted = map();
    distorted.points[8] = { ...distorted.points[8], z: 2.1 };
    expect(() => compensateGcodeWithHeightMap(gcode, distorted, {
      maxSegmentLength: 0.25, toolDiameter: 1, toolAngle: 0, toolTipDiameter: 0,
    })).toThrow(/2 mm/);
  });
});

describe("P5 acquisition multipoint sur contrôleur virtuel", () => {
  it("mesure une grille sans modifier l’origine G92", async () => {
    const transport = new VirtualGrblTransport({ probeResultZ: -1.25 });
    const session = new GrblSession(transport, cloneAleProfile());
    await session.connect();
    const progress: number[] = [];
    const measurements = await session.mapSurface(
      [{ x: 0, y: 0 }, { x: 5, y: 0 }, { x: 0, y: 5 }, { x: 5, y: 5 }],
      {
        ...direct,
        spindleStoppedConfirmed: true,
        directCopperExperimentalConfirmed: true,
      },
      true,
      (completed) => progress.push(completed),
    );
    expect(measurements).toHaveLength(4);
    expect(measurements.every((point) => point.surfaceWorkZ === -1.25)).toBe(true);
    expect(progress).toEqual([1, 2, 3, 4]);
    expect(session.snapshot().log.some((entry) => /G92/.test(entry.text))).toBe(false);
    expect(session.snapshot().log.at(-1)?.text).toMatch(/pinces crocodiles/);
    const probes = transport.writes.flatMap((line,index)=>line.startsWith("G38.2")?[index]:[]);
    expect(probes).toHaveLength(4);
    for(const index of probes){
      expect(transport.writes[index-1]).toBe("G91");
      expect(transport.writes[index+1]).toBe("G0 Z2.000");
      expect(transport.writes[index+2]).toBe("G90");
    }
  });

  it("bloque la cartographie sans palpage Z0 de référence ou avec sonde active", async () => {
    const transport = new VirtualGrblTransport();
    const session = new GrblSession(transport, cloneAleProfile());
    await session.connect();
    const request = { ...direct, spindleStoppedConfirmed: true, directCopperExperimentalConfirmed: true };
    await expect(session.mapSurface([{ x: 0, y: 0 }], request, false)).rejects.toThrow(/référence Z0/);

    const activeTransport = new VirtualGrblTransport({ probeAlreadyActive: true });
    const active = new GrblSession(activeTransport, cloneAleProfile());
    await active.connect();
    await expect(active.mapSurface([{ x: 0, y: 0 }], request, true)).rejects.toThrow(/active avant/);


  });
});

it("tolère uniquement l’arrondi flottant aux limites mesurées, sans extrapoler", () => {
  const measured = map();
  expect(interpolateHeight(measured, -1e-14, 10 + 1e-14)).toBeCloseTo(0.2, 12);
  expect(() => interpolateHeight(measured, -0.0001, 5)).toThrow(/hors de la grille/);
  expect(() => interpolateHeight(measured, 5, 10.0001)).toThrow(/hors de la grille/);
});

it("rejoint la grille à Z de sécurité puis descend pour palper sans modifier le repère", async () => {
  const transport = new VirtualGrblTransport();
  const session = new GrblSession(transport, cloneAleProfile());
  await session.connect();
  const request = {...direct, travelHeight:5, spindleStoppedConfirmed:true, directCopperExperimentalConfirmed:true};
  await session.mapSurface([{x:6.2,y:4.9},{x:16.2,y:4.9}],request,true);
  const commands=transport.writes.filter((line)=>/^(G0|G38|G92)/.test(line));
  expect(commands.slice(0,4)).toEqual(["G0 Z5.000","G0 X6.200 Y4.900","G0 Z2.000","G38.2 Z-5.000 F50"]);
  expect(commands.filter((line)=>line.startsWith("G92"))).toEqual([]);
  expect(commands.filter((line)=>line==="G0 Z5.000")).toHaveLength(2);
  session.dispose();
});
