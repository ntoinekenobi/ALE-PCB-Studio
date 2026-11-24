/** Independent analytical point/segment checks, no CAM/Clipper calls. O(moves × nearby edges).
 * Checks the entire rounded segment and tool radius, including plunges, against polygonal copper.
 * This does not prove original Gerber semantics or electrical connectivity.
 */
import type { CopperPolygon, Point, Segment, ClearanceReport } from '../cam/contracts'

export function insideRing(p: Point, ring: Point[]): boolean {
  let inside = false
  for (let i=0,j=ring.length-1;i<ring.length;j=i++) {
    const a=ring[i],b=ring[j]
    if ((a.y>p.y)!==(b.y>p.y) && p.x<(b.x-a.x)*(p.y-a.y)/(b.y-a.y)+a.x) inside=!inside
  }
  return inside
}
export function insideCopper(p: Point, poly: CopperPolygon): boolean {
  return insideRing(p,poly.outer) && !poly.holes.some(h=>insideRing(p,h))
}
export function pointSegmentDistance(p:Point,a:Point,b:Point):number {
  const dx=b.x-a.x,dy=b.y-a.y,l=dx*dx+dy*dy
  const t=l===0?0:Math.max(0,Math.min(1,((p.x-a.x)*dx+(p.y-a.y)*dy)/l))
  return Math.hypot(p.x-a.x-t*dx,p.y-a.y-t*dy)
}
export function segmentDistance(a:Point,b:Point,c:Point,d:Point):number {
  const cross=(p:Point,q:Point,r:Point)=>(q.x-p.x)*(r.y-p.y)-(q.y-p.y)*(r.x-p.x)
  const o1=cross(a,b,c),o2=cross(a,b,d),o3=cross(c,d,a),o4=cross(c,d,b)
  if (((o1<0&&o2>0)||(o1>0&&o2<0)) && ((o3<0&&o4>0)||(o3>0&&o4<0))) return 0
  return Math.min(pointSegmentDistance(a,c,d),pointSegmentDistance(b,c,d),pointSegmentDistance(c,a,b),pointSegmentDistance(d,a,b))
}
export function checkClearance(segments:Segment[], copper:CopperPolygon[], radius:number, tolerance=0.00015):ClearanceReport {
  if (!Number.isFinite(radius)||radius<=0) throw new Error('Rayon invalide')
  const polys=copper.map(poly=>({poly,bounds:{
    minX:Math.min(...poly.outer.map(p=>p.x)),maxX:Math.max(...poly.outer.map(p=>p.x)),
    minY:Math.min(...poly.outer.map(p=>p.y)),maxY:Math.max(...poly.outer.map(p=>p.y)),
  }}))
  let checked=0,collisions=0,minClearance=Infinity
  for (const s of segments) {
    if (s.rapid || Math.min(s.from.z,s.to.z)>=0) continue
    checked++
    let hit=false
    const a=s.from,b=s.to
    for (const {poly,bounds:q} of polys) {
      // Broad phase includes 0.1 mm of measurement margin beyond the radius.
      const r=radius+0.1
      if (Math.max(a.x,b.x)+r<q.minX||Math.min(a.x,b.x)-r>q.maxX||Math.max(a.y,b.y)+r<q.minY||Math.min(a.y,b.y)-r>q.maxY) continue
      if ([a,b,{x:(a.x+b.x)/2,y:(a.y+b.y)/2}].some(p=>insideCopper(p,poly))) hit=true
      for (const ring of [poly.outer,...poly.holes]) {
        for(let i=0;i<ring.length;i++) {
          const distance=segmentDistance(a,b,ring[i],ring[(i+1)%ring.length])
          minClearance=Math.min(minClearance,distance-radius)
          if(distance<radius-tolerance) hit=true
        }
      }
    }
    if(hit) collisions++
  }
  return {checked,collisions,minClearance:Number.isFinite(minClearance)?minClearance:null,tolerance}
}
