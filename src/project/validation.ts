import {
  DEFAULT_DISPLAY,
  DEFAULT_MANUFACTURING,
  DEFAULT_PARAMS,
  type DisplayPrefs,
  type Layer,
  type Machining,
  type Operation,
  type Project,
  type ToolProfile,
} from "./model";
const fail = (message: string): never => {
  throw new Error(message);
};
const obj = (v: unknown): Record<string, unknown> =>
  v !== null && typeof v === "object" && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : fail("Objet de projet invalide");
const str = (v: unknown, max = 200) =>
  typeof v === "string" && v.length > 0 && v.length <= max
    ? v
    : fail("Texte manquant ou trop long");
const num = (v: unknown, min: number, max: number) =>
  typeof v === "number" && Number.isFinite(v) && v >= min && v <= max
    ? v
    : fail(`Valeur numérique hors domaine ${min}–${max}`);
const bool = (v: unknown) =>
  typeof v === "boolean" ? v : fail("Valeur booléenne invalide");
const array = (v: unknown, max: number) =>
  Array.isArray(v) && v.length <= max
    ? v
    : fail("Liste invalide ou trop longue");
const one = <T extends string>(v: unknown, values: readonly T[]): T =>
  values.includes(v as T) ? (v as T) : fail("Type inconnu");
