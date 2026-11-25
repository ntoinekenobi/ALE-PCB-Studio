import { analyzeGcodeProgram, type GcodeAnalyzeOptions, type GcodeReport } from "./analyzer";

export interface DryRunProgram {
  original: string;
  gcode: string;
  offset: number;
  report: GcodeReport;
}

export function addSpindleStabilization(original: string, seconds: number) {
  if (!Number.isFinite(seconds) || seconds < 0 || seconds > 30)
    throw new Error("La stabilisation de broche doit être comprise entre 0 et 30 s");
  if (seconds === 0) return original;
  return original.split(/\r?\n/).flatMap((line) =>
    /\bM0?[34]\b/i.test(stripComments(line))
      ? [line, `(ALE P6 STABILISATION BROCHE ${seconds.toFixed(1)} S)`, `G4 P${seconds.toFixed(3)}`]
      : [line]
  ).join("\n");
}

const stripComments = (line: string) => line.replace(/\([^()]*\)/g, "").split(";")[0].trim();

/**
 * Builds a non-cutting copy without changing XY. Only absolute metric programs
 * are accepted: silently offsetting relative Z would be unsafe.
 */
export function createDryRunProgram(
  original: string,
  offset: number,
  options: GcodeAnalyzeOptions = {},
): DryRunProgram {
  if (!Number.isFinite(offset) || offset < 0.5 || offset > 20)
    throw new Error("Le dégagement du parcours à vide doit être compris entre 0,5 et 20 mm");
  let absolute = true;
  const lines = original.split(/\r?\n/).map((source) => {
    const code = stripComments(source).toUpperCase();
    if (/\bG91(?:\.0+)?\b/.test(code)) absolute = false;
    if (/\bG90(?:\.0+)?\b/.test(code)) absolute = true;
    if (!absolute && /(?:^|\s)Z[+-]?(?:\d+(?:\.\d*)?|\.\d+)/i.test(code))
      throw new Error("Parcours à vide refusé : déplacement Z relatif détecté");
    let line = source.replace(/\bM0?3\b|\bM0?4\b/gi, "M5");
    if (absolute) line = line.replace(/(^|\s)Z([+-]?(?:\d+(?:\.\d*)?|\.\d+))/gi,
      (_match, prefix: string, raw: string) => `${prefix}Z${(Number(raw) + offset).toFixed(4)}`);
    return line;
  });
  lines.unshift(`(ALE P6 PARCOURS A VIDE - Z +${offset.toFixed(3)} MM - BROCHE INTERDITE)`, "M5");
  const gcode = lines.join("\n"), report = analyzeGcodeProgram(gcode, options);
  const spindleOn = report.states.some((state) => state.spindle !== "off");
  if (spindleOn) throw new Error("Parcours à vide refusé : une commande de broche active subsiste");
  if (report.minZ < 0.5 - 1e-7) throw new Error("Parcours à vide refusé : le Z corrigé descend sous 0,5 mm");
  const blocking = report.errors.filter((item) => item.code !== "SPINDLE_OFF");
  if (blocking.length) throw new Error(`Parcours à vide refusé : ${blocking[0].message}`);
  return { original, gcode, offset, report };
}
