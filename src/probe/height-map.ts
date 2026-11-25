/** P3 data model only. No probing command or hardware transport exists here. */
export interface HeightMapPoint {
  x: number;
  y: number;
  z: number | null;
  valid: boolean;
}

export interface HeightMap {
  id: string;
  source: "synthetic" | "future-real-probe";
  x: number[];
  y: number[];
  points: HeightMapPoint[];
  referenceFingerprint: string;
  toolId: string;
  createdAt: string;
  invalidatedReason: string | null;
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
  return map;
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
  const xi = map.x.findIndex(
      (value, index) =>
        index < map.x.length - 1 && x >= value && x <= map.x[index + 1],
    ),
    yi = map.y.findIndex(
      (value, index) =>
        index < map.y.length - 1 && y >= value && y <= map.y[index + 1],
    );
  if (xi < 0 || yi < 0)
    throw new Error("Interpolation refusée hors de la grille mesurée");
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
