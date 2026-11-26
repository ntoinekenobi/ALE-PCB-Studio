import { describe, expect, it } from 'vitest'
import { Clipper64, ClipType, FillRule, type Paths64 } from 'clipper2-ts'
import { calculate, makeVBit, parseCopper, parseDrill, LIMITS } from '../src/cam/tracemill-adapter'
import { DEFAULT_TOOL, DISCLAIMER } from '../src/cam/contracts'
import { effectiveCutWidth } from '../src/vendor/tracemill/tools/geometry'
import { difference, intersection, offset, polygonSetArea, polygonSetBBox, rectPath, union, unionPaths } from '../src/vendor/tracemill/geometry'
import { sampleHeight, buildHeightMap } from '../src/vendor/tracemill/heightmap/grid'
import { compensateSynthetic, sampleSynthetic, SYNTHETIC_SOURCE } from '../src/cam/synthetic-height'
import type { HeightMap } from '../src/vendor/tracemill/model/types'
import { analyzeGcode } from '../src/verification/gcode'
import { checkClearance, insideCopper, segmentDistance } from '../src/verification/clearance'
import { fixtures, file, input } from './corpus'

const square=(x:number,y:number,w:number)=>[{outer:rectPath(x+w/2,y+w/2,w,w),holes:[]}]
const round=(n:number)=>Math.round(n*1e5)/1e5

