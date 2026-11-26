import {
  calculate,
  parseCopper,
  parseDrill,
  TEST_MACHINE,
} from "./tracemill-adapter";
import {
  difference,
  intersection,
  offset,
  pathArea,
  polygonSetArea,
  rings,
  strokePaths,
  union,
  unionPaths,
} from "../vendor/tracemill/geometry";
import { analyzeGcode } from "../verification/gcode";
import { postProcess } from "../vendor/tracemill/post/postProcess";
import {
  APPROACH_CLEARANCE,
  closedLoopSegment,
  depthLevels,
  openPathSegment,
} from "../vendor/tracemill/toolpath/moves";
import { orderPoints } from "../vendor/tracemill/toolpath/order";
import type {
  MachineProfile,
  Path,
  Tool,
  Toolpath,
  ToolpathSegment,
} from "../vendor/tracemill/model/types";
import type { Bounds, Point, SourceFile } from "./contracts";
import type {
  ImportResult,
  Layer,
  LayerGeometry,
  LayerKind,
  ManufacturingPackage,
  ManufacturingProgram,
  Operation,
  Project,
  ToolProfile,
  WorkshopResult,
} from "../project/model";
import { parseGerberJob } from "../project/detection";
import {
  copperTransformLabel,
  transformPoint,
  usefulWorkArea,
  workOrigin,
} from "../project/transforms";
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
      "Coordonnées originales B.Cu conservées ; la transformation de fabrication reste explicite.",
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

const PROGRAM_HEADER =
  "ALE PCB Studio - vérifier l’outil, les origines et la fixation avant usinage";

function productGcode(gcode: string) {
  return gcode
    .split(/\r?\n/)
    .filter(
      (line) =>
        !/^\(.*(?:ALP-0B|QUALIFICATION|NOT VALIDATED FOR HARDWARE|NE PAS UTILISER SUR CNC).*\)$/i.test(
          line.trim(),
        ),
    )
    .join("\n");
}

function profileTool(profile: ToolProfile, number = 1): Tool {
  return {
    id: profile.id,
    number,
    name: profile.name,
    type:
      profile.kind === "drill"
        ? "drill"
        : profile.kind === "vbit"
          ? "vbit"
          : "flat",
    builtIn: false,
    notes: PROGRAM_HEADER,
    geometry: {
      diameter: profile.diameter,
      tipAngle: profile.kind === "vbit" ? profile.angle : undefined,
      tipDiameter: profile.kind === "vbit" ? profile.tipDiameter : undefined,
      pointAngle: profile.kind === "drill" ? profile.angle : undefined,
      fluteLength: profile.fluteLength ?? 5,
      flutes: profile.flutes ?? 2,
    },
    feeds: {
      spindleRpm: profile.spindle,
      feedXY: profile.feedXY,
      feedZ: profile.feedZ,
      stepDown: 0.5,
      stepOver: 0.5,
    },
  };
}

function operationMachine(op: Operation): MachineProfile {
  return {
    ...TEST_MACHINE,
    name: "ALE PCB Studio - profil GRBL",
    safeZ: op.params.safeZ,
    travelZ: op.params.safeZ,
    toolChangeZ: op.params.safeZ,
    customHeader: `(${PROGRAM_HEADER})`,
    supportsCannedCycles: false,
    supportsToolChange: false,
    supportsArcs: false,
  };
}

function sourceMirrorAxes(project: Project, source: Layer) {
  const outline = project.layers.find((layer) => layer.kind === "outline");
  const parsed = outline ? parseLayer(outline) : parseLayer(source);
  return {
    x:
      project.manufacturing.mirrorAxisX ??
      (parsed.bounds.minX + parsed.bounds.maxX) / 2,
    y:
      project.manufacturing.mirrorAxisY ??
      (parsed.bounds.minY + parsed.bounds.maxY) / 2,
  };
}

function operationTransform(project: Project, op: Operation, source: Layer) {
  const axes = sourceMirrorAxes(project, source);
  const origin = workOrigin(project.manufacturing);
  return {
    mirrorX:
      op.side === "bottom" &&
      project.manufacturing.bottomTransform === "mirror-x",
    mirrorY:
      op.side === "bottom" &&
      project.manufacturing.bottomTransform === "mirror-y",
    axisX: axes.x,
    axisY: axes.y,
    offsetX: project.manufacturing.placementX - origin.x,
    offsetY: project.manufacturing.placementY - origin.y,
  };
}