const unique = (a: { id: string }[]) => {
  if (new Set(a.map((x) => x.id)).size !== a.length)
    fail("Identifiants dupliqués");
};
export function validateTool(value: unknown): ToolProfile {
  const t = obj(value);
  const result: ToolProfile = {
    id: str(t.id),
    name: str(t.name),
    kind: one(t.kind, ["vbit", "endmill", "drill"]),
    angle: num(t.angle, 0, 180),
    tipDiameter: num(t.tipDiameter, 0, 1),
    diameter: num(t.diameter, 0.01, 10),
    feedXY: num(t.feedXY, 1, 1000),
    feedZ: num(t.feedZ, 1, 100),
    spindle: num(t.spindle, 1, 12000),
    example: bool(t.example),
  };
  if (
    result.kind === "vbit" &&
    (result.angle < 5 ||
      result.angle > 120 ||
      result.tipDiameter < 0.01 ||
      result.diameter < result.tipDiameter)
  )
    fail("Géométrie de pointe V invalide");
  return result;
}
export function validateParams(value: unknown): Machining {
  const p = obj(value);
  const passes = num(p.passes ?? DEFAULT_PARAMS.passes, 1, 4);
  const tabCount = num(p.tabCount ?? DEFAULT_PARAMS.tabCount, 0, 12);
  if (!Number.isInteger(passes)) fail("Nombre de passes entier requis");
  if (!Number.isInteger(tabCount)) fail("Nombre d’attaches entier requis");
  return {
    depth: num(p.depth, 0.01, 5),
    passes,
    width: num(p.width ?? DEFAULT_PARAMS.width, 0, 10),
    stepDown: num(p.stepDown ?? DEFAULT_PARAMS.stepDown, 0.05, 2),
    targetDiameter: num(
      p.targetDiameter ?? DEFAULT_PARAMS.targetDiameter,
      0.1,
      10,
    ),
    tabCount,
    tabWidth: num(p.tabWidth ?? DEFAULT_PARAMS.tabWidth, 0.5, 20),
    tabHeight: num(p.tabHeight ?? DEFAULT_PARAMS.tabHeight, 0.1, 2),
    clearMargin: num(p.clearMargin ?? DEFAULT_PARAMS.clearMargin, 0, 20),
    stepOver: num(p.stepOver ?? DEFAULT_PARAMS.stepOver, 0.05, 5),
    cutSide: one(p.cutSide ?? DEFAULT_PARAMS.cutSide, [
      "all",
      "inner",
      "outer",
    ]),
    feedXY: num(p.feedXY, 1, 1000),
    feedZ: num(p.feedZ, 1, 100),
    spindle: num(p.spindle, 1, 12000),
    safeZ: num(p.safeZ, 0.5, 10),
  };
}
export function validateProject(value: unknown): Project {
  const p = obj(value);
  if (p.format !== "ALE-PCB" || p.version !== 1)
    fail("Format ou version de projet ALE non pris en charge");
  const layers: Layer[] = array(p.layers, 24).map((v) => {
    const l = obj(v);
    const text = str(l.text, 1_000_000);
    if (new TextEncoder().encode(text).length > 1_000_000)
      fail("Fichier source supérieur à 1 Mo");
    return {
      id: str(l.id),
      name: str(l.name),
      text,
      kind: one(l.kind, [
        "top",
        "bottom",
        "drill",
        "outline",
        "job",
        "unknown",
      ]),
      visible: bool(l.visible),
    };
  });
  const tools = array(p.tools, 100).map(validateTool);
  const operations: Operation[] = array(p.operations, 50).map((v) => {
    const o = obj(v);
    const layerId = str(o.layerId);
    const layer = layers.find((candidate) => candidate.id === layerId);
    return {
      id: str(o.id),
      name: str(o.name),
      kind: one(o.kind ?? "isolation", [
        "isolation",
        "clear",
        "drill",
        "cutout",
      ]),
      side: one(
        o.side ?? (layer?.kind === "bottom" ? "bottom" : "top"),
        ["top", "bottom"],
      ),
      layerId,
      toolId: str(o.toolId),
      params: validateParams(o.params),
    };
  });
  unique(layers);
  if (new Set(layers.map(l=>l.name)).size !== layers.length) fail("Noms de fichiers dupliqués");
  unique(tools);
  unique(operations);
  if (
    operations.some(
      (o) =>
        !layers.some((l) => l.id === o.layerId) ||
        !tools.some((t) => t.id === o.toolId),
    )
  )
    fail("Opération référençant une couche ou un outil absent");
  const d = obj(p.display),
    display = { ...DEFAULT_DISPLAY } as DisplayPrefs;
  for (const key of ["grid", "paths", "rapids", "swept", "compare"] as const)
    display[key] = bool(d[key]);
  display.leftWidth = num(d.leftWidth, 220, 480);
  display.rightWidth = num(d.rightWidth, 260, 480);
  display.speed = num(d.speed, 0.25, 8);
  const m =
    p.manufacturing === undefined
      ? ({ ...DEFAULT_MANUFACTURING } as Record<string, unknown>)
      : obj(p.manufacturing);
  const forbiddenZones = array(
    m.forbiddenZones ?? DEFAULT_MANUFACTURING.forbiddenZones,
    20,
  ).map((value) => {
    const zone = obj(value);
    return {
      id: str(zone.id),
      name: str(zone.name),
      x: num(zone.x, -1000, 1000),
      y: num(zone.y, -1000, 1000),
      width: num(zone.width, 0.1, 1000),
      height: num(zone.height, 0.1, 1000),
    };
  });
  unique(forbiddenZones);
  const mirrorAxis =
    m.mirrorAxisX === null || m.mirrorAxisX === undefined
      ? null
      : num(m.mirrorAxisX, -1000, 1000);
  const manufacturing = {
    stockConfigured:
      typeof m.stockConfigured === "boolean"
        ? m.stockConfigured
        : DEFAULT_MANUFACTURING.stockConfigured,
    stockWidth: num(
      m.stockWidth ?? DEFAULT_MANUFACTURING.stockWidth,
      1,
      1000,
    ),
    stockHeight: num(
      m.stockHeight ?? DEFAULT_MANUFACTURING.stockHeight,
      1,
      1000,
    ),
    stockThickness: num(
      m.stockThickness ?? DEFAULT_MANUFACTURING.stockThickness,
      0.1,
      20,
    ),
    copperThickness: num(
      m.copperThickness ?? DEFAULT_MANUFACTURING.copperThickness,
      0.001,
      1,
    ),
    stockOriginX: num(
      m.stockOriginX ?? DEFAULT_MANUFACTURING.stockOriginX,
      -1000,
      1000,
    ),
    stockOriginY: num(
      m.stockOriginY ?? DEFAULT_MANUFACTURING.stockOriginY,
      -1000,
      1000,
    ),
    placementX: num(
      m.placementX ?? DEFAULT_MANUFACTURING.placementX,
      -1000,
      1000,
    ),
    placementY: num(
      m.placementY ?? DEFAULT_MANUFACTURING.placementY,
      -1000,
      1000,
    ),
    zOrigin: one(m.zOrigin ?? DEFAULT_MANUFACTURING.zOrigin, ["copper-top"]),
    bottomTransform: one(
      m.bottomTransform ?? DEFAULT_MANUFACTURING.bottomTransform,
      ["none", "mirror-x"],
    ),
    mirrorAxisX: mirrorAxis,
    forbiddenZones,
  } as const;
  const selectedOperation =
    typeof p.selectedOperation === "string"
      ? p.selectedOperation
      : fail("Sélection invalide");
  if (selectedOperation && !operations.some((o) => o.id === selectedOperation))
    fail("Opération sélectionnée absente");
  if (!Number.isFinite(Date.parse(str(p.updatedAt)))) fail("Date de projet invalide");
  return {
    format: "ALE-PCB",
    version: 1,
    id: str(p.id),
    name: str(p.name),
    updatedAt: str(p.updatedAt),
    layers,
    tools,
    operations,
    selectedOperation,
    display,
    manufacturing,
  };
}
export function decodeProject(text: string): Project {
  if (new TextEncoder().encode(text).length > 24_000_000)
    fail("Projet supérieur à 24 Mo");
  return validateProject(JSON.parse(text));
}
export function encodeProject(project: Project): string {
  return JSON.stringify(validateProject(project), null, 2);
}
