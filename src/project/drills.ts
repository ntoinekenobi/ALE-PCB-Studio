import type { ToolProfile } from "./model";

export const sameDrillDiameter = (a: number, b: number) => Math.abs(a - b) < 0.000001;
export const standardDrillDiameters = Array.from({ length: 32 }, (_, index) => (index + 1) / 10);

export function pcbDrill(diameter: number): ToolProfile {
  if (!Number.isFinite(diameter) || diameter < 0.01 || diameter > 10)
    throw new Error("Diamètre de foret hors domaine : 0,01 à 10 mm");
  const tenths = Math.round(diameter * 10);
  return {
    id: sameDrillDiameter(diameter, tenths / 10)
      ? `drill${String(tenths).padStart(2, "0")}`
      : `drill-${String(diameter).replace(".", "_")}`,
    name: `Foret PCB Ø${diameter.toLocaleString("fr-FR", { maximumFractionDigits: 6 })} mm`,
    kind: "drill",
    angle: 118,
    tipDiameter: 0,
    diameter,
    feedXY: 100,
    feedZ: 30,
    spindle: 10000,
    example: false,
    category: "my-tools",
    experimental: true,
  };
}

/** Keep existing identities and machining settings; add exact diameters on demand. */
export function ensurePcbDrills(tools: ToolProfile[], diameters = standardDrillDiameters): ToolProfile[] {
  const result = tools.map((tool) => tool.kind === "drill" && tool.category === "examples"
    ? { ...tool, category: "my-tools" as const, example: false, experimental: true }
    : tool);
  for (const diameter of diameters) {
    if (result.some((tool) => tool.kind === "drill" && sameDrillDiameter(tool.diameter, diameter))) continue;
    const tool = pcbDrill(diameter);
    if (result.some((existing) => existing.id === tool.id)) tool.id += `-${crypto.randomUUID()}`;
    result.push(tool);
  }
  return result;
}
