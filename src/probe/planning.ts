/** P3/P5 preparation only. Pure data and synthetic calculations; no GRBL command is emitted. */
import type { ForbiddenZone } from "../project/model";

export type ProbeMode = "plate" | "direct-copper";
export type ProbeUiStatus =
  | "untested"
  | "ready"
  | "contact"
  | "probing"
  | "success"
  | "error";

export interface ProbeSettings {
  mode: ProbeMode;
  plateThickness: number;
  searchFeed: number;
  maxTravel: number;
  retractHeight: number;
  doubleProbe: boolean;
  secondFeed: number;
}

export interface ProbeArea {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export interface PlannedProbePoint {
  x: number;
  y: number;
  blockedBy: string | null;
}

export interface ProbeGridPlan {
  area: ProbeArea;
  spacing: number;
  x: number[];
  y: number[];
  points: PlannedProbePoint[];
  measurableCount: number;
  blockedCount: number;
  estimatedSeconds: number;
}

export interface RepeatabilityStats {
  count: number;
  min: number;
  max: number;
  mean: number;
  standardDeviation: number;
  maxSpread: number;
}

const finite = (value: number, min: number, max: number, label: string) => {
  if (!Number.isFinite(value) || value < min || value > max)
    throw new Error(`${label} hors domaine ${min}–${max}`);
  return value;
};

export function validateProbeSettings(settings: ProbeSettings): ProbeSettings {
  const plateThickness = finite(settings.plateThickness, 0, 20, "Épaisseur de sonde");
  if (settings.mode === "direct-copper" && plateThickness !== 0)
    throw new Error("Le palpage direct du cuivre exige une épaisseur de sonde de 0 mm");
  return {
    ...settings,
    plateThickness,
    searchFeed: finite(settings.searchFeed, 1, 1000, "Vitesse de recherche"),
    maxTravel: finite(settings.maxTravel, 0.1, 100, "Distance maximale de recherche"),
    retractHeight: finite(settings.retractHeight, 0.1, 50, "Hauteur de dégagement"),
    secondFeed: finite(settings.secondFeed, 1, 1000, "Vitesse du second palpage"),
  };
}

export function surfaceMachineZAtContact(contactMachineZ: number, settings: ProbeSettings) {
  validateProbeSettings(settings);
  if (!Number.isFinite(contactMachineZ)) throw new Error("Position de contact non finie");
  return contactMachineZ - settings.plateThickness;
}

export function repeatabilityStats(values: number[]): RepeatabilityStats {
  if (values.length < 2 || values.length > 1000 || values.some((value) => !Number.isFinite(value)))
    throw new Error("Deux à 1000 mesures finies sont requises");
  const min = Math.min(...values),
    max = Math.max(...values),
    mean = values.reduce((sum, value) => sum + value, 0) / values.length,
    variance = values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length;
  return {
    count: values.length,
    min,
    max,
    mean,
    standardDeviation: Math.sqrt(variance),
    maxSpread: max - min,
  };
}

const axisPoints = (min: number, max: number, spacing: number) => {
  const result = [min];
  for (let value = min + spacing; value < max - 1e-9; value += spacing)
    result.push(Number(value.toFixed(9)));
  if (max > min) result.push(max);
  return result;
};

export function planProbeGrid(
  area: ProbeArea,
  spacing: number,
  forbiddenZones: ForbiddenZone[],
  settings: ProbeSettings,
): ProbeGridPlan {
  for (const [label, value] of Object.entries(area))
    if (!Number.isFinite(value)) throw new Error(`Zone de palpage : ${label} non fini`);
  if (area.maxX <= area.minX || area.maxY <= area.minY)
    throw new Error("Zone de palpage vide ou inversée");
  finite(spacing, 0.5, 100, "Espacement de palpage");
  validateProbeSettings(settings);
  const x = axisPoints(area.minX, area.maxX, spacing),
    y = axisPoints(area.minY, area.maxY, spacing);
  if (x.length * y.length > 10_000)
    throw new Error("Grille supérieure à 10 000 points");
  const points = y.flatMap((py) => x.map((px) => {
    const zone = forbiddenZones.find((item) =>
      px >= item.x && px <= item.x + item.width && py >= item.y && py <= item.y + item.height,
    );
    return { x: px, y: py, blockedBy: zone?.name ?? null };
  }));
  const measurableCount = points.filter((point) => point.blockedBy === null).length,
    blockedCount = points.length - measurableCount,
    expectedProbeTravel = Math.min(settings.maxTravel, settings.retractHeight + 0.5),
    rapidFeedEstimate = 600,
    probeSeconds = expectedProbeTravel / settings.searchFeed * 60 + settings.retractHeight / rapidFeedEstimate * 60,
    secondSeconds = settings.doubleProbe
      ? settings.retractHeight / rapidFeedEstimate * 60 + expectedProbeTravel / settings.secondFeed * 60
      : 0,
    xyDistance = points.slice(1).reduce((sum, point, index) => {
      const previous = points[index];
      return sum + Math.hypot(point.x - previous.x, point.y - previous.y);
    }, 0);
  return {
    area,
    spacing,
    x,
    y,
    points,
    measurableCount,
    blockedCount,
    estimatedSeconds: measurableCount * (probeSeconds + secondSeconds) + xyDistance / 600 * 60,
  };
}
