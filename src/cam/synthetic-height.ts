/** Qualification-only access to upstream height compensation. No probe, real map or IO API. */
import { sampleHeight } from '../vendor/tracemill/heightmap/grid'
import { applyHeightMap } from '../vendor/tracemill/heightmap/apply'
import type { HeightMap } from '../vendor/tracemill/model/types'
import { analyzeGcode } from '../verification/gcode'

export const SYNTHETIC_SOURCE='ALE-ALP0B-SYNTHETIC'
export function validateSyntheticMap(map:HeightMap):void {
  const c=map.config
  if(map.source!==SYNTHETIC_SOURCE || map.mach3Vars!==undefined) throw new Error('Seules les cartes synthétiques ALP-0B sont autorisées')
  if(![c.minX,c.maxX,c.minY,c.maxY,c.countX,c.countY].every(Number.isFinite)||c.maxX<=c.minX||c.maxY<=c.minY||!Number.isInteger(c.countX)||!Number.isInteger(c.countY)||c.countX<2||c.countY<2||c.countX*c.countY>10000) throw new Error('Grille invalide')
  if(c.cells || map.z.length!==c.countX*c.countY || !map.z.every(z=>Number.isFinite(z)&&Math.abs(z)<=0.2)) throw new Error('Carte incomplète ou hors domaine ±0,2 mm')
}
export function sampleSynthetic(map:HeightMap,x:number,y:number):number {
  validateSyntheticMap(map)
  const c=map.config
  if(![x,y].every(Number.isFinite)||x<c.minX||x>c.maxX||y<c.minY||y>c.maxY) throw new Error('Hors grille : extrapolation interdite')
  return sampleHeight(map,x,y)
}
export function compensateSynthetic(gcode:string,map:HeightMap,maxSegmentLength=0.25):string {
  validateSyntheticMap(map)
  if(!Number.isFinite(maxSegmentLength)||maxSegmentLength<0.05||maxSegmentLength>1) throw new Error('Segmentation invalide')
  const analysis=analyzeGcode(gcode)
  for(const s of analysis.segments) for(const p of [s.from,s.to]) sampleSynthetic(map,p.x,p.y)
  const result='(SYNTHETIC HEIGHT MAP ONLY - NOT VALIDATED FOR HARDWARE)\n'+applyHeightMap(gcode,map,{maxSegmentLength,onlyBelowZ:0.3})
  analyzeGcode(result)
  return result
}
