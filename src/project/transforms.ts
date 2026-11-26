import type { Point } from "../cam/contracts";
import type { Layer, ManufacturingSetup, Operation } from "./model";

export type CopperTransform = "none" | "mirror-x" | "mirror-y";

export interface ResolvedTransform {
  mirrorX: boolean;
  mirrorY: boolean;
  axisX: number;
  axisY: number;
  offsetX: number;
  offsetY: number;
}

export function workOrigin(manufacturing: ManufacturingSetup): Point {
  if (!manufacturing.stockConfigured) return { x: 0, y: 0 };
  return {
    x: manufacturing.stockOriginX + manufacturing.probeMargin,
    y: manufacturing.stockOriginY + manufacturing.probeMargin,
  };
}

export function usefulWorkArea(manufacturing: ManufacturingSetup) {
  return {
    minX: 0,
    minY: 0,
    maxX: manufacturing.stockWidth - 2 * manufacturing.probeMargin,
    maxY: manufacturing.stockHeight - 2 * manufacturing.probeMargin,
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
