/** Persistent P5 height-map model. Hardware acquisition remains in GrblSession. */
import type { ProbeMode } from "./planning";
export interface HeightMapPoint {
  x: number;
  y: number;
  z: number | null;
  valid: boolean;
}

export interface HeightMap {
  id: string;
  source: "synthetic" | "real-probe" | "future-real-probe";
  x: number[];
  y: number[];
  points: HeightMapPoint[];
  referenceFingerprint: string;
  toolId: string;
  createdAt: string;
  invalidatedReason: string | null;
  mode?: ProbeMode;
  plateThickness?: number;
  referenceZ?: number;
  spacing?: number;
}

export function validateHeightMap(map: HeightMap): HeightMap {
  if (map.x.length < 2 || map.y.length < 2)
    throw new Error("Carte de hauteur : grille 2 × 2 minimale");
  if (
    map.x.some((value, index) => index > 0 && value <= map.x[index - 1]) ||
    map.y.some((value, index) => index > 0 && value <= map.y[index - 1])
  )
    throw new Error("Carte de hauteur : axes non strictement croissants");
  if (map.points.length !== map.x.length * map.y.length)
    throw new Error("Carte de hauteur : nombre de points incohérent");
  if (
    map.points.some(
      (point) =>
        !Number.isFinite(point.x) ||
        !Number.isFinite(point.y) ||
        (point.valid && (point.z === null || !Number.isFinite(point.z))),
    )
  )
    throw new Error("Carte de hauteur : point invalide");
  if (map.referenceZ !== undefined && !Number.isFinite(map.referenceZ))
    throw new Error("Carte de hauteur : référence Z invalide");
  if (map.spacing !== undefined && (!Number.isFinite(map.spacing) || map.spacing < 0.5 || map.spacing > 100))
    throw new Error("Carte de hauteur : espacement invalide");
  return map;
}

export function heightMapStats(map: HeightMap) {
  validateHeightMap(map);
  const valid = map.points.filter((point) => point.valid && point.z !== null),
    invalid = map.points.length - valid.length;
  if (!valid.length) return { count: 0, invalid, min: null, max: null, spread: null };
  const values = valid.map((point) => point.z! - (map.referenceZ ?? valid[0].z!)),
    min = Math.min(...values), max = Math.max(...values);
  return { count: valid.length, invalid, min, max, spread: max - min };
}

export function invalidateHeightMap(
  map: HeightMap,
  reason: string,
): HeightMap {
  return { ...map, invalidatedReason: reason };
}

export function heightMapIsCurrent(
  map: HeightMap,
  referenceFingerprint: string,
  toolId: string,
) {
  return (
    !map.invalidatedReason &&
    map.referenceFingerprint === referenceFingerprint &&
    map.toolId === toolId
  );
}

export function interpolateHeight(map: HeightMap, x: number, y: number) {
  validateHeightMap(map);
  if (map.invalidatedReason)
    throw new Error(`Carte de hauteur invalidée : ${map.invalidatedReason}`);
  // Snap floating-point roundoff at a measured boundary only (no extrapolation).
  const snapBoundary = (value: number, axis: number[]) => {
    if (Math.abs(value - axis[0]) <= 1e-9) return axis[0];
    if (Math.abs(value - axis.at(-1)!) <= 1e-9) return axis.at(-1)!;
    return value;
  };
  x = snapBoundary(x, map.x); y = snapBoundary(y, map.y);
  const xi = map.x.findIndex(
      (value, index) =>
        index < map.x.length - 1 && x >= value && x <= map.x[index + 1],
    ),
    yi = map.y.findIndex(
      (value, index) =>
        index < map.y.length - 1 && y >= value && y <= map.y[index + 1],
    );
  if (xi < 0 || yi < 0)
    throw new Error(`Interpolation refusée hors de la grille mesurée : X${x.toFixed(4)} Y${y.toFixed(4)} hors X${map.x[0].toFixed(4)}–${map.x.at(-1)!.toFixed(4)} Y${map.y[0].toFixed(4)}–${map.y.at(-1)!.toFixed(4)}`);
  const width = map.x.length,
    at = (ix: number, iy: number) => map.points[iy * width + ix],
    p00 = at(xi, yi),
    p10 = at(xi + 1, yi),
    p01 = at(xi, yi + 1),
    p11 = at(xi + 1, yi + 1);
  if ([p00, p10, p01, p11].some((point) => !point.valid || point.z === null))
    throw new Error("Interpolation refusée : cellule incomplète");
  const tx = (x - map.x[xi]) / (map.x[xi + 1] - map.x[xi]),
    ty = (y - map.y[yi]) / (map.y[yi + 1] - map.y[yi]),
    top = p00.z! * (1 - tx) + p10.z! * tx,
    bottom = p01.z! * (1 - tx) + p11.z! * tx;
  return top * (1 - ty) + bottom * ty;
}
