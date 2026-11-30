import { ensurePcbDrills, sameDrillDiameter } from "./drills";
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

export function completeDrillingTools(project: Project, geometry: LayerGeometry[] = []): Project {
  const diameters = [
    ...geometry.flatMap((layer) => layer.drills.map((hole) => hole.diameter)),
    ...project.operations.filter((operation) => operation.kind === "drill").map((operation) => operation.params.targetDiameter),
  ];
  const tools = ensurePcbDrills(project.tools, diameters);
  const operations = project.operations.map((operation) => {
    if (operation.kind !== "drill") return operation;
    const current = tools.find((tool) => tool.id === operation.toolId);
    if (current && (current.kind === "drill" || (current.kind === "endmill" && current.centerCutting)) &&
      sameDrillDiameter(current.diameter, operation.params.targetDiameter)) return operation;
    const exact = tools.find((tool) => tool.kind === "drill" && sameDrillDiameter(tool.diameter, operation.params.targetDiameter));
    return exact ? { ...operation, toolId: exact.id } : operation;
  });
  return { ...project, tools, operations };
}

export function prepareDrillingOperations(
  project: Project,
  geometry: LayerGeometry[],
  layerId?: string,
): Operation[] {
  const operations: Operation[] = [];
  for (const layer of project.layers.filter((item) => item.kind === "drill")) {
    if (layerId && layer.id !== layerId) continue;
    const parsed = geometry.find((item) => item.id === layer.id);
    const diameters = [
      ...new Set(
        (parsed?.drills ?? []).map((hole) =>
          hole.diameter,
        ),
      ),
    ].sort((left, right) => left - right);
    for (const diameter of diameters) {
      if (
        project.operations.some(
          (operation) =>
            operation.kind === "drill" &&
            operation.layerId === layer.id &&
            sameDrillDiameter(operation.params.targetDiameter, diameter),
        )
      )
        continue;
      const operation = createOperation(
        layer,
        project.tools,
        "drill",
        diameter,
      );
      if (project.manufacturing.stockThickness > 0)
        operation.params.depth = project.manufacturing.stockThickness + operation.params.martyrPenetration;
      operation.name = `${isNpth(layer) ? "Perçage NPTH" : "Perçage PTH"} Ø${diameter.toFixed(3)} mm · ${layer.name}`;
      operations.push(operation);
    }
  }
  return operations;
}

export function prepareManufacturingChain(
  project: Project,
  geometry: LayerGeometry[],
): Operation[] {
  // Edge.Cuts is a physical reference, never an automatic machining operation.
  const operations = project.operations.filter((operation) => operation.kind !== "cutout");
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
  operations.push(...prepareDrillingOperations(project, geometry));

  return synchronizeOperationSides(project.layers, operations).sort(
    (left, right) =>
      manufacturingOperationRank(left, project.layers) -
      manufacturingOperationRank(right, project.layers),
  );
}
