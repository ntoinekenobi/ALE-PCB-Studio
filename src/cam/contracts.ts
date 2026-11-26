/** ALE boundary: serializable data only; no vendor classes, UI, Node or hardware. */
export interface Point { x: number; y: number }
export interface Point3 extends Point { z: number }
export interface CopperPolygon { outer: Point[]; holes: Point[][] }
export interface Bounds { minX: number; minY: number; maxX: number; maxY: number }
export interface Drill extends Point { diameter: number; plated: boolean }
export interface SourceFile { name: string; text: string }
export interface Board {
  name: string
  copper: CopperPolygon[]
  drills: Drill[]
  bounds: Bounds
  pads: number
  tracks: number
  area: number
}
export interface VBit { angle: number; tipDiameter: number; depth: number; passes: number }
export interface Segment { from: Point3; to: Point3; rapid: boolean; line: number; feed: number }
export interface Analysis { segments: Segment[]; lines: number; minZ: number; maxZ: number; cutLength: number }
export interface ClearanceReport { checked: number; collisions: number; minClearance: number | null; tolerance: number }
export interface CamResult {
  board: Board
  tool: VBit
  diameter: number
  gcode: string
  analysis: Analysis
  clearance: ClearanceReport
  warnings: string[]
  problems: { x: number; y: number; gap?: number; needed?: number }[]
  exportAllowed: boolean
  elapsedMs: number
}
export interface CamRequest {
  id: number
  gerber: SourceFile
  drills: SourceFile[]
  tool: VBit
  sourceCoordinates?: boolean
  /** Ignore only closed isolation loops surrounding nearly the whole copper layer. */
  excludeOuterBoundary?: boolean
  machining?: {feedXY:number;feedZ:number;spindle:number;safeZ:number}
  transform?: { mirrorX: boolean; mirrorY: boolean; axisX: number; axisY: number; offsetX: number; offsetY: number }
}
export type CamResponse = { id: number; result: CamResult } | { id: number; error: string }
export const DEFAULT_TOOL: VBit = { angle: 30, tipDiameter: 0.1, depth: 0.1, passes: 1 }
export const DISCLAIMER = 'ALP-0B SIMULATION ONLY - NOT VALIDATED FOR HARDWARE'
