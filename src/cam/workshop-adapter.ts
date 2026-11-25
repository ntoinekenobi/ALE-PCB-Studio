import { calculate, parseCopper, parseDrill } from "./tracemill-adapter";
import {
  difference,
  polygonSetArea,
  strokePaths,
  union,
} from "../vendor/tracemill/geometry";
import type { Bounds, Point, SourceFile } from "./contracts";
import type {
  ImportResult,
  Layer,
  LayerGeometry,
  LayerKind,
  Project,
  WorkshopResult,
} from "../project/model";
import { parseGerberJob } from "../project/detection";
import { validateParams, validateTool } from "../project/validation";

export function boundsOf(points: Point[]): Bounds {
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  for (const p of points) {
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x);
    maxY = Math.max(maxY, p.y);
  }
  return points.length
    ? { minX, minY, maxX, maxY }
    : { minX: 0, minY: 0, maxX: 0, maxY: 0 };
}
export function parseLayer(layer: Layer): LayerGeometry {
  if (layer.kind === "job") {
    const entries = parseGerberJob(layer);
    return {
      id: layer.id,
      copper: [],
      drills: [],
      strokes: [],
      bounds: { minX: 0, minY: 0, maxX: 0, maxY: 0 },
      units: null,
      warnings: [
        `Manifeste Gerber lu : ${entries.length} fichier(s) référencé(s).`,
      ],
    };
  }
  if (layer.kind !== "drill" && !/\*/m.test(layer.text))
    throw new Error("Format non pris en charge : Gerber ou Excellon attendu");
  const p = layer.kind === "drill" ? parseDrill(layer) : parseCopper(layer);
  const strokes = p.strokes.map((s) => s.path);
  const bounds =
    layer.kind === "outline" && strokes.length
      ? boundsOf(strokes.flat())
      : p.bbox;
  const warnings: string[] = [];
  if (layer.kind === "unknown")
    warnings.push(
      "Couche ambiguë : attribuez explicitement son rôle avant tout calcul.",
    );
  if (layer.kind === "bottom")
    warnings.push(
      "Vue commune depuis le dessus, sans miroir. CAM face inférieure non qualifié en P1.",
    );
  if (layer.kind === "outline") {
    const ends = strokes.flatMap((p) =>
      p.length ? [p[0], p[p.length - 1]] : [],
    );
    if (
      !ends.length ||
      ends.some(
        (p) =>
          ends.filter((q) => Math.hypot(p.x - q.x, p.y - q.y) < 0.005).length %
            2 !==
          0,
      )
    )
      warnings.push(
        "Contour ouvert ou assemblage ambigu : affichage uniquement, aucune découpe.",
      );
  }
  if (
    layer.kind === "drill" &&
    !/TYPE\s*=|AperFunction|FileFunction|NPTH|PTH/i.test(
      layer.text + "\n" + layer.name,
    )
  )
    warnings.push(
      "Métallisation non explicitée : classification indicative du parseur.",
    );
  return {
    id: layer.id,
    copper: layer.kind === "drill" ? [] : p.geometry,
    drills: p.drills?.holes ?? [],
    strokes,
    bounds,
    units: p.sourceUnits,
    warnings,
  };
}
export function importLayers(layers: Layer[]): ImportResult {
  if (layers.length > 24) throw new Error("Maximum 24 fichiers par projet");
  const result: ImportResult = { layers: [], geometry: [], issues: [] };
  for (const layer of layers) {
    try {
      const g = parseLayer(layer);
      result.layers.push(layer);
      result.geometry.push(g);
    } catch (e) {
      result.issues.push({
        file: layer.name,
        message: e instanceof Error ? e.message : String(e),
      });
    }
  }
  return result;
}
export function planPasses(
  diameter: number,
  passes: number,
  width: number,
): number {
  const required = Math.max(
    passes,
    Math.ceil(Math.max(0, width - diameter) / (diameter * 0.5) - 1e-9) + 1,
  );
  if (required > 4)
    throw new Error(
      "Largeur demandée hors domaine : plus de quatre passes nécessaires. Réduisez la largeur ou modifiez la pointe.",
    );
  return required;
}
export function calculateWorkshop(
  project: Project,
  operationId: string,
): WorkshopResult {
  const op = project.operations.find((o) => o.id === operationId);
  if (!op) throw new Error("Opération absente");
  const source = project.layers.find((l) => l.id === op.layerId),
    tool = project.tools.find((t) => t.id === op.toolId);
  if (!source || !tool) throw new Error("Couche ou outil absent");
  if (project.layers.some((l) => l.kind === "unknown"))
    throw new Error(
      "Identifiez toutes les couches ambiguës avant de calculer.",
    );
  if (source.kind !== "top")
    throw new Error(
      "P1 : isolation du cuivre supérieur uniquement ; aucune symétrie implicite.",
    );
  validateTool(tool);
  const p = validateParams(op.params);
  if (tool.kind !== "vbit")
    throw new Error(
      "Outil enregistré, mais seuls les parcours avec pointe V sont qualifiés en P1.",
    );
  const diameter =
    tool.tipDiameter + 2 * p.depth * Math.tan((tool.angle * Math.PI) / 360);
  if (diameter >= tool.diameter)
    throw new Error("Diamètre effectif supérieur au corps de l’outil");
  const passes = planPasses(diameter, p.passes, p.width);
  const cam = calculate({
    gerber: source,
    drills: project.layers.filter((l) => l.kind === "drill"),
    tool: {
      angle: tool.angle,
      tipDiameter: tool.tipDiameter,
      depth: p.depth,
      passes,
    },
    sourceCoordinates: true,
    machining: p,
  });
  const cuts = cam.analysis.segments.filter(
    (s) => !s.rapid && Math.min(s.from.z, s.to.z) < 0,
  );
  const swept = union(
    strokePaths(
      cuts.map((s) => [
        { x: s.from.x, y: s.from.y },
        { x: s.to.x, y: s.to.y },
      ]),
      diameter,
    ),
  );
  const preserved = difference(cam.board.copper, swept);
  const removedArea = Math.max(0, cam.board.area - polygonSetArea(preserved));
  if (removedArea > 0.0001) {
    cam.exportAllowed = false;
    cam.warnings.push(
      `Cuivre protégé retiré théoriquement : ${removedArea.toFixed(6)} mm²`,
    );
  }
  let length = 0,
    estimatedSeconds = 0,
    rapidSeconds = 0;
  for (const s of cam.analysis.segments) {
    const d = Math.hypot(
      s.to.x - s.from.x,
      s.to.y - s.from.y,
      s.to.z - s.from.z,
    );
    length += d;
    const seconds = (d / (s.rapid ? 600 : s.feed)) * 60;
    estimatedSeconds += seconds;
    if (s.rapid) rapidSeconds += seconds;
  }
  return {
    cam,
    preserved,
    swept,
    removedArea,
    passes,
    isolationWidth: diameter * (1 + 0.5 * (passes - 1)),
    length,
    estimatedSeconds,
    rapidSeconds,
  };
}
