import { describe, expect, it } from "vitest";
import { calculateWorkshop, parseLayer } from "../../src/cam/workshop-adapter";
import { createOperation, mergeWorkshopTools, newProject, CNCFRAISES_T01_ID, type Layer } from "../../src/project/model";
import { projectMirrorAxes } from "../../src/project/transforms";

// Asymmetric hole envelope: X 8.25..93, while copper spans 0..100.
// The old per-source mirror added 1.25 mm to every drill X coordinate.
const copper: Layer = { id: "copper", name: "board-B_Cu.gbl", kind: "bottom", visible: true,
  text: "%FSLAX46Y46*%\n%MOMM*%\n%ADD10C,2.0*%\nD10*\nX1000000Y1000000D03*\nX99000000Y69000000D03*\nX20000000Y10000000D03*\nM02*" };
const drill: Layer = { id: "drill", name: "board.drl", kind: "drill", visible: true,
  text: "M48\nMETRIC\nT1C0.8\nT2C1.0\n%\nT1\nX8.65Y5.45\nX20.0Y10.0\nT2\nX92.5Y59.5\nM30" };
const outline: Layer = { id: "outline", name: "board-Edge_Cuts.gbr", kind: "outline", visible: true,
  text: "%FSLAX46Y46*%\n%MOMM*%\n%ADD10C,0.05*%\nD10*\nX0Y0D02*\nX100000000Y0D01*\nX100000000Y70000000D01*\nX0Y70000000D01*\nX0Y0D01*\nM02*" };

function project() {
  const p = newProject(); p.layers = [copper, drill];
  p.manufacturing.bottomTransform = "mirror-x";
  p.operations = [createOperation(copper, p.tools), ...[0.8, 1].map((d) => createOperation(drill, p.tools, "drill", d))];
  p.operations.forEach((o) => { o.side = "bottom" });
  return p;
}

describe("Repère de fabrication commun", () => {
  it.each(["mirror-x", "mirror-y"] as const)("aligne les perçages des deux outils et les pistes sans Edge.Cuts : %s", (mirror) => {
    const p = project(); p.manufacturing.bottomTransform = mirror;
    const raw = parseLayer(drill);
    expect(raw.bounds.minX + raw.bounds.maxX).toBe(101.25);
    const isolation = calculateWorkshop(p, p.operations[0].id);
    for (const operation of p.operations.slice(1)) {
      const result = calculateWorkshop(p, operation.id);
      for (const hole of result.cam.board.drills) {
        const source = raw.drills.find((h) => h.diameter === hole.diameter &&
          (mirror === "mirror-x" ? h.y === hole.y : h.x === hole.x))!;
        expect(hole.x).toBeCloseTo(mirror === "mirror-x" ? 100 - source.x : source.x, 7);
        expect(hole.y).toBeCloseTo(mirror === "mirror-y" ? 70 - source.y : source.y, 7);
        expect(isolation.cam.board.drills).toContainEqual(hole);
        expect(result.cam.analysis.segments.some((s) => !s.rapid && s.to.z < 0 &&
          Math.abs(s.to.x - hole.x) < 0.0001 && Math.abs(s.to.y - hole.y) < 0.0001)).toBe(true);
      }
    }
  });
  it("garde le même axe lorsque la sélection, la visibilité ou l'ordre change et avec le contour physique", () => {
    const p = project(); const geometry = p.layers.map(parseLayer);
    expect(projectMirrorAxes(p.layers, geometry, p.manufacturing)).toEqual({ x: 50, y: 35 });
    p.layers = [{ ...drill, visible: false }, { ...copper, visible: false }];
    expect(projectMirrorAxes(p.layers, geometry, p.manufacturing)).toEqual({ x: 50, y: 35 });
    p.layers.push(outline); geometry.push(parseLayer(outline));
    expect(projectMirrorAxes(p.layers, geometry, p.manufacturing)).toEqual({ x: 50, y: 35 });
    p.manufacturing.mirrorAxisX = 60; p.manufacturing.mirrorAxisY = 40;
    expect(projectMirrorAxes(p.layers, geometry, p.manufacturing)).toEqual({ x: 60, y: 40 });
  });
  it("partage aussi un seul repère entre plusieurs fichiers Excellon sans cuivre", () => {
    const p = project(); p.layers = [drill, { ...drill, id: "drill2", text: drill.text.replace("X92.5Y59.5", "X98.5Y59.5") }];
    const isolation = p.operations.shift()!;
    p.operations.push({ ...p.operations[0], id: isolation.id, layerId: "drill2" });
    const first = calculateWorkshop(p, p.operations[0].id);
    const second = calculateWorkshop(p, isolation.id);
    expect(first.cam.board.drills).toEqual(second.cam.board.drills);
  });
  it("renseigner la plaque et changer la marge ne déplace aucun trou ni aucune piste", () => {
    const p = project(); p.layers.push(outline);
    p.operations.filter((op) => op.kind === "drill").forEach((op) => { op.params.depth = 3 });
    const before = p.operations.map((op) => calculateWorkshop(p, op.id));
    p.manufacturing = { ...p.manufacturing, stockConfigured: true, stockWidth: 100,
      stockHeight: 70, stockThickness: 2, probeMargin: 3 };
    for (const margin of [3, 5, 0]) {
      p.manufacturing.probeMargin = margin;
      p.operations.forEach((op, index) => {
        const after = calculateWorkshop(p, op.id);
        expect(after.cam.gcode).toEqual(before[index].cam.gcode);
        expect(after.cam.board).toEqual(before[index].cam.board);
      });
    }
  });
  it("migre l'ancien préréglage à 0,11 sans remplacer une profondeur personnalisée", () => {
    const p = project(); const t = p.tools.find((t) => t.id === CNCFRAISES_T01_ID)!;
    expect(createOperation(copper, p.tools).params.depth).toBe(0.11);
    expect(mergeWorkshopTools([{ ...t, presetDepth: 0.06 }])[0].presetDepth).toBe(0.11);
    expect(mergeWorkshopTools([{ ...t, presetDepth: 0.14 }])[0].presetDepth).toBe(0.14);
    expect(createOperation(copper, p.tools.filter((t) => t.id !== CNCFRAISES_T01_ID)).params.depth).toBe(0.11);
  });
});
