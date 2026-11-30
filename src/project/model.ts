import { ensurePcbDrills, pcbDrill, sameDrillDiameter, standardDrillDiameters } from "./drills";
import type {
  Bounds,
  CamResult,
  CopperPolygon,
  Drill,
  Point,
  SourceFile,
} from "../cam/contracts";
import type { HeightMap } from "../probe/height-map";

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
  category?: "examples" | "my-tools";
  reference?: string;
  manufacturer?: string;
  toolType?: string;
  material?: string;
  flutes?: number;
  shankDiameter?: number;
  fluteLength?: number;
  overallLength?: number;
  centerCutting?: boolean;
  directCopperProbe?: boolean;
  experimental?: boolean;
  presetDepth?: number;
  presetPasses?: number;
  autoLevelSpacing?: number;
}
export interface Machining {
  depth: number;
  passes: number;
  width: number;
  stepDown: number;
  targetDiameter: number;
  martyrPenetration: number;
  peckDepth: number;
  tabCount: number;
  tabWidth: number;
  tabHeight: number;
  clearMargin: number;
  stepOver: number;
  cutSide: "all" | "inner" | "outer";
  feedXY: number;
  feedZ: number;
  spindle: number;
  safeZ: number;
}
export type OperationKind = "isolation" | "clear" | "drill" | "cutout";
export interface Operation {
  id: string;
  name: string;
  kind: OperationKind;
  side: "top" | "bottom";
  layerId: string;
  toolId: string;
  params: Machining;
}
export interface ForbiddenZone {
  id: string;
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
}
export interface ManufacturingSetup {
  stockConfigured: boolean;
  stockWidth: number;
  stockHeight: number;
  stockThickness: number;
  copperThickness: number;
  stockOriginX: number;
  stockOriginY: number;
  probeMargin: number;
  placementX: number;
  placementY: number;
  zOrigin: "copper-top";
  bottomTransform: "none" | "mirror-x" | "mirror-y";
  mirrorAxisX: number | null;
  mirrorAxisY: number | null;
  forbiddenZones: ForbiddenZone[];
}
export interface DisplayPrefs {
  grid: boolean;
  paths: boolean;
  rapids: boolean;
  swept: boolean;
  compare: boolean;
  viewMode: "source" | "physical" | "machining";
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
  manufacturing: ManufacturingSetup;
  autoLevel: AutoLevelProjectState;
}
export interface CompensatedProgramRecord {
  name: string;
  toolId: string;
  originalGcode: string;
  compensatedGcode: string;
  mapId: string;
  createdAt: string;
  segmentLength: number;
  analysisErrors: string[];
}
export interface AutoLevelProjectState {
  map: HeightMap | null;
  compensatedPrograms: CompensatedProgramRecord[];
}
export const EMPTY_AUTO_LEVEL: AutoLevelProjectState = { map: null, compensatedPrograms: [] };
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
  operationId: string;
  operationKind: OperationKind;
  programName: string;
  preserved: CopperPolygon[];
  swept: CopperPolygon[];
  removedArea: number;
  passes: number;
  isolationWidth: number;
  length: number;
  estimatedSeconds: number;
  rapidSeconds: number;
  geometryReport: string[];
}
export interface ManufacturingProgram {
  operationId: string;
  operationName: string;
  kind: OperationKind;
  side: "top" | "bottom";
  toolId: string;
  toolName: string;
  fileName: string;
  gcode: string;
  exportAllowed: boolean;
  warnings: string[];
  pathCount: number;
  estimatedSeconds: number;
  parameters: string;
  toolKind: ToolProfile["kind"];
  toolReference?: string;
  experimentalTool: boolean;
  cutSide: Machining["cutSide"];
  targetDiameter: number;
}
export interface ManufacturingPackage {
  programs: ManufacturingProgram[];
  report: string;
  toolList: string;
}
export const uid = () => crypto.randomUUID();
export const DEFAULT_PARAMS: Machining = {
  depth: 0.11,
  passes: 1,
  width: 0.15,
  stepDown: 0.5,
  targetDiameter: 0.8,
  martyrPenetration: 0.1,
  peckDepth: 0,
  tabCount: 4,
  tabWidth: 3,
  tabHeight: 0.4,
  clearMargin: 1,
  stepOver: 0.5,
  cutSide: "all",
  feedXY: 100,
  feedZ: 30,
  spindle: 10000,
  safeZ: 5,
};
export const DEFAULT_MANUFACTURING: ManufacturingSetup = {
  stockConfigured: false,
  stockWidth: 0,
  stockHeight: 0,
  stockThickness: 0,
  copperThickness: 0.035,
  stockOriginX: 0,
  stockOriginY: 0,
  probeMargin: 3,
  placementX: 0,
  placementY: 0,
  zOrigin: "copper-top",
  bottomTransform: "none",
  mirrorAxisX: null,
  mirrorAxisY: null,
  forbiddenZones: [],
};
export const DEFAULT_DISPLAY: DisplayPrefs = {
  grid: true,
  paths: true,
  rapids: false,
  swept: false,
  compare: false,
  viewMode: "machining",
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
    category: "examples",
  })) as ToolProfile[];
}
export const CNCFRAISES_T01_ID = "cncfraises-pj1d30evomax";
export const CNCFRAISES_T02_ID = "cncfraises-fc2d1004ftevo";
export const CNCFRAISES_T03_ID = "cncfraises-pj22evomax";
export const CNCFRAISES_T04_ID = "cncfraises-pj1d45evomax";

