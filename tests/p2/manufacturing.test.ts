import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  calculateManufacturingPackage,
  calculateWorkshop,
  importLayers,
  parseLayer,
} from "../../src/cam/workshop-adapter";
import { detectKinds } from "../../src/project/detection";
import {
  CNCFRAISES_T02_ID,
  createOperation,
  newProject,
  type Layer,
  type OperationKind,
  type Project,
} from "../../src/project/model";
import { prepareManufacturingChain } from "../../src/project/manufacturing-chain";
import {
  synchronizeOperationSides,
  usefulWorkArea,
  workOrigin,
} from "../../src/project/transforms";
import { makeZip } from "../../src/project/zip";

const read = (name: string) =>
  readFileSync(
    new URL(`../../public/fixtures/p2/${name}`, import.meta.url),
    "utf8",
  );

function coupon(): Project {
  const project = newProject();
  const names = [
      "coupon-F_Cu.gbr",
      "coupon-B_Cu.gbr",
      "coupon-Edge_Cuts.gbr",
      "coupon-PTH.drl",
      "coupon-NPTH.drl",
      "coupon-job.gbrjob",
    ],
    sources = names.map((name) => ({ name, text: read(name) })),
    kinds = detectKinds(sources);
  project.name = "Coupon asymétrique P2";
  project.layers = sources.map((source, index) => ({
    ...source,
    id: String(index),
    kind: kinds.get(source.name)!,
    visible: true,
  }));
  project.manufacturing = {
    ...project.manufacturing,
    stockConfigured: true,
    stockWidth: 90,
    stockHeight: 70,
    stockThickness: 1.6,
    copperThickness: 0.035,
  };
  expect(importLayers(project.layers).issues).toEqual([]);
  return project;
}

function add(
  project: Project,
  kind: OperationKind,
  layerKind: Layer["kind"],
  targetDiameter?: number,
) {
  const layer = project.layers.find((candidate) => candidate.kind === layerKind)!;
  const operation = createOperation(
    layer,
    project.tools,
    kind,
    targetDiameter,
  );
  project.operations.push(operation);
  project.selectedOperation = operation.id;
  return operation;
}

