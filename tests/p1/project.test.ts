import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import baseline from "./alp0b-gcode-sha256.json";
import { fixtures, input } from "../corpus";
import { calculate, parseDrill } from "../../src/cam/tracemill-adapter";
import {
  calculateWorkshop,
  importLayers,
  planPasses,
} from "../../src/cam/workshop-adapter";
import {
  detectKind,
  detectKinds,
  parseGerberJob,
} from "../../src/project/detection";
import {
  CNCFRAISES_T01_ID,
  CNCFRAISES_T02_ID,
  CNCFRAISES_T03_ID,
  CNCFRAISES_T04_ID,
  applyToolProfile,
  cncFraisesTools,
  createOperation,
  isToolCompatibleWithOperation,
  mergeCncFraisesTools,
  newProject,
  operationFingerprint,
  projectPhysicalFingerprint,
  seedTools,
  type Layer,
} from "../../src/project/model";
import {
  decodeProject,
  encodeProject,
  validateParams,
  validateProject,
  validateTool,
} from "../../src/project/validation";
import { simulationPosition } from "../../src/project/simulation";
import {
  copperTransformLabel,
  synchronizeOperationSides,
  transformPoint,
} from "../../src/project/transforms";
import { DEFAULT_TOOL } from "../../src/cam/contracts";
const read = (name: string) =>
  readFileSync(
    new URL(`../../public/fixtures/p1/${name}`, import.meta.url),
    "utf8",
  );
function project() {
  const p = newProject();
  p.layers = [
    "demo-F_Cu.gbr",
    "demo-B_Cu.gbr",
    "demo-Edge_Cuts.gbr",
    "demo-PTH.drl",
  ].map((name, i) => {
    const f = { name, text: read(name) };
    return { ...f, id: String(i), kind: detectKind(f), visible: true };
  });
  const op = createOperation(p.layers[0], p.tools);
  p.operations = [op];
  p.selectedOperation = op.id;
  return p;
}

