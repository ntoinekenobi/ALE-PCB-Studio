import { expect, it } from "vitest";
import { addReturnToWorkOrigin } from "../../src/gcode/return-origin";
import { analyzeGcodeProgram } from "../../src/gcode/analyzer";
import { createDryRunProgram } from "../../src/gcode/dry-run";

const original = "G21 G90 G17 G94\nG0 Z5\nG0 X12 Y8\nM3 S10000\nG1 Z-0.11 F30\nG0 Z2\nM5\nM30";
it("termine par un dégagement puis XY0, sans redéfinir les origines", () => {
  const text = addReturnToWorkOrigin(original, 5);
  const report = analyzeGcodeProgram(text);
  expect(report.errors).toEqual([]);
  expect(report.states.at(-1)).toMatchObject({ position: { x: 0, y: 0, z: 5 }, spindle: "off" });
  expect(report.segments.slice(-2)).toMatchObject([
    { from: { x: 12, y: 8, z: 2 }, to: { x: 12, y: 8, z: 5 }, rapid: true },
    { from: { x: 12, y: 8, z: 5 }, to: { x: 0, y: 0, z: 5 }, rapid: true },
  ]);
  expect(text).not.toMatch(/G92|G10|G28|G53/);
  expect(addReturnToWorkOrigin(text, 5)).toBe(text);
});
it("relève à la hauteur demandée avant le retour même sur un programme déjà préparé", () => {
  const text = addReturnToWorkOrigin(addReturnToWorkOrigin(original, 3), 8);
  const report = analyzeGcodeProgram(text);
  expect(report.errors).toEqual([]);
  const returns = report.segments.filter((s) => s.to.x === 0 && s.to.y === 0 && s.from.x !== 0);
  expect(returns).toHaveLength(1);
  expect(returns[0].from.z).toBe(8);
});
it("conserve le dégagement plus haut et décale aussi le retour des essais à vide", () => {
  const text = addReturnToWorkOrigin(original.replace('G0 Z2', 'G0 Z12'), 5);
  expect(analyzeGcodeProgram(text).states.at(-1)!.position.z).toBe(12);
  const dry = createDryRunProgram(addReturnToWorkOrigin(original, 5), 2);
  expect(dry.report.states.at(-1)!.position).toEqual({ x: 0, y: 0, z: 7 });
  expect(dry.report.states.every((s) => s.spindle === "off")).toBe(true);
});
it("prend en charge un bloc final combiné et laisse les programmes invalides bloqués", () => {
  const combined = original.replace('M30', 'G0 X13 M30 (M30 dans un commentaire)');
  const result = analyzeGcodeProgram(addReturnToWorkOrigin(combined, 5));
  expect(result.errors).toEqual([]);
  expect(result.segments.some((s) => s.to.x === 13)).toBe(true);
  const invalid = original.replace('G0 Z2', 'G81 X3');
  expect(addReturnToWorkOrigin(invalid, 5)).toBe(invalid);
});