describe('Imports et chaîne CAM hors Electron',()=>{
  for(const fixture of fixtures) it(fixture.name,()=>{
    expect(typeof window).toBe('undefined')
    const source=input(fixture),parsed=parseCopper(source.gerber)
    const b=polygonSetBBox(parsed.geometry)
    const measured=[b.minX,b.minY,b.maxX,b.maxY]
    measured.forEach((v,i)=>expect(Math.abs(v-fixture.bounds[i])).toBeLessThanOrEqual(0.005))
    if('area' in fixture) expect(polygonSetArea(parsed.geometry)).toBeCloseTo(fixture.area!,5)
    const result=calculate({...source,tool:DEFAULT_TOOL})
    expect(result.board.drills).toHaveLength(fixture.holes)
    expect(result.analysis.segments.length).toBeGreaterThan(5)
    expect(result.clearance.checked).toBeGreaterThan(0)
    expect(result.clearance.collisions).toBe(0)
    expect(result.exportAllowed).toBe(true)
    expect(result.analysis.minZ).toBe(-DEFAULT_TOOL.depth)
    expect(result.gcode).toContain(DISCLAIMER)
    expect(result.gcode).not.toMatch(/\bG(?:81|83|38\.2|10)\b|\bM6\b|\$[A-Z0-9]/)
    expect(calculate({...source,tool:DEFAULT_TOOL}).gcode).toBe(result.gcode)
  })
  it('PTH/NPTH et diamètres conservés',()=>{
    const p=parseDrill(file('mixed-PTH.drl')).drills!.holes
    const n=parseDrill(file('mixed-NPTH.drl')).drills!.holes
    expect(p.map(h=>[h.x,h.y,h.diameter,h.plated])).toEqual([[5,5,0.8,true],[15,5,0.8,true]])
    expect(n.map(h=>[h.x,h.y,h.diameter,h.plated])).toEqual([[5,15,2,false],[15,15,2,false]])
  })
  it('conversion indépendante pouces vers millimètres, Gerber et Excellon',()=>{
    const p=parseCopper({name:'inch.gbr',text:'%FSLAX24Y24*%\n%MOIN*%\n%ADD10R,0.1X0.2*%\nD10*\nX010000Y020000D03*\nM02*'})
    const b=polygonSetBBox(p.geometry)
    expect(b.minX).toBeCloseTo(24.13,6)
    expect(b.maxX).toBeCloseTo(26.67,6)
    expect(b.minY).toBeCloseTo(48.26,6)
    expect(b.maxY).toBeCloseTo(53.34,6)
    const d=parseDrill({name:'inch-PTH.drl',text:'M48\n;FILE_FORMAT=2:4\n;TYPE=PLATED\nINCH,TZ\nT01C0.0315\n%\nT01\nX010000Y020000\nM30'}).drills!.holes[0]
    expect(d.x).toBeCloseTo(25.4,8);expect(d.y).toBeCloseTo(50.8,8)
    expect(d.diameter).toBeCloseTo(0.8001,8)
  })
  it('plan de masse, trou et îlot imbriqué préservés',()=>{
    const p=parseCopper(file('ground-plane.gbr')).geometry
    expect(p).toHaveLength(2)
    expect(p.reduce((n,p)=>n+p.holes.length,0)).toBe(1)
    for(const [point,expected] of [[{x:3,y:3},true],[{x:9,y:8},false],[{x:12,y:11},true]] as const)
      expect(p.some(poly=>insideCopper(point,poly))).toBe(expected)
  })
  it('retire le pourtour extérieur du plan de masse sans retirer ses isolations internes',()=>{
    const request={gerber:file('ground-plane.gbr'),drills:[],tool:DEFAULT_TOOL,sourceCoordinates:true},
      complete=calculate(request),filtered=calculate({...request,excludeOuterBoundary:true}),
      cutBounds=(result:typeof complete)=>{
        const points=result.analysis.segments.filter(segment=>!segment.rapid&&Math.min(segment.from.z,segment.to.z)<0).flatMap(segment=>[segment.from,segment.to])
        return {minX:Math.min(...points.map(point=>point.x)),maxX:Math.max(...points.map(point=>point.x)),minY:Math.min(...points.map(point=>point.y)),maxY:Math.max(...points.map(point=>point.y)),count:points.length}
      },before=cutBounds(complete),after=cutBounds(filtered)
    expect(after.count).toBeGreaterThan(0)
    expect(after.count).toBeLessThan(before.count)
    expect(after.minX).toBeGreaterThan(before.minX)
    expect(after.maxX).toBeLessThan(before.maxX)
    expect(after.minY).toBeGreaterThan(before.minY)
    expect(after.maxY).toBeLessThan(before.maxY)
  })
  it('intervalle trop étroit : diagnostic et export verrouillé',()=>{
    const r=calculate({gerber:file('narrow-gap.gbr'),drills:[],tool:DEFAULT_TOOL})
    expect(r.problems.length).toBeGreaterThan(0)
    expect(r.exportAllowed).toBe(false)
    expect(r.clearance.collisions).toBe(0)
  })
  it('trois passes d’isolation conservent le cuivre',()=>{
    const r=calculate({...input(fixtures[0]),tool:{...DEFAULT_TOOL,passes:3}})
    expect(r.clearance.collisions).toBe(0)
    expect(r.exportAllowed).toBe(true)
  })
  it('macro, arc et oblong effectivement lus',()=>{
    const p=parseCopper(file('complex-shapes.gbr'))
    expect(p.objects.some(o=>o.kind==='arc')).toBe(true)
    expect(p.objects.filter(o=>o.kind==='flash')).toHaveLength(3)
  })
  it('refus des imports ambigus, tronqués et excessifs',()=>{
    const f=file('through-hole.gbr')
    expect(()=>parseCopper({...f,text:f.text.replace('%MOMM*%','')})).toThrow(/unités/)
    expect(()=>parseCopper({...f,text:f.text.replace('M02*','G99*\nM02*')})).toThrow(/bloqué/)
    expect(()=>parseCopper({...f,text:f.text.replace('M02*','')})).toThrow(/bloqué/)
    expect(()=>parseCopper({...f,text:f.text.replace('M02*','%SRX999999Y999999I1J1*%\nM02*')})).toThrow(/Step/)
    expect(()=>parseCopper({name:'huge',text:'A'.repeat(LIMITS.fileBytes+1)})).toThrow(/1 Mo/)
    const d=file('mixed-PTH.drl')
    expect(()=>parseDrill({...d,text:d.text.replace('METRIC,TZ','')})).toThrow(/unités/)
    expect(()=>parseDrill({...d,text:d.text.replace(';FILE_FORMAT=3:3','').replaceAll('X5.000Y5.000','X5000Y5000').replaceAll('X15.000Y5.000','X15000Y5000')})).toThrow(/format/)
  })
})

