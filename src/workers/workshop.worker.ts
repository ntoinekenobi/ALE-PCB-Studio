import { importLayers, calculateWorkshop } from "../cam/workshop-adapter";
import type { Layer, Project } from "../project/model";
self.onmessage = (
  event: MessageEvent<
    | { id: number; type: "import"; layers: Layer[] }
    | { id: number; type: "calculate"; project: Project; operationId: string }
  >,
) => {
  const message = event.data;
  try {
    self.postMessage({
      id: message.id,
      result:
        message.type === "import"
          ? importLayers(message.layers)
          : calculateWorkshop(message.project, message.operationId),
    });
  } catch (error) {
    self.postMessage({
      id: message.id,
      error: error instanceof Error ? error.message : String(error),
    });
  }
};