function segmentTouchesRect(
  a: Point,
  b: Point,
  rect: { x: number; y: number; width: number; height: number },
): boolean {
  const inside = (p: Point) =>
    p.x >= rect.x &&
    p.x <= rect.x + rect.width &&
    p.y >= rect.y &&
    p.y <= rect.y + rect.height;
  if (inside(a) || inside(b)) return true;
  const edges: [Point, Point][] = [
    [
      { x: rect.x, y: rect.y },
      { x: rect.x + rect.width, y: rect.y },
    ],
    [
      { x: rect.x + rect.width, y: rect.y },
      { x: rect.x + rect.width, y: rect.y + rect.height },
    ],
    [
      { x: rect.x + rect.width, y: rect.y + rect.height },
      { x: rect.x, y: rect.y + rect.height },
    ],
    [
      { x: rect.x, y: rect.y + rect.height },
      { x: rect.x, y: rect.y },
    ],
  ];
  const cross = (p: Point, q: Point, r: Point) =>
    (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  return edges.some(([c, d]) => {
    const abC = cross(a, b, c),
      abD = cross(a, b, d),
      cdA = cross(c, d, a),
      cdB = cross(c, d, b);
    return abC * abD <= 0 && cdA * cdB <= 0;
  });
}

function validateWorkspace(
  project: Project,
  analysis: ReturnType<typeof analyzeGcode>,
  toolRadius = 0,
): string[] {
  const m = project.manufacturing;
  const area = usefulWorkArea(m);
  const origin = workOrigin(m);
  const warnings: string[] = [];
  const
    minX = area.minX,
    minY = area.minY,
    maxX = area.maxX,
    maxY = area.maxY;
  if (
    m.stockConfigured &&
    analysis.segments.some((segment) => {
      const margin =
        Math.min(segment.from.z, segment.to.z) < 0 ? toolRadius : 0;
      return [segment.from, segment.to].some(
        (point) =>
          point.x < minX + margin ||
          point.x > maxX - margin ||
          point.y < minY + margin ||
          point.y > maxY - margin,
      );
    })
  )
    warnings.push("Trajectoire hors des dimensions de la plaque brute.");
  for (const zone of m.forbiddenZones)
    if (
      analysis.segments.some(
        (segment) =>
          Math.min(segment.from.z, segment.to.z) < 0 &&
          segmentTouchesRect(segment.from, segment.to, {
            x: zone.x - origin.x - toolRadius,
            y: zone.y - origin.y - toolRadius,
            width: zone.width + 2 * toolRadius,
            height: zone.height + 2 * toolRadius,
          }),
      )
    )
      warnings.push(`Trajectoire dans la zone interdite « ${zone.name} ».`);
  return warnings;
}

function pathLength(path: Path): number {
  let result = 0;
  for (let index = 0; index < path.length; index++) {
    const a = path[index],
      b = path[(index + 1) % path.length];
    result += Math.hypot(b.x - a.x, b.y - a.y);
  }
  return result;
}

function finishResult(
  project: Project,
  op: Operation,
  source: Layer,
  toolProfile: ToolProfile,
  toolpaths: Toolpath[],
  board: ReturnType<typeof parseLayer>,
  swept: ReturnType<typeof union>,
  preserved = board.copper,
  report: string[] = [],
): WorkshopResult {
  const tool = profileTool(toolProfile),
    machine = operationMachine(op),
    file = postProcess(toolpaths, {
      machine,
      tools: [tool],
      grouping: "per-step",
      projectName: `${project.name}-${op.name}`,
      doubleSided: op.side === "bottom",
      flipAxis: "x",
      date: "ALE PCB Studio",
    })[0],
    gcode = `(${PROGRAM_HEADER})\n${file.text}`,
    analysis = (() => {
      try {
        return analyzeGcode(gcode);
      } catch (error) {
        const line = /ligne (\d+)/.exec(
          error instanceof Error ? error.message : String(error),
        )?.[1];
        const sourceLine = line ? gcode.split(/\r?\n/)[Number(line) - 1] : "";
        throw new Error(
          `${error instanceof Error ? error.message : String(error)}${sourceLine ? ` — « ${sourceLine} »` : ""}`,
        );
      }
    })(),
    workspaceWarnings = validateWorkspace(
      project,
      analysis,
      tool.geometry.diameter / 2,
    ),
    bounds = board.bounds,
    boardArea = polygonSetArea(board.copper),
    removedArea = Math.max(0, boardArea - polygonSetArea(preserved));
  let length = 0,
    estimatedSeconds = 0,
    rapidSeconds = 0;
  for (const segment of analysis.segments) {
    const distance = Math.hypot(
        segment.to.x - segment.from.x,
        segment.to.y - segment.from.y,
        segment.to.z - segment.from.z,
      ),
      seconds = (distance / (segment.rapid ? 600 : segment.feed)) * 60;
    length += distance;
    estimatedSeconds += seconds;
    if (segment.rapid) rapidSeconds += seconds;
  }
  const warnings = [
    ...toolpaths.flatMap((path) => path.warnings),
    ...workspaceWarnings,
  ];
  return {
    operationId: op.id,
    operationKind: op.kind,
    programName: file.name,
    cam: {
      board: {
        name: source.name,
        copper: board.copper,
        drills: board.drills,
        bounds,
        pads: 0,
        tracks: board.strokes.length,
        area: boardArea,
      },
      tool: {
        angle: toolProfile.angle,
        tipDiameter: toolProfile.tipDiameter,
        depth: op.params.depth,
        passes: op.params.passes,
      },
      diameter: toolProfile.diameter,
      gcode,
      analysis,
      clearance: {
        checked: analysis.segments.filter(
          (segment) => !segment.rapid && Math.min(segment.from.z, segment.to.z) < 0,
        ).length,
        collisions: workspaceWarnings.length,
        minClearance: null,
        tolerance: 0.0001,
      },
      warnings,
      problems: [],
      exportAllowed: warnings.length === 0,
      elapsedMs: 0,
    },
    preserved,
    swept,
    removedArea,
    passes:
      op.kind === "cutout"
        ? depthLevels(op.params.depth, op.params.stepDown).length
        : op.params.passes,
    isolationWidth: toolProfile.diameter,
    length,
    estimatedSeconds,
    rapidSeconds,
    geometryReport: [
      `Face : ${op.side}`,
      `Transformation effective : ${op.side === "bottom" ? copperTransformLabel(project.manufacturing.bottomTransform) : "Aucune transformation — face F.Cu"}`,
      ...report,
    ],
  };
}

function calculateDrilling(
  project: Project,
  op: Operation,
  source: Layer,
  tool: ToolProfile,
): WorkshopResult {
  const centerCuttingEndMill =
    tool.kind === "endmill" && tool.centerCutting === true;
  if (
    source.kind !== "drill" ||
    (tool.kind !== "drill" && !centerCuttingEndMill)
  )
    throw new Error(
      "Une opération de perçage exige une couche Excellon et un foret, ou une fraise à coupe au centre explicitement sélectionnée.",
    );
  if (Math.abs(tool.diameter - op.params.targetDiameter) > 0.005)
    throw new Error("Le diamètre du foret ne correspond pas au groupe de trous.");
  if (
    op.params.depth + 0.0001 <
    project.manufacturing.stockThickness + op.params.martyrPenetration
  )
    throw new Error(
      "La profondeur de perçage ne traverse pas la plaque avec la pénétration de martyr demandée.",
    );
  const geometry = parseLayer(source),
    transform = operationTransform(project, op, source),
    holes = geometry.drills
      .filter(
        (hole) =>
          Math.abs(hole.diameter - op.params.targetDiameter) <= 0.005,
      )
      .map((hole) => ({ ...hole, ...transformPoint(hole, transform) }));
  if (!holes.length)
    throw new Error(
      `Aucun trou Excellon Ø${op.params.targetDiameter.toFixed(3)} mm.`,
    );
  const ordered = orderPoints(holes, { x: 0, y: 0 }),
    segments: ToolpathSegment[] = ordered.map((index) => {
      const hole = holes[index];
      const peckDepth = op.params.peckDepth;
      const levels =
        peckDepth > 0 && peckDepth < op.params.depth
          ? Array.from(
              { length: Math.ceil(op.params.depth / peckDepth) },
              (_, step) => Math.min(op.params.depth, peckDepth * (step + 1)),
            )
          : [op.params.depth];
      return {
        drill: {
          x: hole.x,
          y: hole.y,
          depth: op.params.depth,
          retract: op.params.safeZ,
          peck: 0,
          feed: op.params.feedZ,
        },
        moves: [
          { kind: "rapid", x: hole.x, y: hole.y, z: op.params.safeZ },
          { kind: "rapid", x: hole.x, y: hole.y, z: APPROACH_CLEARANCE },
          ...levels.flatMap((depth) => [
            {
              kind: "plunge" as const,
              x: hole.x,
              y: hole.y,
              z: -depth,
              feed: op.params.feedZ,
            },
            {
              kind: "retract" as const,
              x: hole.x,
              y: hole.y,
              z: APPROACH_CLEARANCE,
            },
          ]),
          { kind: "retract", x: hole.x, y: hole.y, z: op.params.safeZ },
        ],
      };
    }),
    tp: Toolpath = {
      stepId: op.id,
      stepName: op.name,
      stepKind: "drill",
      side: op.side,
      toolId: tool.id,
      segments,
      stats: {
        cutLength: 0,
        rapidLength: 0,
        plungeCount: holes.length,
        estimatedSeconds: 0,
      },
      warnings: [],
      problems: [],
    },
    swept = union(
      strokePaths(
        holes.map((hole) => [{ x: hole.x, y: hole.y }]),
        tool.diameter,
      ),
    );
  const transformedGeometry = {
    ...geometry,
    drills: holes,
    bounds: boundsOf(holes),
  };
  return finishResult(
    project,
    op,
    source,
    tool,
    [tp],
    transformedGeometry,
    swept,
    transformedGeometry.copper,
    [
      `${holes.length} trou(s) Ø${tool.diameter.toFixed(3)} mm`,
      `Profondeur ${op.params.depth.toFixed(3)} mm = plaque ${project.manufacturing.stockThickness.toFixed(3)} mm + martyr ${op.params.martyrPenetration.toFixed(3)} mm`,
      op.params.peckDepth > 0
        ? `Perçage par étapes de ${op.params.peckDepth.toFixed(3)} mm`
        : "Perçage direct sans étape intermédiaire",
      centerCuttingEndMill
        ? "Fraise à coupe au centre utilisée expérimentalement ; confirmation physique obligatoire."
        : "Foret PCB sélectionné.",
      "Mouvements G0/G1 explicites ; aucun cycle fixe G81/G83.",
    ],
  );
}

function closedOutlinePaths(layer: Layer): Path[] {
  const geometry = parseLayer(layer),
    remaining = geometry.strokes
      .filter((path) => path.length >= 2)
      .map((path) => [...path]),
    paths: Path[] = [],
    close = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y) < 0.01;
  while (remaining.length) {
    const path = remaining.shift()!;
    while (!close(path[0], path[path.length - 1])) {
      const index = remaining.findIndex(
        (candidate) =>
          close(path[path.length - 1], candidate[0]) ||
          close(path[path.length - 1], candidate[candidate.length - 1]),
      );
      if (index < 0) break;
      const candidate = remaining.splice(index, 1)[0];
      if (close(path[path.length - 1], candidate[candidate.length - 1]))
        candidate.reverse();
      path.push(...candidate.slice(1));
    }
    if (!close(path[0], path[path.length - 1]))
      throw new Error("Découpe refusée : chaque contour Edge.Cuts doit être fermé.");
    paths.push(path.slice(0, -1));
  }
  if (!paths.length)
    throw new Error("Découpe refusée : chaque contour Edge.Cuts doit être fermé.");
  return paths;
}