describe('Pointe V : oracle trigonométrique indépendant',()=>{
  it.each([15,30,60,90,120])('angle total %s degrés',(angle)=>{
    const v={...DEFAULT_TOOL,angle},t=makeVBit(v)
    expect(effectiveCutWidth(t,v.depth)).toBeCloseTo(v.tipDiameter+2*v.depth*Math.tan(angle*Math.PI/360),10)
    expect(effectiveCutWidth(t,0)).toBe(v.tipDiameter)
    expect(effectiveCutWidth(t,0.2)).toBeGreaterThan(effectiveCutWidth(t,0.1))
  })
  it('valeur analytique 30 degrés et domaines invalides',()=>{
    expect(effectiveCutWidth(makeVBit(DEFAULT_TOOL),0.1)).toBeCloseTo(0.153589838486,10)
    for(const v of [{angle:0},{angle:180},{depth:-1},{tipDiameter:NaN},{passes:1.5}]) expect(()=>makeVBit({...DEFAULT_TOOL,...v})).toThrow()
  })
})

describe('Clipper2 : dimensions, topologie et précision',()=>{
  it('booléens via API directe, aires analytiques 100/25/175',()=>{
    const a=rectPath(5,5,10,10),b=rectPath(10,10,10,10)
    for(const [type,area] of [[ClipType.Union,175],[ClipType.Intersection,25],[ClipType.Difference,75],[ClipType.Xor,150]] as const){
      const c=new Clipper64();c.addSubject([a]);c.addClip([b]);const out:Paths64=[]
      c.execute(type,FillRule.NonZero,out)
      const measured=out.reduce((sum,path)=>sum+path.reduce((s,p,i)=>{const q=path[(i+1)%path.length];return s+(p.x*q.y-q.x*p.y)/2},0),0)
      expect(measured).toBe(area)
    }
  })
  it('offset carré +0,25 puis retrait, dimensions et aire',()=>{
    const grown=offset(square(0,0,10),0.25,'miter')
    expect(polygonSetBBox(grown)).toEqual({minX:-0.25,minY:-0.25,maxX:10.25,maxY:10.25})
    expect(polygonSetArea(grown)).toBeCloseTo(110.25,8)
    expect(polygonSetArea(offset(grown,-0.25,'miter'))).toBeCloseTo(100,8)
  })
  it('polygones imbriqués, anneau et îlot',()=>{
    const g=union(difference(square(0,0,20),square(5,5,10)),square(8,8,4))
    expect(polygonSetArea(g)).toBe(316)
    expect(g.length).toBe(2)
    expect(g.reduce((n,p)=>n+p.holes.length,0)).toBe(1)
    expect(polygonSetArea(intersection(g,square(6,6,1)))).toBe(0)
  })
  it('angle aigu et petite piste, aucune coordonnée non finie',()=>{
    const acute=unionPaths([[{x:0,y:0},{x:10,y:0},{x:0.01,y:0.02}]])
    const grown=offset(acute,0.1)
    expect(polygonSetArea(grown)).toBeGreaterThan(polygonSetArea(acute))
    expect(grown.flatMap(p=>p.outer).every(p=>Number.isFinite(p.x)&&Number.isFinite(p.y))).toBe(true)
    const trace=[{outer:rectPath(5,0.05,10,0.1),holes:[]}]
    expect(polygonSetArea(union(trace))).toBeCloseTo(1,6)
  })
  it('translation dans le domaine ±1000 mm',()=>{
    for(const base of [-999,-100,0,100,999]){
      const b=polygonSetBBox(union(square(base,base,0.1)))
      expect(round(b.maxX-b.minX)).toBe(0.1)
      expect(round(b.maxY-b.minY)).toBe(0.1)
    }
  })
  it('caractérise la résolution 0,0001 mm et la perte sous-grille',()=>{
    const tiny=(w:number)=>[{outer:rectPath(5,w/2,10,w),holes:[]}]
    expect(polygonSetArea(union(tiny(0.00004)))).toBe(0)
    expect(polygonSetArea(union(tiny(0.0001)))).toBeCloseTo(0.001,8)
  })
})

