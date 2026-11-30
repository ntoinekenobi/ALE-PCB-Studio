import { analyzeGcodeProgram } from "./analyzer";

/** Include the return in the analysed/streamed program, before its end marker.
 * Completion cannot be reported before the lift and XY move have executed.
 */
export function addReturnToWorkOrigin(original: string, clearance: number): string {
  if (!Number.isFinite(clearance) || clearance < 0.5 || clearance > 50)
    throw new Error("Hauteur de retour invalide");
  const report = analyzeGcodeProgram(original);
  // Keep invalid input unchanged so its original diagnostic remains visible.
  if (report.errors.length || !report.states.length) return original;
  const last = report.states.at(-1)!;
  const height = Math.max(clearance, last.position.z);
  if (last.position.x === 0 && last.position.y === 0 &&
      last.position.z >= clearance && last.spindle === "off") return original;
  const marker = "(ALE RETOUR AUTOMATIQUE XY0)";
  const previousFooter = original.indexOf(marker);
  const lines = (previousFooter >= 0 ? original.slice(0, previousFooter) : original).split(/\r?\n/);
  if (report.ended && previousFooter < 0) {
    // M2/M30 can share a block with a final move. Keep that move before our footer.
    const index = last.line - 1;
    lines[index] = lines[index].replace(/\([^()]*\)|;.*|M(?:0?2|30)(?![\d.])/gi,
      (token) => /^M/i.test(token) ? "" : token);
  }
  return [...lines, "(ALE RETOUR AUTOMATIQUE XY0)", "M5", "G90 G21",
    `G0 Z${height.toFixed(4)}`, "G0 X0 Y0", "M30", ""].join("\n");
}