function calculateCutout(
  project: Project,
  op: Operation,
  source: Layer,
  tool: ToolProfile,
): WorkshopResult {
  if (source.kind !== "outline" || tool.kind !== "endmill")
    throw new Error("Une découpe exige un contour Edge.Cuts et une fraise cylindrique.");
  const rawPaths = closedOutlinePaths(source),
    transform = operationTransform(project, op, source),
    transformed = rawPaths.map((path) =>
      path.map((point) => transformPoint(point, transform)),
    ),
    shape = unionPaths(transformed, true),
    compensated = offset(shape, tool.diameter / 2),
    loops = rings(compensated).sort(
      (a, b) => Math.abs(pathArea(b)) - Math.abs(pathArea(a)),
    );
  if (!loops.length) throw new Error("La compensation de découpe ne produit aucun contour.");
  const selected = loops.filter((_, index) =>
      op.params.cutSide === "all"
        ? true
        : op.params.cutSide === "outer"
          ? index === 0
          : index > 0,
    ),
    depths = depthLevels(op.params.depth, op.params.stepDown),
    ctx = {
      safeZ: op.params.safeZ,
      approachZ: APPROACH_CLEARANCE,
      feedXY: op.params.feedXY,
      feedZ: op.params.feedZ,
    },
    segments = selected.map((path, index) => {
      const total = pathLength(path),
        lifts =
          op.params.cutSide !== "inner" && index === 0 && op.params.tabCount > 0
            ? Array.from({ length: op.params.tabCount }, (_, tab) => {
                const center = (total * (tab + 0.5)) / op.params.tabCount;
                return {
                  start: center - op.params.tabWidth / 2,
                  end: center + op.params.tabWidth / 2,
                };
              })
            : [];
      return closedLoopSegment(
        path,
        depths,
        ctx,
        lifts,
        -(project.manufacturing.stockThickness - op.params.tabHeight),
      );
    }),
    tp: Toolpath = {
      stepId: op.id,
      stepName: op.name,
      stepKind: "cutout",
      side: op.side,
      toolId: tool.id,
      segments,
      stats: {
        cutLength: 0,
        rapidLength: 0,
        plungeCount: selected.length,
        estimatedSeconds: 0,
      },
      warnings:
        op.params.depth < project.manufacturing.stockThickness
          ? ["Profondeur inférieure à l’épaisseur de la plaque brute."]
          : [],
      problems: [],
    },
    swept = union(strokePaths(selected, tool.diameter)),
    geometry = parseLayer(source);
  return finishResult(
    project,
    op,
    source,
    tool,
    [tp],
    geometry,
    swept,
    geometry.copper,
    [
    `${selected.length} contour(s) compensé(s) au rayon ${(
      tool.diameter / 2
    ).toFixed(3)} mm`,
    `${depths.length} passe(s) en profondeur`,
    `${op.params.tabCount} attache(s) de ${op.params.tabWidth.toFixed(2)} mm`,
    ],
  );
}