export function cncFraisesTools(): ToolProfile[] {
  const extraVBits = [
    { id: CNCFRAISES_T03_ID, number: "T03", reference: "PJ22EVOMAX", angle: 22 },
    { id: CNCFRAISES_T04_ID, number: "T04", reference: "PJ1D45EVOMAX", angle: 45 },
  ].map(({ id, number, reference, angle }): ToolProfile => ({
    id,
    name: `${number} · CncFraises ${reference}`,
    kind: "vbit",
    angle,
    tipDiameter: 0.1,
    diameter: 3.175,
    feedXY: DEFAULT_PARAMS.feedXY,
    feedZ: DEFAULT_PARAMS.feedZ,
    spindle: DEFAULT_PARAMS.spindle,
    example: false,
    category: "my-tools",
    reference,
    manufacturer: "CncFraises",
    toolType: "Pointe javelot V-Cut",
    material: "Carbure",
    flutes: 1,
    shankDiameter: 3.175,
    overallLength: 38,
    experimental: true,
  }));
  return [
    {
      id: CNCFRAISES_T01_ID,
      name: "T01 · CncFraises PJ1D30EVOMAX",
      kind: "vbit",
      angle: 30,
      tipDiameter: 0.1,
      diameter: 3.175,
      feedXY: 100,
      feedZ: 30,
      spindle: 10000,
      example: false,
      category: "my-tools",
      reference: "PJ1D30EVOMAX",
      manufacturer: "CncFraises",
      toolType: "Pointe javelot V-Cut",
      material: "Carbure micrograin",
      flutes: 1,
      shankDiameter: 3.175,
      fluteLength: 6,
      overallLength: 38,
      directCopperProbe: true,
      experimental: true,
      presetDepth: 0.11,
      presetPasses: 1,
      autoLevelSpacing: 5,
    },
    {
      id: CNCFRAISES_T02_ID,
      name: "T02 · CncFraises FC2D1004FTEVO",
      kind: "endmill",
      angle: 0,
      tipDiameter: 0,
      diameter: 1,
      feedXY: 100,
      feedZ: 30,
      spindle: 10000,
      example: false,
      category: "my-tools",
      reference: "FC2D1004FTEVO",
      manufacturer: "CncFraises",
      toolType: "Fraise FishTail",
      material: "Carbure micrograin",
      flutes: 2,
      shankDiameter: 3.175,
      fluteLength: 4,
      overallLength: 38,
      centerCutting: true,
      directCopperProbe: false,
      experimental: true,
    },
    ...extraVBits,
  ];
}
export function mergeCncFraisesTools(tools: ToolProfile[]): ToolProfile[] {
  const ids = new Set(tools.map((tool) => tool.id));
  // Replace the former built-in default while preserving custom presets and existing operations.
  const migrated = tools.map((tool) => tool.id === CNCFRAISES_T01_ID && tool.presetDepth === 0.06
    ? { ...tool, presetDepth: 0.11 } : tool);
  return [...migrated, ...cncFraisesTools().filter((tool) => !ids.has(tool.id))];
}
export function mergeWorkshopTools(tools: ToolProfile[]): ToolProfile[] {
  return ensurePcbDrills(mergeCncFraisesTools(tools));
}
export function seedTools(): ToolProfile[] {
  return [
    ...cncFraisesTools(),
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
      category: "examples",
    },
    ...standardDrillDiameters.map(pcbDrill),
  ];
}

