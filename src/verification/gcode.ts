/** Strict independent verifier for ALE-generated programs. */
import type { Analysis } from "../cam/contracts";
import {
  analyzeGcodeProgram,
  type GcodeAnalyzeOptions,
  type GcodeReport,
} from "../gcode/analyzer";

export function analyzeGeneratedGcode(
  text: string,
  options: Omit<GcodeAnalyzeOptions, "policy"> = {},
): GcodeReport {
  const report = analyzeGcodeProgram(text, { ...options, policy: "generated" });
  const first = report.errors[0];
  if (first)
    throw new Error(
      first.line > 0
        ? `G-Code ligne ${first.line} : ${first.message}`
        : `G-Code incomplet : ${first.message}`,
    );
  return report;
}

/** Historical name retained for the CAM boundary and regression suite. */
export function analyzeGcode(text: string): Analysis {
  return analyzeGeneratedGcode(text);
}

export { analyzeGcodeProgram } from "../gcode/analyzer";
export type {
  GcodeAnalyzeOptions,
  GcodeDiagnostic,
  GcodeLineState,
  GcodeReport,
} from "../gcode/analyzer";