describe("Préservation du jalon ALP-0B", () => {
  for (const fixture of fixtures)
    it(`G-Code identique au tag : ${fixture.id}`, () => {
      const output = calculate({ ...input(fixture), tool: DEFAULT_TOOL }).gcode;
      expect(createHash("sha256").update(output).digest("hex")).toBe(
        baseline[fixture.id as keyof typeof baseline],
      );
    });
  it("versions de dépendances toutes épinglées", () => {
    const p = JSON.parse(readFileSync("package.json", "utf8"));
    for (const v of Object.values({ ...p.dependencies, ...p.devDependencies }))
      expect(v).toMatch(/^\d+\.\d+\.\d+(?:-\d+)?$/);
  });
});
describe("Import commun et repères P1", () => {
  it("quatre couches alignées sans déplacement, rotation ou miroir", () => {
    const p = project(),
      r = importLayers(p.layers);
    expect(r.issues).toEqual([]);
    expect(r.layers.map((l) => l.kind)).toEqual([
      "top",
      "bottom",
      "outline",
      "drill",
    ]);
    expect(r.geometry[0].bounds).toEqual({
      minX: 4,
      minY: 4,
      maxX: 16,
      maxY: 16,
    });
    expect(r.geometry[1].copper).toEqual(r.geometry[0].copper);
    expect(r.geometry[2].bounds).toEqual({
      minX: 2,
      minY: 2,
      maxX: 18,
      maxY: 18,
    });
    expect(r.geometry[3].drills.map((h) => [h.x, h.y])).toEqual([
      [5, 5],
      [15, 5],
      [5, 15],
      [15, 15],
    ]);
    expect(r.geometry[2].warnings).toEqual([]);
  });
  it("métadonnées X2, noms KiCad et fichiers ambigus", () => {
    expect(
      detectKind({
        name: "anonyme.gbr",
        text: "%TF.FileFunction,Copper,L1,Top*%",
      }),
    ).toBe("top");
    expect(
      detectKind({
        name: "anonyme.gbr",
        text: "%TF.FileFunction,Copper,L2,Bot*%",
      }),
    ).toBe("bottom");
    expect(
      detectKind({
        name: "anonyme.gbr",
        text: "%TF.FileFunction,Profile,NP*%",
      }),
    ).toBe("outline");
    expect(
      detectKind({ name: "anonyme.gbr", text: read("demo-F_Cu.gbr") }),
    ).toBe("unknown");
    expect(
      detectKind({
        name: "conflict-F_Cu.gbr",
        text: "%TF.FileFunction,Copper,L2,Bot*%",
      }),
    ).toBe("unknown");
  });
  it("accepte le format Excellon décimal recommandé par KiCad sans FILE_FORMAT", () => {
    const parsed = parseDrill({
      name: "Percages_CNC.drl",
      text: [
        "M48",
        ";TYPE=PLATED",
        "METRIC",
        "T1C0.800",
        "%",
        "G90",
        "T1",
        "X5.000Y5.000",
        "X15.250Y-5.500",
        "M30",
      ].join("\n"),
    });
    expect(parsed.drills?.holes.map(({ x, y }) => [x, y])).toEqual([
      [5, 5],
      [15.25, -5.5],
    ]);
  });
  it("refuse toujours des coordonnées Excellon entières sans format", () => {
    expect(() =>
      parseDrill({
        name: "ambigu.drl",
        text: "M48\nMETRIC\nT1C0.8\n%\nT1\nX5000Y5000\nM30",
      }),
    ).toThrow(/format de coordonnées/);
  });
  it("lit un Gerber Job KiCad et classe les noms personnalisés", () => {
    const copper = {
        name: "Cuivre_CNC.gbr",
        text: read("demo-F_Cu.gbr"),
      },
      outline = {
        name: "Contour_CNC.gbr",
        text: read("demo-Edge_Cuts.gbr"),
      },
      job = {
        name: "CAM_MIROIR-job.gbrjob",
        text: JSON.stringify({
          Header: { GenerationSoftware: { Vendor: "KiCad" } },
          FilesAttributes: [
            {
              Path: "Cuivre_CNC.gbr",
              FileFunction: "Copper,L1,Top",
              FilePolarity: "Positive",
            },
            {
              Path: "Contour_CNC.gbr",
              FileFunction: "Profile,NP",
              FilePolarity: "Positive",
            },
          ],
        }),
      };
    expect(parseGerberJob(job).map(({ path, kind }) => [path, kind])).toEqual([
      ["Cuivre_CNC.gbr", "top"],
      ["Contour_CNC.gbr", "outline"],
    ]);
    expect([...detectKinds([copper, outline, job]).values()]).toEqual([
      "top",
      "outline",
      "job",
    ]);
    const layers: Layer[] = [copper, outline, job].map((file, index) => ({
      ...file,
      id: String(index),
      kind: detectKinds([copper, outline, job]).get(file.name)!,
      visible: true,
    }));
    const imported = importLayers(layers);
    expect(imported.issues).toEqual([]);
    expect(imported.geometry[2].warnings[0]).toMatch(/2 fichier/);
    expect(imported.geometry[2].units).toBeNull();
  });
  it("signale un Gerber Job mal formé sans masquer les autres couches", () => {
    const p = project();
    const job: Layer = {
      id: "job",
      name: "invalide.gbrjob",
      text: "{}",
      kind: "job",
      visible: true,
    };
    const imported = importLayers([p.layers[0], job]);
    expect(imported.geometry).toHaveLength(1);
    expect(imported.issues[0]).toMatchObject({ file: "invalide.gbrjob" });
  });
  it("fichier non pris en charge signalé sans masquer les fichiers valides", () => {
    const p = project();
    const bad: Layer = {
      id: "bad",
      name: "pcb.kicad_pcb",
      text: "(kicad_pcb)",
      kind: "unknown",
      visible: true,
    };
    const r = importLayers([...p.layers, bad]);
    expect(r.geometry).toHaveLength(4);
    expect(r.issues).toHaveLength(1);
    expect(r.issues[0].file).toBe(bad.name);
  });
  it("contour ouvert signalé", () => {
    const p = project();
    const l = p.layers[2];
    l.text = l.text.replace("X2000000Y2000000D01*", "");
    expect(importLayers([l]).geometry[0].warnings.join(" ")).toMatch(
      /Contour ouvert/,
    );
  });
});
describe("Adaptation CAM P1", () => {
  it("parcours dans le repère source, cuivre intact et estimation indépendante des avances", () => {
    const p = project();
    p.operations[0].params.depth = DEFAULT_TOOL.depth;
    const r = calculateWorkshop(p, p.selectedOperation);
    expect(r.cam.board.bounds.minX).toBe(4);
    expect(r.cam.board.drills[0].x).toBe(5);
    expect(r.cam.exportAllowed).toBe(true);
    expect(r.cam.clearance.collisions).toBe(0);
    expect(r.removedArea).toBeCloseTo(0, 6);
    expect(r.swept.length).toBeGreaterThan(0);
    expect(r.length).toBeGreaterThan(0);
    expect(r.estimatedSeconds).toBeGreaterThan(0);
    const legacy = calculate({ ...input(fixtures[0]), tool: DEFAULT_TOOL });
    expect(r.cam.analysis.segments.length).toBe(
      legacy.analysis.segments.length + 1,
    );
    expect(r.cam.analysis.segments.at(-1)!.to).toMatchObject({ x: 0, y: 0, z: 5 });
    r.cam.analysis.segments.slice(0, -1).forEach((s, i) => {
      expect(s.to.x).toBeCloseTo(legacy.analysis.segments[i].to.x - 1, 4);
      expect(s.to.y).toBeCloseTo(legacy.analysis.segments[i].to.y - 1, 4);
    });
  });
  it("coordonnées négatives conservées", () => {
    const p = project();
    p.layers = [
      {
        id: "negative",
        name: "negative-F_Cu.gbr",
        kind: "top",
        visible: true,
        text: "%FSLAX46Y46*%\n%MOMM*%\n%ADD10R,2X2*%\nD10*\nX-10000000Y-20000000D03*\nM02*",
      },
    ];
    p.operations[0].layerId = "negative";
    const r = calculateWorkshop(p, p.selectedOperation);
    expect(r.cam.board.bounds).toEqual({
      minX: -11,
      minY: -21,
      maxX: -9,
      maxY: -19,
    });
    expect(r.cam.exportAllowed).toBe(true);
    expect(r.cam.analysis.segments.slice(0, -1).every((s) => s.to.x < 0 && s.to.y < 0)).toBe(
      true,
    );
  });
  it("avances, plongée, broche et Z sûr appliqués au G-Code", () => {
    const p = project();
    p.operations[0].params = {
      ...p.operations[0].params,
      feedXY: 150,
      feedZ: 40,
      spindle: 9000,
      safeZ: 3,
    };
    const r = calculateWorkshop(p, p.selectedOperation);
    expect(r.cam.gcode).toContain("S9000");
    expect(r.cam.gcode).toContain("F150");
    expect(r.cam.gcode).toContain("F40");
    expect(r.cam.analysis.maxZ).toBe(3);
    expect(
      r.cam.analysis.segments
        .filter((s) => !s.rapid)
        .every((s) => s.feed === 150 || s.feed === 40),
    ).toBe(true);
  });
  it("largeur demandée traduite en passes, sans clamp silencieux", () => {
    expect(planPasses(0.2, 1, 0.4)).toBe(3);
    expect(() => planPasses(0.2, 1, 2)).toThrow(/quatre passes/);
    const p = project();
    p.operations[0].params.width = 0.3;
    const r = calculateWorkshop(p, p.selectedOperation);
    expect(r.passes).toBe(3);
    expect(r.isolationWidth).toBeGreaterThanOrEqual(0.3);
    expect(r.cam.exportAllowed).toBe(true);
  });
  it("refuse outils incompatibles et couches ambiguës, conserve la face inférieure explicite", () => {
    const p = project();
    p.operations[0].toolId = "endmill1";
    expect(() => calculateWorkshop(p, p.selectedOperation)).toThrow(/pointe V/);
    p.operations[0].toolId = "v30";
    p.operations[0].layerId = "1";
    p.operations[0].side = "bottom";
    const bottom = calculateWorkshop(p, p.selectedOperation);
    expect(bottom.cam.board.bounds).toEqual({
      minX: 4,
      minY: 4,
      maxX: 16,
      maxY: 16,
    });
    p.operations[0].layerId = "0";
    p.operations[0].side = "top";
    p.layers[1].kind = "unknown";
    expect(() => calculateWorkshop(p, p.selectedOperation)).toThrow(/ambigu/);
  });
  it("paramètres hors domaine refusés", () => {
    const p = project();
    p.operations[0].params.feedZ = 101;
    expect(() => calculateWorkshop(p, p.selectedOperation)).toThrow(
      /hors domaine/,
    );
    expect(() =>
      validateParams({ ...p.operations[0].params, depth: NaN }),
    ).toThrow();
    expect(() =>
      validateParams({ ...p.operations[0].params, passes: 1.5 }),
    ).toThrow();
  });
  it("invalidations des données CAM sans invalidation de visibilité", () => {
    const p = project(),
      op = p.operations[0],
      first = operationFingerprint(p, op);
    p.display.grid = false;
    p.layers[0].visible = false;
    expect(operationFingerprint(p, op)).toBe(first);
    op.params.depth = 0.12;
    expect(operationFingerprint(p, op)).not.toBe(first);
    const second = operationFingerprint(p, op);
    p.layers[0].text += "\n";
    expect(operationFingerprint(p, op)).not.toBe(second);
    const third = operationFingerprint(p, op);
    p.tools.find((candidate) => candidate.id === op.toolId)!.angle = 45;
    expect(operationFingerprint(p, op)).not.toBe(third);
  });
  it("position simulée aux bornes et durée limitée au modèle logiciel", () => {
    const p = project(),
      r = calculateWorkshop(p, p.selectedOperation);
    const first = r.cam.analysis.segments[0],
      last = r.cam.analysis.segments.at(-1)!;
    expect(simulationPosition(r, 0)).toMatchObject(first.from);
    expect(simulationPosition(r, 1)).toMatchObject(last.to);
  });
});
describe("Projets et outils portables", () => {
  it("synchronise directement F.Cu, B.Cu et les opérations auxiliaires", () => {
    const p = project();
    const bottomOnly = p.layers.map((layer) =>
      layer.kind === "top" ? { ...layer, kind: "bottom" as const } : layer,
    ).filter((layer) => layer.kind !== "bottom" || layer.id === "0");
    const isolation = createOperation(bottomOnly[0], p.tools, "isolation");
    const drill = createOperation(
      bottomOnly.find((layer) => layer.kind === "drill")!,
      p.tools,
      "drill",
      0.8,
    );
    const synchronized = synchronizeOperationSides(bottomOnly, [
      isolation,
      drill,
    ]);
    expect(synchronized.map((operation) => operation.side)).toEqual([
      "bottom",
      "bottom",
    ]);
    expect(copperTransformLabel("mirror-x")).toMatch(/gauche\/droite/);
    expect(
      transformPoint(
        { x: 12, y: 6 },
        {
          mirrorX: false,
          mirrorY: true,
          axisX: 0,
          axisY: 10,
          offsetX: 0,
          offsetY: 0,
        },
      ),
    ).toEqual({ x: 12, y: 14 });
  });
  it("aller-retour intégral sans trajectoires persistées", () => {
    const p = project();
    p.display.leftWidth = 350;
    p.display.rapids = true;
    p.operations[0].params.depth = 0.12;
    const decoded = decodeProject(encodeProject(p));
    expect(decoded).toEqual(p);
    expect(encodeProject(p)).not.toContain("gcode");
  });
  it("ne présume aucune dimension de plaque et nettoie l’ancien brut non confirmé", () => {
    const fresh = newProject();
    expect(fresh.manufacturing).toMatchObject({
      stockConfigured: false,
      stockWidth: 0,
      stockHeight: 0,
      stockThickness: 0,
      probeMargin: 3,
    });
    const legacy = validateProject({
      ...fresh,
      manufacturing: {
        ...fresh.manufacturing,
        stockConfigured: false,
        stockWidth: 100,
        stockHeight: 80,
        stockThickness: 1.6,
      },
    });
    expect(legacy.manufacturing).toMatchObject({
      stockConfigured: false,
      stockWidth: 0,
      stockHeight: 0,
      stockThickness: 0,
    });
  });
  it("refuse versions futures, références rompues, doublons et données non finies", () => {
    const p = project();
    expect(() => decodeProject(JSON.stringify({ ...p, version: 2 }))).toThrow(
      /version/,
    );
    expect(() =>
      validateProject({ ...p, layers: [p.layers[0], p.layers[0]] }),
    ).toThrow(/dupliqués/);
    expect(() => validateProject({ ...p, tools: [] })).toThrow(/absent/);
    expect(() =>
      validateProject({ ...p, display: { ...p.display, speed: Infinity } }),
    ).toThrow(/hors domaine/);
  });
  it("bibliothèque indicative et validation des outils", () => {
    const tools = seedTools();
    expect(tools.filter((t) => t.example && t.kind === "vbit").map((t) => t.angle)).toEqual([
      15, 20, 30, 60, 90,
    ]);
    expect(tools.filter((t) => !t.example && t.kind !== "drill").map((t) => t.id)).toEqual([
      CNCFRAISES_T01_ID, CNCFRAISES_T02_ID, CNCFRAISES_T03_ID, CNCFRAISES_T04_ID,
    ]);
    tools.forEach((t) => expect(validateTool(t)).toEqual(t));
    expect(() => validateTool({ ...tools[0], tipDiameter: -1 })).toThrow();
  });
  it("complète une ancienne bibliothèque CncFraises sans écraser ses outils", () => {
    const [t01, t02] = cncFraisesTools();
    const custom = { ...t01, id: "custom-preserved", name: "Mon outil", angle: 42 };
    const merged = mergeCncFraisesTools([custom, t01, t02]);
    expect(merged[0]).toEqual(custom);
    expect(merged.map((tool) => tool.id)).toEqual([
      "custom-preserved", CNCFRAISES_T01_ID, CNCFRAISES_T02_ID,
      CNCFRAISES_T03_ID, CNCFRAISES_T04_ID,
    ]);
    expect(merged.slice(-2).map(({ reference, angle, tipDiameter, shankDiameter }) =>
      [reference, angle, tipDiameter, shankDiameter])).toEqual([
      ["PJ22EVOMAX", 22, 0.1, 3.175],
      ["PJ1D45EVOMAX", 45, 0.1, 3.175],
    ]);
    const p = project();
    const isolation = createOperation(p.layers[0], merged, "isolation");
    isolation.params.depth = 0.08;
    for (const tool of merged.slice(-2)) {
      expect(isToolCompatibleWithOperation(tool, "isolation")).toBe(true);
      expect(applyToolProfile(isolation, tool).params.depth).toBe(0.08);
    }
    expect(mergeCncFraisesTools(merged)).toEqual(merged);
  });
  it("sélectionne T01 et ses préréglages pour la première isolation", () => {
    const p = project(), operation = createOperation(p.layers[0], p.tools, "isolation");
    const t01 = cncFraisesTools().find((tool) => tool.id === CNCFRAISES_T01_ID)!;
    expect(operation.toolId).toBe(CNCFRAISES_T01_ID);
    expect(operation.params).toMatchObject({ depth: 0.11, passes: 1, feedXY: 100, feedZ: 30 });
    const effective = t01.tipDiameter + 2 * operation.params.depth * Math.tan(t01.angle * Math.PI / 360);
    expect(effective).toBeCloseTo(0.1589488, 7);
    expect(t01).toMatchObject({ autoLevelSpacing: 5, directCopperProbe: true, flutes: 1, shankDiameter: 3.175, fluteLength: 6, overallLength: 38 });
  });
  it("filtre les outils par opération et applique leurs paramètres enregistrés", () => {
    const p = project();
    const isolation = p.operations[0];
    const t01 = p.tools.find((tool) => tool.id === CNCFRAISES_T01_ID)!;
    const t02 = p.tools.find((tool) => tool.id === CNCFRAISES_T02_ID)!;
    const drill = p.tools.find((tool) => tool.kind === "drill")!;

    expect(isToolCompatibleWithOperation(t01, "isolation")).toBe(true);
    expect(isToolCompatibleWithOperation(t02, "isolation")).toBe(false);
    expect(isToolCompatibleWithOperation(drill, "isolation")).toBe(false);
    expect(isToolCompatibleWithOperation(drill, "drill")).toBe(true);
    expect(isToolCompatibleWithOperation(t02, "cutout")).toBe(true);
    expect(isToolCompatibleWithOperation(t01, "cutout")).toBe(false);

    const cutout = createOperation(p.layers[2], p.tools, "cutout");
    const withT02 = applyToolProfile(cutout, t02);
    expect(withT02.toolId).toBe(CNCFRAISES_T02_ID);
    expect(withT02.params).toMatchObject({
      feedXY: t02.feedXY,
      feedZ: t02.feedZ,
      spindle: t02.spindle,
      // T02 n’a pas de profondeur de découpe qualifiée : la valeur de
      // l’opération reste volontairement inchangée et modifiable.
      depth: cutout.params.depth,
    });
    const withT01 = applyToolProfile(isolation, t01);
    expect(withT01.params).toMatchObject({
      depth: 0.11,
      passes: 1,
      feedXY: 100,
      feedZ: 30,
    });
  });
  it("invalide aussi la référence physique quand la géométrie de l’outil change", () => {
    const p = project();
    const before = projectPhysicalFingerprint(p);
    const selected = p.tools.find((tool) => tool.id === p.operations[0].toolId)!;
    selected.tipDiameter += 0.01;
    expect(projectPhysicalFingerprint(p)).not.toBe(before);
    const afterTool = projectPhysicalFingerprint(p);
    p.manufacturing.bottomTransform = "mirror-y";
    expect(projectPhysicalFingerprint(p)).not.toBe(afterTool);
  });
  it("conserve T02 comme fraise FishTail et jamais comme foret PCB", () => {
    const t02 = cncFraisesTools().find((tool) => tool.id === CNCFRAISES_T02_ID)!;
    expect(t02).toMatchObject({ kind: "endmill", toolType: "Fraise FishTail", diameter: 1, flutes: 2, centerCutting: true });
    expect(t02.kind).not.toBe("drill");
  });
});