function calculateClearing(
  project: Project,
  op: Operation,
  source: Layer,
  tool: ToolProfile,
): WorkshopResult {
  if (
    (source.kind !== "top" && source.kind !== "bottom") ||
    tool.kind !== "endmill"
  )
    throw new Error("Le dégagement exige une couche cuivre et une fraise cylindrique.");
  const outline = project.layers.find((layer) => layer.kind === "outline");
  if (!outline) throw new Error("Le dégagement de cuivre exige un contour Edge.Cuts.");
  const transform = operationTransform(project, op, source),
    copperRaw = parseLayer(source),
    copper = copperRaw.copper.map((polygon) => ({
      outer: polygon.outer.map((point) => transformPoint(point, transform)),
      holes: polygon.holes.map((hole) =>
        hole.map((point) => transformPoint(point, transform)),
      ),
    })),
    boardPaths = closedOutlinePaths(outline).map((path) =>
      path.map((point) => transformPoint(point, transform)),
    ),
    board = unionPaths(boardPaths, true),
    protectedCopper = offset(copper, op.params.clearMargin),
    region = difference(board, protectedCopper);
  let current = offset(region, -tool.diameter / 2);
  const loops: Path[] = [];
  for (let pass = 0; current.length && pass < 250; pass++) {
    loops.push(...rings(current));
    current = offset(current, -op.params.stepOver);
  }
  if (!loops.length) throw new Error("Aucune zone de cuivre excédentaire accessible.");
  const transformedLoops = loops;
  const ctx = {
      safeZ: op.params.safeZ,
      approachZ: APPROACH_CLEARANCE,
      feedXY: op.params.feedXY,
      feedZ: op.params.feedZ,
    },
    segments = transformedLoops.map((path) =>
      closedLoopSegment(path, [-op.params.depth], ctx),
    ),
    tp: Toolpath = {
      stepId: op.id,
      stepName: op.name,
      stepKind: "clear",
      side: op.side,
      toolId: tool.id,
      segments,
      stats: {
        cutLength: 0,
        rapidLength: 0,
        plungeCount: segments.length,
        estimatedSeconds: 0,
      },
      warnings: [],
      problems: [],
    },
    swept = union(strokePaths(transformedLoops, tool.diameter)),
    collision = polygonSetArea(intersection(swept, copper)),
    warnings =
      collision > 0.0001
        ? [`Dégagement en collision avec ${collision.toFixed(6)} mm² de cuivre protégé.`]
        : [];
  tp.warnings.push(...warnings);
  const geometry = {
    ...copperRaw,
    copper,
    bounds: {
      minX: Math.min(...copper.flatMap((polygon) => polygon.outer.map((p) => p.x))),
      minY: Math.min(...copper.flatMap((polygon) => polygon.outer.map((p) => p.y))),
      maxX: Math.max(...copper.flatMap((polygon) => polygon.outer.map((p) => p.x))),
      maxY: Math.max(...copper.flatMap((polygon) => polygon.outer.map((p) => p.y))),
    },
  };
  return finishResult(
    project,
    op,
    source,
    tool,
    [tp],
    geometry,
    swept,
    difference(copper, swept),
    [
      `${loops.length} boucle(s) de dégagement`,
      `Marge cuivre protégée : ${op.params.clearMargin.toFixed(3)} mm`,
    ],
  );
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
  validateTool(tool);
  const p = validateParams(op.params);
  if (op.kind === "drill") return calculateDrilling(project, op, source, tool);
  if (op.kind === "cutout") return calculateCutout(project, op, source, tool);
  if (op.kind === "clear") return calculateClearing(project, op, source, tool);
  if (source.kind !== "top" && source.kind !== "bottom")
    throw new Error("L’isolation exige une couche F.Cu ou B.Cu.");
  if (tool.kind !== "vbit")
    throw new Error(
      "Outil enregistré, mais seuls les parcours avec pointe V sont qualifiés pour l’isolation.",
    );
  if (p.depth > 0.3)
    throw new Error("Profondeur d’isolation hors domaine 0,01–0,30 mm.");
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
    excludeOuterBoundary: true,
    machining: p,
    transform: operationTransform(project, op, source),
  });
  cam.gcode = `(${PROGRAM_HEADER})\n${productGcode(cam.gcode)}`;
  cam.analysis = analyzeGcode(cam.gcode);
  const workspaceWarnings = validateWorkspace(project, cam.analysis, diameter / 2);
  cam.warnings.push(...workspaceWarnings);
  if (workspaceWarnings.length) cam.exportAllowed = false;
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
    operationId: op.id,
    operationKind: op.kind,
    programName: `${project.name}-${op.name}.nc`,
    cam,
    preserved,
    swept,
    removedArea,
    passes,
    isolationWidth: diameter * (1 + 0.5 * (passes - 1)),
    length,
    estimatedSeconds,
    rapidSeconds,
    geometryReport: [
      `Face : ${op.side}`,
      `Transformation effective : ${op.side === "bottom" ? copperTransformLabel(project.manufacturing.bottomTransform) : "Aucune transformation — face F.Cu"}`,
      `Placement XY : ${project.manufacturing.placementX.toFixed(3)} / ${project.manufacturing.placementY.toFixed(3)} mm`,
      `Origine CNC : point source X${workOrigin(project.manufacturing).x.toFixed(3)} Y${workOrigin(project.manufacturing).y.toFixed(3)} mm`,
      `Largeur d’isolation : ${(
        diameter *
        (1 + 0.5 * (passes - 1))
      ).toFixed(4)} mm`,
    ],
  };
}

