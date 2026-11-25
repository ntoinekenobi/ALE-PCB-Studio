import {
  createOperation,
  type Layer,
  type LayerGeometry,
  type Operation,
  type Project,
} from "./model";
import { synchronizeOperationSides } from "./transforms";

function isNpth(layer?: Pick<Layer, "name" | "text">) {
  if (!layer) return false;
  return /NPTH|NON.?PLATED|TYPE\s*=\s*NON_PLATED/i.test(
    `${layer.name}\n${layer.text}`,
  );
}

export function manufacturingOperationRank(
  operation: Operation,
  layers: Layer[],
) {
  if (operation.kind === "isolation") return 0;
  if (operation.kind === "drill") {
    const layer = layers.find((candidate) => candidate.id === operation.layerId);
    return isNpth(layer) ? 20 : 10;
  }
  if (operation.kind === "cutout")
    return operation.params.cutSide === "outer" ? 40 : 30;
  return 5;
}

export function prepareManufacturingChain(
  project: Project,
  geometry: LayerGeometry[],
): Operation[] {
  const operations = [...project.operations];
  const copper = project.layers.find(
    (layer) => layer.kind === "top" || layer.kind === "bottom",
  );
  if (
    copper &&
    !operations.some(
      (operation) =>
        operation.kind === "isolation" && operation.layerId === copper.id,
    )
  )
    operations.push(createOperation(copper, project.tools, "isolation"));

  for (const layer of project.layers.filter((item) => item.kind === "drill")) {
    const parsed = geometry.find((item) => item.id === layer.id);
    const diameters = [
      ...new Set(
        (parsed?.drills ?? []).map((hole) =>
          Number(hole.diameter.toFixed(3)),
        ),
      ),
    ];
    for (const diameter of diameters) {
      if (
        operations.some(
          (operation) =>
            operation.kind === "drill" &&
            operation.layerId === layer.id &&
            Math.abs(operation.params.targetDiameter - diameter) < 0.005,
        )
      )
        continue;
      const operation = createOperation(
        layer,
        project.tools,
        "drill",
        diameter,
      );
      operation.params.depth =
        project.manufacturing.stockThickness +
        operation.params.martyrPenetration;
      operation.name = `${isNpth(layer) ? "Perçage NPTH" : "Perçage PTH"} Ø${diameter.toFixed(3)} mm · ${layer.name}`;
      operations.push(operation);
    }
  }

  const outline = project.layers.find((layer) => layer.kind === "outline");
  if (outline) {
    const existingAll = operations.find(
      (operation) =>
        operation.kind === "cutout" &&
        operation.layerId === outline.id &&
        operation.params.cutSide === "all",
    );
    if (existingAll) {
      existingAll.params = { ...existingAll.params, cutSide: "inner" };
      existingAll.name = `Découpe intérieure · ${outline.name}`;
    }
    for (const side of ["inner", "outer"] as const) {
      if (
        operations.some(
          (operation) =>
            operation.kind === "cutout" &&
            operation.layerId === outline.id &&
            operation.params.cutSide === side,
        )
      )
        continue;
      const operation = createOperation(
        outline,
        project.tools,
        "cutout",
      );
      operation.params = { ...operation.params, cutSide: side };
      operation.name = `${side === "inner" ? "Découpe intérieure" : "Découpe extérieure · toujours en dernier"} · ${outline.name}`;
      operations.push(operation);
    }
  }

  return synchronizeOperationSides(project.layers, operations).sort(
    (left, right) =>
      manufacturingOperationRank(left, project.layers) -
      manufacturingOperationRank(right, project.layers),
  );
}