describe("P2 coupon KiCad et transformations", () => {
  it("réserve la marge sans décaler le repère CNC ni les coordonnées source", () => {
    const project = coupon();
    project.manufacturing.stockWidth = 100;
    project.manufacturing.stockHeight = 70;
    project.manufacturing.probeMargin = 3;
    const layer = project.layers.find((candidate) => candidate.kind === "top")!;
    const source = parseLayer(layer);
    const operation = add(project, "isolation", "top");
    const result = calculateWorkshop(project, operation.id);

    expect(workOrigin(project.manufacturing)).toEqual({ x: 0, y: 0 });
    expect(usefulWorkArea(project.manufacturing)).toEqual({
      minX: 3,
      minY: 3,
      maxX: 97,
      maxY: 67,
    });
    expect(result.cam.board.bounds.minX).toBeCloseTo(source.bounds.minX, 6);
    expect(result.cam.board.bounds.minY).toBeCloseTo(source.bounds.minY, 6);
    expect(parseLayer(layer).bounds).toEqual(source.bounds);
  });

  it("importe les faces, trois diamètres PTH, les NPTH et deux contours fermés", () => {
    const project = coupon(),
      top = parseLayer(project.layers.find((layer) => layer.kind === "top")!),
      drill = parseLayer(
        project.layers.find((layer) => layer.name === "coupon-PTH.drl")!,
      ),
      npth = parseLayer(
        project.layers.find((layer) => layer.name === "coupon-NPTH.drl")!,
      ),
      outline = parseLayer(
        project.layers.find((layer) => layer.kind === "outline")!,
      );
    expect(top.copper.length).toBeGreaterThan(0);
    expect([...new Set(drill.drills.map((hole) => hole.diameter))]).toEqual([
      0.8, 1, 1.2,
    ]);
    expect(npth.drills.map((hole) => hole.diameter)).toEqual([3.2, 3.2]);
    expect(outline.strokes).toHaveLength(8);
    expect(outline.bounds).toEqual({
      minX: 10,
      minY: 10,
      maxX: 70,
      maxY: 50,
    });
  });

  it("miroire B.Cu explicitement autour du centre du contour, sans modifier la source", () => {
    const project = coupon(),
      bottom = project.layers.find((layer) => layer.kind === "bottom")!,
      before = bottom.text,
      raw = parseLayer(bottom),
      operation = add(project, "isolation", "bottom");
    project.manufacturing.bottomTransform = "mirror-x";
    operation.side = "bottom";
    const result = calculateWorkshop(project, operation.id);
    const origin = workOrigin(project.manufacturing);
    expect(result.cam.board.bounds.minX).toBeCloseTo(
      80 - raw.bounds.maxX - origin.x,
      4,
    );
    expect(result.cam.board.bounds.maxX).toBeCloseTo(
      80 - raw.bounds.minX - origin.x,
      4,
    );
    expect(result.cam.board.bounds.minY).toBeCloseTo(
      raw.bounds.minY - origin.y,
      4,
    );
    expect(bottom.text).toBe(before);
    expect(result.geometryReport.join(" ")).toMatch(/gauche\/droite/);
    // The stock is larger than the design; its virtual openings are not clamps.
    expect(result.cam.exportAllowed).toBe(true);
  });

  it("applique une seule symétrie verticale au cuivre asymétrique et au G-Code", () => {
    const project = coupon(),
      bottom = project.layers.find((layer) => layer.kind === "bottom")!,
      raw = parseLayer(bottom),
      operation = add(project, "isolation", "bottom");
    project.manufacturing.bottomTransform = "mirror-y";
    const result = calculateWorkshop(project, operation.id);
    const origin = workOrigin(project.manufacturing);
    const axisY = 30;
    const rawPoint = raw.copper[0].outer[0];
    const expectedY = 2 * axisY - rawPoint.y - origin.y;
    const transformedYs = result.cam.board.copper.flatMap((polygon) =>
      polygon.outer.map((point) => point.y),
    );
    expect(
      transformedYs.some((y) => Math.abs(y - expectedY) < 0.0001),
    ).toBe(true);
    expect(result.cam.board.bounds.minX).toBeCloseTo(
      raw.bounds.minX - origin.x,
      4,
    );
    expect(result.cam.board.bounds.maxX).toBeCloseTo(
      raw.bounds.maxX - origin.x,
      4,
    );
    expect(result.geometryReport.join(" ")).toMatch(/haut\/bas/);
    expect(result.cam.analysis.segments.length).toBeGreaterThan(0);
  });

  it("aligne cuivre B.Cu, perçages et contour avec la même transformation", () => {
    const project = coupon();
    project.layers = project.layers.filter((layer) => layer.kind !== "top");
    const bottom = project.layers.find((layer) => layer.kind === "bottom")!;
    const drillLayer = project.layers.find(
      (layer) => layer.name === "coupon-PTH.drl",
    )!;
    const outline = project.layers.find((layer) => layer.kind === "outline")!;
    const rawDrills = parseLayer(drillLayer).drills;
    const isolation = createOperation(bottom, project.tools, "isolation");
    const drilling = createOperation(drillLayer, project.tools, "drill", 0.8);
    const cutout = createOperation(outline, project.tools, "cutout");
    project.operations = synchronizeOperationSides(project.layers, [
      isolation,
      drilling,
      cutout,
    ]);
    project.manufacturing.bottomTransform = "mirror-x";

    expect(project.operations.map((operation) => operation.side)).toEqual([
      "bottom",
      "bottom",
      "bottom",
    ]);
    const isolated = calculateWorkshop(project, isolation.id);
    const drilled = calculateWorkshop(project, drilling.id);
    const cut = calculateWorkshop(project, cutout.id);
    const expectedDrillX =
      80 - rawDrills[0].x - workOrigin(project.manufacturing).x;
    expect(
      drilled.cam.board.drills.some(
        (hole) => Math.abs(hole.x - expectedDrillX) < 0.0001,
      ),
    ).toBe(true);
    expect(isolated.cam.board.drills.some(
      (hole) => Math.abs(hole.x - expectedDrillX) < 0.0001,
    )).toBe(true);
    expect(cut.cam.analysis.segments.length).toBeGreaterThan(0);
    expect(drilled.geometryReport.join(" ")).toMatch(/gauche\/droite/);
  });
});