export function syntheticMap():HeightMap {
  return { source:SYNTHETIC_SOURCE,config:{minX:0,minY:0,maxX:40,maxY:40,countX:3,countY:3,probeFeed:0,probeDepth:0,clearanceZ:0},
    z:[0,20,40].flatMap(y=>[0,20,40].map(x=>0.001*x+0.002*y+0.00001*x*y)) }
}
describe('Compensation de planéité uniquement synthétique',()=>{
  it('interpolation bilinéaire selon une formule indépendante',()=>{
    const m=syntheticMap()
    for(const [x,y] of [[0,0],[40,40],[10,13],[23,7],[20,20]]) expect(sampleSynthetic(m,x,y)).toBeCloseTo(0.001*x+0.002*y+0.00001*x*y,12)
  })
  it('caractérise le clamp amont, refuse hors-grille côté ALE',()=>{
    const m=syntheticMap()
    expect(sampleHeight(m,45,40)).toBe(sampleHeight(m,40,40))
    expect(()=>sampleSynthetic(m,45,40)).toThrow(/Hors grille/)
  })
  it('caractérise le remplissage amont, rejette cartes incomplètes/réelles',()=>{
    const m=syntheticMap()
    const raw=buildHeightMap([{x:0,y:0,z:0},{x:40,y:40,z:0.1}],m.config)
    expect(raw.z.every(Number.isFinite)).toBe(true)
    expect(()=>sampleSynthetic({...m,z:[0,NaN]},0,0)).toThrow(/incomplète/)
    expect(()=>sampleSynthetic({...m,source:'real-probe'},0,0)).toThrow(/synthétiques/)
  })
  it('G-Code compensé relu : endpoints et erreur entre endpoints',()=>{
    const r=calculate({...input(fixtures[0]),tool:DEFAULT_TOOL}),m=syntheticMap()
    const out=compensateSynthetic(r.gcode,m),parsed=analyzeGcode(out)
    expect(parsed.segments.length).toBeGreaterThan(r.analysis.segments.length)
    let checked=0,maxError=0
    for(const s of parsed.segments){
      if(s.rapid||s.from.x===s.to.x&&s.from.y===s.to.y||s.to.z>0.2) continue
      expect(s.to.z).toBeCloseTo(-0.1+sampleSynthetic(m,s.to.x,s.to.y),3)
      const mid={x:(s.from.x+s.to.x)/2,y:(s.from.y+s.to.y)/2}
      maxError=Math.max(maxError,Math.abs((s.from.z+s.to.z)/2-(-0.1+sampleSynthetic(m,mid.x,mid.y))))
      checked++
    }
    expect(checked).toBeGreaterThan(0)
    expect(maxError).toBeLessThan(0.002)
    expect(out).toContain('SYNTHETIC HEIGHT MAP ONLY')
  })
})

describe('Analyseur et contrôles indépendants : tests de mutation',()=>{
  it.each(['G10 L20 P1 X0','G81 X0 Y0 Z-1','G38.2 Z-1 F10','M6','G91','G20','G28','$100=250','G1 XNaN'])('rejette %s',bad=>{
    const r=calculate({...input(fixtures[1]),tool:DEFAULT_TOOL})
    expect(()=>analyzeGcode(r.gcode.replace('M30',bad+'\nM30'))).toThrow()
  })
  it('détecte un segment traversant et un outil trop proche',()=>{
    const copper=square(0,0,10)
    const segment={from:{x:-1,y:5,z:-0.1},to:{x:11,y:5,z:-0.1},rapid:false,line:1,feed:100}
    expect(checkClearance([segment],copper,0.1).collisions).toBe(1)
    expect(checkClearance([{...segment,from:{x:0,y:-0.05,z:-0.1},to:{x:10,y:-0.05,z:-0.1}}],copper,0.1).collisions).toBe(1)
    expect(segmentDistance({x:0,y:0},{x:1,y:1},{x:0,y:1},{x:1,y:0})).toBe(0)
  })
  it('refuse absence de modes, rapide bas et fin broche active',()=>{
    const r=calculate({...input(fixtures[0]),tool:DEFAULT_TOOL})
    expect(()=>analyzeGcode(r.gcode.replace('G21',''))).toThrow(/modes/)
    expect(()=>analyzeGcode(r.gcode.replace('M30','G0 Z-0.1\nM30'))).toThrow(/rapide/)
    expect(()=>analyzeGcode(r.gcode.replace('M30','M3 S10000\nM30'))).toThrow(/broche/)
  })
})
