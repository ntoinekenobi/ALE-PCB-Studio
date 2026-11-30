import type { Point } from "../cam/contracts";
import type { Layer, LayerGeometry, ManufacturingSetup, Operation } from "./model";

export type CopperTransform = "none" | "mirror-x" | "mirror-y";

export interface ResolvedTransform {
  mirrorX: boolean;
  mirrorY: boolean;
  axisX: number;
  axisY: number;
  offsetX: number;
  offsetY: number;
}

/** Only an explicit origin setting changes coordinates; dimensions/margins never do. */
export function workOrigin(manufacturing: ManufacturingSetup): Point {
  return {
    x: manufacturing.stockOriginX,
    y: manufacturing.stockOriginY,
  };
}

export function usefulWorkArea(manufacturing: ManufacturingSetup) {
  return {
    minX: manufacturing.probeMargin,
    minY: manufacturing.probeMargin,
    maxX: manufacturing.stockWidth - manufacturing.probeMargin,
    maxY: manufacturing.stockHeight - manufacturing.probeMargin,
  };
}

export function copperTransformLabel(transform: CopperTransform): string {
  if (transform === "mirror-x")
    return "Miroir horizontal — retournement gauche/droite";
  if (transform === "mirror-y")
    return "Miroir vertical — retournement haut/bas";
  return "Aucune transformation — fichier déjà orienté pour l’usinage";
}

export function transformPoint<T extends Point>(
  point: T,
  transform: ResolvedTransform,
): T {
  return {
    ...point,
    x:
      (transform.mirrorX
        ? 2 * transform.axisX - point.x
        : point.x) + transform.offsetX,
    y:
      (transform.mirrorY
        ? 2 * transform.axisY - point.y
        : point.y) + transform.offsetY,
  };
}

/** One project-wide mirror reference, independent of the selected operation or visibility. */
export function projectMirrorAxes(
  layers: Layer[],
  geometry: LayerGeometry[],
  manufacturing: ManufacturingSetup,
): Point {
  const byId = new Map(geometry.map((item) => [item.id, item]));
  const groups: Layer["kind"][][] = [["outline"], ["bottom", "top"], ["drill"]];
  const references = groups.map((kinds) => layers
    .filter((layer) => kinds.includes(layer.kind))
    .flatMap((layer) => byId.has(layer.id) ? [byId.get(layer.id)!] : []))
    .find((items) => items.length) ?? [];
  const center = (min: "minX" | "minY", max: "maxX" | "maxY") => references.length
    ? (Math.min(...references.map((item) => item.bounds[min])) +
       Math.max(...references.map((item) => item.bounds[max]))) / 2
    : 0;
  return {
    x: manufacturing.mirrorAxisX ?? center("minX", "maxX"),
    y: manufacturing.mirrorAxisY ?? center("minY", "maxY"),
  };
}

/** Physical board limits in the same work coordinates as the selected program. */
export function outlineInWorkCoordinates(
  layers: Layer[],
  geometry: LayerGeometry[],
  manufacturing: ManufacturingSetup,
  side: Operation["side"],
): Point[][] | undefined {
  const outline = layers.find((layer) => layer.kind === "outline");
  const reference = geometry.find((item) => item.id === outline?.id);
  if (!reference) return undefined;
  const origin = workOrigin(manufacturing);
  const axes = projectMirrorAxes(layers, geometry, manufacturing);
  const transform = {
    mirrorX: side === "bottom" && manufacturing.bottomTransform === "mirror-x",
    mirrorY: side === "bottom" && manufacturing.bottomTransform === "mirror-y",
    axisX: axes.x,
    axisY: axes.y,
    offsetX: manufacturing.placementX - origin.x,
    offsetY: manufacturing.placementY - origin.y,
  };
  return reference.strokes.map((path) => path.map((point) => transformPoint(point, transform)));
}

export function singleCopperSide(
  layers: Layer[],
): Operation["side"] | null {
  const sides = new Set(
    layers
      .filter((layer) => layer.kind === "top" || layer.kind === "bottom")
      .map((layer) => (layer.kind === "bottom" ? "bottom" : "top")),
  );
  return sides.size === 1 ? [...sides][0] : null;
}

export function synchronizeOperationSides(
  layers: Layer[],
  operations: Operation[],
): Operation[] {
  const projectSide = singleCopperSide(layers);
  return operations.map((operation) => {
    const source = layers.find((layer) => layer.id === operation.layerId);
    const side =
      source?.kind === "bottom"
        ? "bottom"
        : source?.kind === "top"
          ? "top"
          : (projectSide ?? operation.side);
    return side === operation.side ? operation : { ...operation, side };
  });
}