export function calculateManufacturingPackage(
  project: Project,
): ManufacturingPackage {
  if (!project.operations.length) throw new Error("Aucune opération à exporter.");
  const programs: ManufacturingProgram[] = project.operations.map(
    (operation, index) => {
      const result = calculateWorkshop(project, operation.id),
        tool = project.tools.find((candidate) => candidate.id === operation.toolId);
      if (!tool) throw new Error(`Outil absent pour « ${operation.name} ».`);
      const stem = operation.name
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-z0-9]+/gi, "-")
        .replace(/^-|-$/g, "")
        .toLowerCase();
      return {
        operationId: operation.id,
        operationName: operation.name,
        kind: operation.kind,
        side: operation.side,
        toolId: tool.id,
        toolName: tool.name,
        fileName: `${String(index + 1).padStart(2, "0")}-${stem}-T${index + 1}.nc`,
        gcode: result.cam.gcode,
        exportAllowed: result.cam.exportAllowed,
        pathCount:
          operation.kind === "drill"
            ? result.cam.board.drills.length
            : result.cam.analysis.segments.filter(
                (segment) =>
                  !segment.rapid &&
                  Math.min(segment.from.z, segment.to.z) < 0,
              ).length,
        estimatedSeconds: result.estimatedSeconds,
        parameters: [
          `profondeur ${operation.params.depth.toFixed(3)} mm`,
          `avance ${operation.params.feedXY} mm/min`,
          `plongée ${operation.params.feedZ} mm/min`,
          operation.kind === "cutout"
            ? `pas Z ${operation.params.stepDown.toFixed(3)} mm`
            : null,
          operation.kind === "drill" && operation.params.peckDepth > 0
            ? `étapes ${operation.params.peckDepth.toFixed(3)} mm`
            : null,
        ]
          .filter(Boolean)
          .join(" · "),
        toolKind: tool.kind,
        toolReference: tool.reference,
        experimentalTool:
          operation.kind === "drill" && tool.kind === "endmill",
        cutSide: operation.params.cutSide,
        targetDiameter: operation.params.targetDiameter,
        warnings: [
          ...result.cam.warnings,
          ...result.geometryReport,
        ],
      };
    },
  );
  const blocked = programs.filter((program) => !program.exportAllowed);
  if (blocked.length)
    throw new Error(
      `Export du lot bloqué : ${blocked.map((program) => program.operationName).join(", ")}.`,
    );
  const used = new Map<string, { name: string; diameter: number; kind: string }>();
  for (const operation of project.operations) {
    const tool = project.tools.find((candidate) => candidate.id === operation.toolId);
    if (tool)
      used.set(tool.id, {
        name: tool.name,
        diameter: tool.diameter,
        kind: tool.kind,
      });
  }
  const toolList = [
    "id;nom;type;diametre_mm",
    ...[...used].map(
      ([id, tool]) =>
        `${id};${tool.name};${tool.kind};${tool.diameter.toFixed(3)}`,
    ),
  ].join("\n");
  const report = [
    "# Rapport de fabrication ALE PCB Studio",
    "",
    `Projet : ${project.name}`,
    `Plaque brute : ${project.manufacturing.stockWidth} × ${project.manufacturing.stockHeight} × ${project.manufacturing.stockThickness} mm`,
    `Cuivre : ${project.manufacturing.copperThickness} mm`,
    `Origine CNC XY : point source X${workOrigin(project.manufacturing).x} Y${workOrigin(project.manufacturing).y}, Z0 au-dessus du cuivre`,
    `Transformation B.Cu configurée : ${copperTransformLabel(project.manufacturing.bottomTransform)}`,
    "",
    "## Ordre des opérations",
    ...programs.map(
      (program, index) =>
        `${index + 1}. ${program.operationName} — ${program.toolName} — ${program.fileName}`,
    ),
    "",
    "## Procédure manuelle obligatoire",
    "- Arrêter la broche avant chaque changement d’outil.",
    "- Charger l’outil indiqué par le fichier.",
    "- Refaire manuellement le référencement Z0 sur le dessus du cuivre.",
    "- Ne jamais modifier l’origine XY entre les fichiers d’une même face.",
    "- Pour B.Cu, appliquer uniquement la transformation documentée et contrôler l’orientation sur le coupon asymétrique.",
    "",
    "Contrôler visuellement les parcours, la fixation, les origines et les outils avant chaque opération.",
  ].join("\n");
  return { programs, report, toolList };
}
