import type { MachineProfile } from "../machine/profile";
import type { ManufacturingSetup } from "../project/model";
import { analyzeGcodeProgram, type GcodeReport } from "../gcode/analyzer";
import { interpolateHeight, validateHeightMap, type HeightMap } from "./height-map";

export interface CompensationOptions {
  maxSegmentLength: number;
  toolDiameter: number;
  toolAngle: number;
  toolTipDiameter: number;
  machine?: MachineProfile;
  stock?: ManufacturingSetup;
}
export interface CompensationResult {
  original: string;
  compensated: string;
  originalAnalysis: GcodeReport;
  compensatedAnalysis: GcodeReport;
  generatedSegments: number;
  minCorrection: number;
  maxCorrection: number;
  effectiveVBitDiameter: number | null;
}

const finite = (value: number, min: number, max: number, label: string) => {
  if (!Number.isFinite(value) || value < min || value > max) throw new Error(`${label} hors domaine ${min}–${max}`);
  return value;
};

function segmentRatios(
  from: { x: number; y: number },
  to: { x: number; y: number },
  map: HeightMap,
  maxSegmentLength: number,
) {
  const dx = to.x - from.x, dy = to.y - from.y,
    total = Math.hypot(dx, dy), boundaries = [0, 1];
  if (Math.abs(dx) > 1e-12)
    for (const x of map.x.slice(1, -1)) {
      const ratio = (x - from.x) / dx;
      if (ratio > 1e-9 && ratio < 1 - 1e-9) boundaries.push(ratio);
    }
  if (Math.abs(dy) > 1e-12)
    for (const y of map.y.slice(1, -1)) {
      const ratio = (y - from.y) / dy;
      if (ratio > 1e-9 && ratio < 1 - 1e-9) boundaries.push(ratio);
    }
  const sorted = [...new Set(boundaries.map((value) => Number(value.toFixed(12))))].sort((a, b) => a - b),
    result: number[] = [];
  for (let index = 0; index < sorted.length - 1; index++) {
    const start = sorted[index], end = sorted[index + 1],
      count = Math.max(1, Math.ceil(total * (end - start) / maxSegmentLength));
    for (let step = 1; step <= count; step++) result.push(start + (end - start) * step / count);
  }
  return result;
}

export function compensateGcodeWithHeightMap(
  original: string,
  map: HeightMap,
  options: CompensationOptions,
): CompensationResult {
  validateHeightMap(map);
  if (map.invalidatedReason) throw new Error(`Carte invalidée : ${map.invalidatedReason}`);
  const maxSegmentLength = finite(options.maxSegmentLength, 0.05, 5, "Longueur de segmentation"),
    originalAnalysis = analyzeGcodeProgram(original, {
      policy: "external", machine: options.machine, stock: options.stock,
      toolDiameter: options.toolDiameter, safeZ: 0.5, arcTolerance: 0.02,
    });
  if (originalAnalysis.errors.length)
    throw new Error(`G-Code original refusé : ${originalAnalysis.errors.map((item) => `L${item.line} ${item.message}`).join("; ")}`);
  const valid = map.points.filter((point) => point.valid && point.z !== null);
  if (valid.length !== map.points.length) throw new Error("Compensation refusée : carte incomplète ou points invalides");
  // Real probe heights are already expressed relative to the work Z0.
  const referenceZ = map.source === "real-probe" ? 0 : map.referenceZ ?? valid[0]?.z;
  if (referenceZ == null || !Number.isFinite(referenceZ)) throw new Error("Référence Z de la carte absente");
  const corrections = valid.map((point) => point.z! - referenceZ),
    minCorrection = Math.min(...corrections), maxCorrection = Math.max(...corrections);
  if (maxCorrection - minCorrection > 2) throw new Error("Variation de surface supérieure au domaine P5 de 2 mm");

  const stateByLine = new Map(originalAnalysis.states.map((state) => [state.line, state])),
    output = [
      "(ALE PCB STUDIO P5 - G-CODE COMPENSE AUTO-LEVEL)",
      `(CARTE ${map.id} - REFERENCE Z ${referenceZ.toFixed(5)} MM)`,
      "(EXECUTION PHYSIQUE NON AUTORISEE AVANT VALIDATION P5)",
    ];
  let generatedSegments = 0;
  for (const [index, source] of original.split(/\r?\n/).entries()) {
    const state = stateByLine.get(index + 1);
    if (!state || state.segmentEnd <= state.segmentStart) { output.push(source); continue }
    output.push(`(SOURCE L${index + 1}: ${source.replace(/[()]/g, " ").slice(0, 80)})`);
    const lineSegments = originalAnalysis.segments.slice(state.segmentStart, state.segmentEnd);
    for (const segment of lineSegments) {
      if (Math.min(segment.from.z, segment.to.z) >= 0) {
        const motion = segment.rapid ? "G0" : "G1",
          feed = segment.rapid ? "" : ` F${segment.feed.toFixed(3)}`;
        const verticalApproach = segment.rapid &&
          segment.from.x === segment.to.x && segment.from.y === segment.to.y &&
          segment.to.z < segment.from.z;
        const insideGrid = segment.to.x >= map.x[0] && segment.to.x <= map.x.at(-1)! &&
          segment.to.y >= map.y[0] && segment.to.y <= map.y.at(-1)!;
        const approachLift = verticalApproach && insideGrid
          ? Math.max(0, interpolateHeight(map, segment.to.x, segment.to.y) - referenceZ)
          : 0;
        output.push(`${motion} X${segment.to.x.toFixed(4)} Y${segment.to.y.toFixed(4)} Z${(segment.to.z + approachLift).toFixed(4)}${feed}`);
        generatedSegments++;
        continue;
      }
      for (const ratio of segmentRatios(segment.from, segment.to, map, maxSegmentLength)) {
        const
          x = segment.from.x + (segment.to.x - segment.from.x) * ratio,
          y = segment.from.y + (segment.to.y - segment.from.y) * ratio,
          nominalZ = segment.from.z + (segment.to.z - segment.from.z) * ratio,
          correction = interpolateHeight(map, x, y) - referenceZ,
          correctedZ = nominalZ + correction;
        if (![x, y, correctedZ].every(Number.isFinite)) throw new Error("Compensation non finie");
        const motion = segment.rapid ? "G0" : "G1",
          feed = segment.rapid ? "" : ` F${segment.feed.toFixed(3)}`;
        output.push(`${motion} X${x.toFixed(4)} Y${y.toFixed(4)} Z${correctedZ.toFixed(4)}${feed}`);
        generatedSegments++;
      }
    }
  }
  const compensated = output.join("\n"),
    compensatedAnalysis = analyzeGcodeProgram(compensated, {
      policy: "external", machine: options.machine, stock: options.stock,
      toolDiameter: options.toolDiameter, safeZ: 0.5 + minCorrection, arcTolerance: 0.02,
    });
  if (compensatedAnalysis.errors.length)
    throw new Error(`G-Code compensé refusé par l’analyseur indépendant : ${compensatedAnalysis.errors.map((item) => `L${item.line} ${item.message}`).join("; ")}`);
  const depth = Math.max(0, -originalAnalysis.minZ), angle = options.toolAngle;
  const effectiveVBitDiameter = angle > 0
    ? options.toolTipDiameter + 2 * depth * Math.tan(angle * Math.PI / 360)
    : null;
  return { original, compensated, originalAnalysis, compensatedAnalysis, generatedSegments, minCorrection, maxCorrection, effectiveVBitDiameter };
}
