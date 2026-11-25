import type { WorkshopResult } from "./model";
export function simulationPosition(result: WorkshopResult, progress: number) {
  if (progress >= 1) {
    const last = result.cam.analysis.segments.at(-1);
    return last ? { ...last.to, rapid: last.rapid } : null;
  }
  let remaining = Math.max(0, Math.min(1, progress)) * result.estimatedSeconds;
  const segments = result.cam.analysis.segments;
  for (let i = 0; i < segments.length; i++) {
    const s = segments[i],
      length = Math.hypot(
        s.to.x - s.from.x,
        s.to.y - s.from.y,
        s.to.z - s.from.z,
      ),
      seconds = (length / (s.rapid ? 600 : s.feed)) * 60;
    if (remaining <= seconds || i === segments.length - 1) {
      const f = seconds === 0 ? 1 : Math.min(1, remaining / seconds);
      return {
        x: s.from.x + (s.to.x - s.from.x) * f,
        y: s.from.y + (s.to.y - s.from.y) * f,
        z: s.from.z + (s.to.z - s.from.z) * f,
        rapid: s.rapid,
      };
    }
    remaining -= seconds;
  }
  return null;
}