export function isToolCompatibleWithOperation(tool: ToolProfile, kind: OperationKind) {
  // Le moteur d’isolation P6 est qualifié uniquement avec les pointes V.
  // Une fraise cylindrique ne sera proposée ici que lorsqu’un parcours CAM
  // d’isolation dédié aura lui-même été qualifié.
  if (kind === "isolation") return tool.kind === "vbit";
  if (kind === "drill")
    return (
      tool.kind === "drill" ||
      (tool.kind === "endmill" && tool.centerCutting === true)
    );
  return tool.kind === "endmill";
}

export function applyToolProfile(operation: Operation, tool: ToolProfile): Operation {
  return {
    ...operation,
    toolId: tool.id,
    params: {
      ...operation.params,
      feedXY: tool.feedXY,
      feedZ: tool.feedZ,
      spindle: tool.spindle,
      ...(tool.presetDepth !== undefined ? { depth: tool.presetDepth } : {}),
      ...(operation.kind === "isolation" && tool.presetPasses !== undefined
        ? { passes: tool.presetPasses }
        : {}),
    },
  };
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
    manufacturing: structuredClone(DEFAULT_MANUFACTURING),
    autoLevel: structuredClone(EMPTY_AUTO_LEVEL),
  };
}

const hashText = (text: string) => {
  let hash = 2166136261;
  for (let index = 0; index < text.length; index++) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
};
export function projectPhysicalFingerprint(project: Project) {
  return hashText(JSON.stringify({
    probeCoordinateVersion: 3,
    layers: project.layers.map((layer) => [layer.id, layer.kind, hashText(layer.text)]),
    operations: project.operations,
    tools: project.operations.map((operation) => {
      const tool = project.tools.find((candidate) => candidate.id === operation.toolId);
      return tool && [tool.id, tool.kind, tool.angle, tool.tipDiameter, tool.diameter, tool.feedXY, tool.feedZ, tool.spindle, tool.presetDepth, tool.presetPasses];
    }),
    manufacturing: project.manufacturing,
  }));
}
export function createOperation(
  layer: Layer,
  tools: ToolProfile[],
  kind: OperationKind = "isolation",
  targetDiameter?: number,
): Operation {
  const wantedKind =
    kind === "isolation" ? "vbit" : kind === "drill" ? "drill" : "endmill";
  const tool =
    (kind === "isolation" ? tools.find((t) => t.id === CNCFRAISES_T01_ID) : undefined) ??
    (kind === "isolation" ? tools.find((t) => t.id === "v30") : undefined) ??
    (kind === "drill" && targetDiameter !== undefined
      ? tools.find(
          (t) =>
            t.kind === "drill" &&
            sameDrillDiameter(t.diameter, targetDiameter),
        )
      : undefined) ??
    (kind === "drill" && targetDiameter !== undefined
      ? undefined
      : tools.find((t) => t.kind === wantedKind) ?? tools[0]);
  const labels: Record<OperationKind, string> = {
    isolation: "Isolation",
    clear: "Dégagement cuivre",
    drill: `Perçage Ø${(targetDiameter ?? tool?.diameter ?? 0).toFixed(3)} mm`,
    cutout: "Découpe",
  };
  const depth =
    kind === "drill" || kind === "cutout" ? 1.7 : DEFAULT_PARAMS.depth;
  return {
    id: uid(),
    name: `${labels[kind]} · ${layer.name}`,
    kind,
    side: layer.kind === "bottom" ? "bottom" : "top",
    layerId: layer.id,
    toolId: tool?.id ?? "",
    params: {
      ...DEFAULT_PARAMS,
      depth,
      targetDiameter: targetDiameter ?? tool?.diameter ?? 0.8,
      ...(tool
        ? { feedXY: tool.feedXY, feedZ: tool.feedZ, spindle: tool.spindle }
        : {}),
      ...(kind === "isolation" && tool?.presetDepth !== undefined
        ? { depth: tool.presetDepth }
        : {}),
      ...(kind === "isolation" && tool?.presetPasses !== undefined
        ? { passes: tool.presetPasses }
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
    manufacturing: project.manufacturing,
  });
}
