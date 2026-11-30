import type { Point, Segment } from "../cam/contracts";
import type { ManufacturingSetup } from "../project/model";
import { usefulWorkArea, workOrigin } from "../project/transforms";
import { planProbeGrid, type ProbeSettings } from "./planning";

type Edge = [Point, Point];
function pointDistance(p: Point, [a, b]: Edge) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}

function edgeDistance([a, b]: Edge, [c, d]: Edge) {
  const cross = (p: Point, q: Point, r: Point) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  const intersects = cross(a, b, c) * cross(a, b, d) <= 0 && cross(c, d, a) * cross(c, d, b) <= 0 &&
    Math.max(a.x, b.x) >= Math.min(c.x, d.x) && Math.max(c.x, d.x) >= Math.min(a.x, b.x) &&
    Math.max(a.y, b.y) >= Math.min(c.y, d.y) && Math.max(c.y, d.y) >= Math.min(a.y, b.y);
  return intersects ? 0 : Math.min(pointDistance(a, [c, d]), pointDistance(b, [c, d]), pointDistance(c, [a, b]), pointDistance(d, [a, b]));
}

/** Checks the whole XY move, including travel between two otherwise valid points. */
export function probeMoveBlocker(
  from: Point,
  to: Point,
  manufacturing: ManufacturingSetup,
  _designOutline?: Point[][],
  radius = 0,
): string | null {
  const area = usefulWorkArea(manufacturing);
  if (!manufacturing.stockConfigured) return "Dimensions physiques de la plaque non renseignées";
  if ([from, to].some((p) => p.x < area.minX + radius - 1e-6 || p.x > area.maxX - radius + 1e-6 ||
    p.y < area.minY + radius - 1e-6 || p.y > area.maxY - radius + 1e-6))
    return "Marge réservée aux fixations sur les bords de la plaque";
  // Edge.Cuts describes the design, not the stock or the actual clamp positions.
  return probeTravelBlocker(from, to, manufacturing, radius);
}

/** XY transit after a confirmed Z lift. Borders forbid probing, not travel above the board.
 * Explicit clamps remain obstacles because their height is not described by the project.
 */
export function probeTravelBlocker(
  from: Point, to: Point, manufacturing: ManufacturingSetup, radius = 0,
): string | null {
  const origin = workOrigin(manufacturing);
  for (const zone of manufacturing.forbiddenZones) {
    const x = zone.x - origin.x - radius, y = zone.y - origin.y - radius;
    const right = x + zone.width + 2 * radius, top = y + zone.height + 2 * radius;
    const contains = (p: Point) => p.x >= x && p.x <= right && p.y >= y && p.y <= top;
    const edges: Edge[] = [
      [{ x, y }, { x: right, y }], [{ x: right, y }, { x: right, y: top }],
      [{ x: right, y: top }, { x, y: top }], [{ x, y: top }, { x, y }],
    ];
    if ([from, to].some(contains) || edges.some((edge) => edgeDistance([from, to], edge) < 1e-9))
      return `Fixation « ${zone.name} »`;
  }
  return null;
}

export function planMachiningProbeGrid(
  segments: Segment[],
  manufacturing: ManufacturingSetup,
  spacing: number,
  settings: ProbeSettings,
  outline?: Point[][],
  radius = 0,
) {
  const points = segments.filter((s) => !s.rapid && Math.min(s.from.z, s.to.z) < 0)
    .flatMap((s) => [s.from, s.to]);
  if (!points.length) throw new Error("Aucune trajectoire de gravure à mesurer");
  const area = {
    minX: Math.min(...points.map((p) => p.x)), maxX: Math.max(...points.map((p) => p.x)),
    minY: Math.min(...points.map((p) => p.y)), maxY: Math.max(...points.map((p) => p.y)),
  };
  // A line still requires two rows/columns for bilinear interpolation.
  if (area.maxX - area.minX < 0.5) { area.minX -= 0.25; area.maxX += 0.25; }
  if (area.maxY - area.minY < 0.5) { area.minY -= 0.25; area.maxY += 0.25; }
  const plan = planProbeGrid(area, spacing, [], settings);
  plan.points = plan.points.map((point, index) => ({
    ...point,
    blockedBy: probeMoveBlocker(index ? plan.points[index - 1] : point, point, manufacturing, outline, radius),
  }));
  plan.blockedCount = plan.points.filter((p) => p.blockedBy !== null).length;
  plan.measurableCount = plan.points.length - plan.blockedCount;
  return plan;
}
