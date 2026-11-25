import type {
  Bounds,
  CamResult,
  CopperPolygon,
  Drill,
  Point,
  SourceFile,
} from "../cam/contracts";

export type LayerKind =
  | "top"
  | "bottom"
  | "drill"
  | "outline"
  | "job"
  | "unknown";
export interface Layer extends SourceFile {
  id: string;
  kind: LayerKind;
  visible: boolean;
}
export interface LayerGeometry {
  id: string;
  copper: CopperPolygon[];
  drills: Drill[];
  strokes: Point[][];
  bounds: Bounds;
  units: "mm" | "inch" | null;
  warnings: string[];
}
export interface ToolProfile {
  id: string;
  name: string;
  kind: "vbit" | "endmill" | "drill";
  angle: number;
  tipDiameter: number;
  diameter: number;
  feedXY: number;
  feedZ: number;
  spindle: number;
  example: boolean;
}
export interface Machining {
  depth: number;
  passes: number;
  width: number;
  feedXY: number;
  feedZ: number;
  spindle: number;
  safeZ: number;
}
export interface Operation {
  id: string;
  name: string;
  layerId: string;
  toolId: string;
  params: Machining;
}
export interface DisplayPrefs {
  grid: boolean;
  paths: boolean;
  rapids: boolean;
  swept: boolean;
  compare: boolean;
  leftWidth: number;
  rightWidth: number;
  speed: number;
}
export interface Project {
  format: "ALE-PCB";
  version: 1;
  id: string;
  name: string;
  updatedAt: string;
  layers: Layer[];
  tools: ToolProfile[];
  operations: Operation[];
  selectedOperation: string;
  display: DisplayPrefs;
}
export interface ImportIssue {
  file: string;
  message: string;
}
export interface ImportResult {
  layers: Layer[];
  geometry: LayerGeometry[];
  issues: ImportIssue[];
}
export interface WorkshopResult {
  cam: CamResult;
  preserved: CopperPolygon[];
  swept: CopperPolygon[];
  removedArea: number;
  passes: number;
  isolationWidth: number;
  length: number;
  estimatedSeconds: number;
  rapidSeconds: number;
}
export const uid = () => crypto.randomUUID();
export const DEFAULT_PARAMS: Machining = {
  depth: 0.1,
  passes: 1,
  width: 0.15,
  feedXY: 100,
  feedZ: 30,
  spindle: 10000,
  safeZ: 5,
};
export const DEFAULT_DISPLAY: DisplayPrefs = {
  grid: true,
  paths: true,
  rapids: false,
  swept: false,
  compare: false,
  leftWidth: 270,
  rightWidth: 300,
  speed: 1,
};
export function defaultTools(): ToolProfile[] {
  return [15, 20, 30, 60, 90].map((angle) => ({
    id: `v${angle}`,
    name: `Pointe V ${angle}°`,
    kind: "vbit" as const,
    angle,
    tipDiameter: 0.1,
    diameter: 3.175,
    feedXY: 100,
    feedZ: 30,
    spindle: 10000,
    example: true,
  })) as ToolProfile[];
}
export function seedTools(): ToolProfile[] {
  return [
    ...defaultTools(),
    {
      id: "endmill1",
      name: "Fraise cylindrique Ø1 mm",
      kind: "endmill",
      angle: 0,
      tipDiameter: 0,
      diameter: 1,
      feedXY: 100,
      feedZ: 30,
      spindle: 10000,
      example: true,
    },
    {
      id: "drill08",
      name: "Foret PCB Ø0,8 mm",
      kind: "drill",
      angle: 118,
      tipDiameter: 0,
      diameter: 0.8,
      feedXY: 100,
      feedZ: 30,
      spindle: 10000,
      example: true,
    },
  ];
}
export function newProject(tools = seedTools()): Project {
  return {
    format: "ALE-PCB",
    version: 1,
    id: uid(),
    name: "Projet sans titre",
    updatedAt: new Date().toISOString(),
    layers: [],
    tools: structuredClone(tools),
    operations: [],
    selectedOperation: "",
    display: { ...DEFAULT_DISPLAY },
  };
}
export function createOperation(layer: Layer, tools: ToolProfile[]): Operation {
  const tool =
    tools.find((t) => t.id === "v30") ??
    tools.find((t) => t.kind === "vbit") ??
    tools[0];
  return {
    id: uid(),
    name: `Isolation · ${layer.name}`,
    layerId: layer.id,
    toolId: tool?.id ?? "",
    params: {
      ...DEFAULT_PARAMS,
      ...(tool
        ? { feedXY: tool.feedXY, feedZ: tool.feedZ, spindle: tool.spindle }
        : {}),
    },
  };
}
export function operationFingerprint(
  project: Project,
  operation: Operation,
): string {
  return JSON.stringify({
    layers: project.layers.map(({ id, name, text, kind }) => ({
      id,
      name,
      text,
      kind,
    })),
    operation,
    tool: project.tools.find((t) => t.id === operation.toolId),
  });
}