describe("P2 perçage, découpe et lot d’usinage", () => {
  it("prépare uniquement la gravure et les perçages, même avec Edge.Cuts", () => {
    const project = coupon(),
      imported = importLayers(project.layers);
    const legacyCut = add(project, "cutout", "outline");
    project.operations = prepareManufacturingChain(project, imported.geometry);
    const labels = project.operations.map((operation) => operation.name);
    expect(labels[0]).toMatch(/Isolation/);
    expect(labels.filter((label) => /Perçage PTH/.test(label))).toHaveLength(3);
    expect(labels.filter((label) => /Perçage NPTH/.test(label))).toHaveLength(1);
    expect(project.operations).toHaveLength(5);
    expect(project.operations.some((operation) => operation.kind === "cutout")).toBe(false);
    expect(project.operations.some((operation) => operation.id === legacyCut.id)).toBe(false);
    expect(project.layers.some((layer) => layer.kind === "outline")).toBe(true);
    expect(new Set(project.operations.map((operation) => operation.side))).toEqual(new Set(["top"]));
  });

  it("perce un diamètre par outil avec G0/G1 explicites et sans cycle fixe", () => {
    const project = coupon(),
      operation = add(project, "drill", "drill", 0.8);
    operation.params.depth = 1.7;
    operation.params.feedZ = 25;
    const result = calculateWorkshop(project, operation.id);
    expect(result.operationKind).toBe("drill");
    expect(result.cam.board.drills).toHaveLength(3);
    expect(result.cam.analysis.minZ).toBe(-1.7);
    expect(result.cam.gcode).not.toMatch(/\bG8[13]\b/);
    expect(result.cam.gcode).toContain("F25");
    expect(result.cam.exportAllowed).toBe(true);
  });

  it("autorise explicitement T02 à diamètre exact et génère un perçage par étapes", () => {
    const project = coupon(),
      operation = add(project, "drill", "drill", 1);
    operation.toolId = CNCFRAISES_T02_ID;
    operation.params.depth = 1.7;
    operation.params.martyrPenetration = 0.1;
    operation.params.peckDepth = 0.5;
    const result = calculateWorkshop(project, operation.id);
    expect(result.cam.gcode).not.toMatch(/\bG8[13]\b/);
    expect(result.cam.gcode.match(/G1 Z-/g)?.length).toBeGreaterThan(3);
    expect(result.geometryReport.join(" ")).toMatch(/expérimentale/i);
    operation.params.targetDiameter = 0.8;
    expect(() => calculateWorkshop(project, operation.id)).toThrow(/diamètre/i);
  });

  it("perce aussi les trous non métallisés avec leur foret dédié", () => {
    const project = coupon(),
      operation = add(project, "drill", "drill", 3.2),
      npth = project.layers.find((layer) => layer.name === "coupon-NPTH.drl")!;
    operation.layerId = npth.id;
    operation.name = `Perçage Ø3.200 mm · ${npth.name}`;
    operation.toolId = "drill32";
    operation.params.depth = 1.7;
    const result = calculateWorkshop(project, operation.id);
    expect(result.cam.board.drills).toHaveLength(2);
    expect(result.cam.board.drills.every((hole) => !hole.plated)).toBe(true);
    expect(result.cam.exportAllowed).toBe(true);
  });

  it("compense les contours intérieur et extérieur, descend par passes et laisse des attaches", () => {
    const project = coupon(),
      operation = add(project, "cutout", "outline");
    operation.params.depth = 1.7;
    operation.params.stepDown = 0.5;
    operation.params.tabCount = 4;
    operation.params.tabWidth = 3;
    operation.params.tabHeight = 0.4;
    const result = calculateWorkshop(project, operation.id),
      cut = result.cam.analysis.segments.filter(
        (segment) => !segment.rapid && Math.min(segment.from.z, segment.to.z) < 0,
      ),
      xs = cut.flatMap((segment) => [segment.from.x, segment.to.x]);
    expect(result.passes).toBe(4);
    expect(Math.min(...xs)).toBeCloseTo(9.5, 2);
    expect(Math.max(...xs)).toBeCloseTo(70.5, 2);
    expect(result.cam.analysis.minZ).toBe(-1.7);
    expect(
      cut.some(
        (segment) =>
          Math.min(segment.from.z, segment.to.z) < -1 &&
          Math.max(segment.from.z, segment.to.z) > -1.3,
      ),
    ).toBe(true);
    expect(result.geometryReport.join(" ")).toMatch(/2 contour/);
    expect(result.cam.exportAllowed).toBe(true);
  });

  it("bloque une trajectoire traversant une fixation déclarée", () => {
    const project = coupon(),
      operation = add(project, "drill", "drill", 0.8);
    project.manufacturing.forbiddenZones.push({
      id: "clamp",
      name: "Bride gauche",
      x: 17,
      y: 17,
      width: 2,
      height: 2,
    });
    const result = calculateWorkshop(project, operation.id);
    expect(result.cam.exportAllowed).toBe(false);
    expect(result.cam.warnings.join(" ")).toMatch(/Bride gauche/);
  });

  it("bloque le dégagement qui atteint la marge de la plaque physique", () => {
    const project = coupon(),
      operation = add(project, "clear", "top");
    operation.params.depth = 0.08;
    project.manufacturing.probeMargin = 15;
    operation.params.clearMargin = 0.3;
    operation.params.stepOver = 0.5;
    const result = calculateWorkshop(project, operation.id);
    expect(result.operationKind).toBe("clear");
    expect(result.swept.length).toBeGreaterThan(0);
    expect(result.geometryReport.join(" ")).toMatch(/boucle/);
    expect(result.cam.exportAllowed).toBe(false);
    expect(result.cam.warnings.join(" ")).toMatch(/zone utile.*marge/);
  });

  it("produit un fichier indépendant par opération avec ordre, outils et consignes Z", () => {
    const project = coupon(),
      isolation = add(project, "isolation", "top"),
      drill = add(project, "drill", "drill", 0.8),
      cutout = add(project, "cutout", "outline");
    isolation.params.width = 0.2;
    drill.params.depth = 1.7;
    cutout.params.depth = 1.7;
    const bundle = calculateManufacturingPackage(project);
    expect(bundle.programs.map((program) => program.kind)).toEqual([
      "isolation",
      "drill",
      "cutout",
    ]);
    expect(new Set(bundle.programs.map((program) => program.fileName)).size).toBe(
      3,
    );
    expect(bundle.programs.every((program) => program.exportAllowed)).toBe(true);
    expect(bundle.programs[1].gcode).not.toMatch(/\bG8[13]\b/);
    expect(bundle.toolList).toContain("diametre_mm");
    expect(bundle.report).toMatch(/référencement Z0/i);
    expect(bundle.report).toMatch(/Ordre des opérations/);
  });

  it("crée une archive ZIP stockée avec noms UTF-8 et manifeste matériel", async () => {
    const zip = makeZip([
      { name: "gcode/01-perçage.nc", data: "G21\nM30\n" },
      { name: "AVERTISSEMENT.txt", data: "NON VALIDE POUR LE MATERIEL" },
    ]);
    const bytes = new Uint8Array(await zip.arrayBuffer()),
      text = new TextDecoder().decode(bytes);
    expect([...bytes.slice(0, 4)]).toEqual([0x50, 0x4b, 0x03, 0x04]);
    expect(text).toContain("01-perçage.nc");
    expect(text).toContain("AVERTISSEMENT.txt");
    expect([...bytes.slice(-22, -18)]).toEqual([0x50, 0x4b, 0x05, 0x06]);
  });
});
