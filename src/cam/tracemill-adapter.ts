import { parseGerberText } from '../vendor/tracemill/gerber/parser'
import { parseExcellon } from '../vendor/tracemill/excellon'
import { polygonSetArea, polygonSetBBox, transformPolygonSet } from '../vendor/tracemill/geometry'
import { makeContext } from '../vendor/tracemill/toolpath/context'
import { generateIsolation } from '../vendor/tracemill/toolpath/isolate'
import { effectiveCutWidth } from '../vendor/tracemill/tools/geometry'
import { postProcess } from '../vendor/tracemill/post/postProcess'
import type { CamStep, ImportedLayer, MachineProfile, Material, ParsedLayer, Tool, Toolpath } from '../vendor/tracemill/model/types'
import { analyzeGcode } from '../verification/gcode'
import { checkClearance } from '../verification/clearance'
import { DISCLAIMER, type Board, type CamRequest, type CamResult, type SourceFile, type VBit } from './contracts'

export const LIMITS = { fileBytes: 1_000_000, commands: 30_000, vertices: 100_000, extentMm: 200, coordinateMm: 1000 }
export const COPPER_MARGIN = 0.015 // numerical clearance only, NOT a physical qualification margin

function sourceGuard(file: SourceFile): void {
  if (!file.text.trim()) throw new Error(`${file.name} : fichier vide`)
  if (new TextEncoder().encode(file.text).length > LIMITS.fileBytes) throw new Error('Fichier supérieur à 1 Mo : hors périmètre ALP-0B')
  if (file.text.split(/[\n*]/).length > LIMITS.commands) throw new Error('Trop de commandes dans le fichier')
  // Reject unbounded expansion before entering the upstream parser.
  if (/%SR[^*]*[XYIJ]/i.test(file.text)) throw new Error('Step-and-repeat non qualifié dans ce prototype')
}
function parsedGuard(parsed: ParsedLayer, name: string): void {
  if (parsed.warnings.length) throw new Error(`${name} : import bloqué — ${parsed.warnings.join(' ; ')}`)
  const points = parsed.geometry.flatMap(p=>[p.outer,...p.holes]).flat()
  if (points.length > LIMITS.vertices) throw new Error('Géométrie trop complexe')
  for (const p of [...points,...(parsed.drills?.holes??[])]) {
    if (![p.x,p.y].every(n=>Number.isFinite(n)&&Math.abs(n)<=LIMITS.coordinateMm)) throw new Error('Coordonnée hors domaine numérique ±1000 mm')
  }
}
export function parseCopper(file: SourceFile): ParsedLayer {
  sourceGuard(file)
  if (!/%MO(?:MM|IN)\*%/i.test(file.text) || !/%FS[LT]AX\d\dY\d\d\*%/i.test(file.text)) throw new Error('Gerber : unités et format absolu explicites requis')
  const parsed = parseGerberText(file.text,{ fileName: file.name })
  parsedGuard(parsed,file.name)
  if (!parsed.geometry.length) throw new Error('Aucun cuivre exploitable dans ce Gerber')
  const b=polygonSetBBox(parsed.geometry)
  if (!(b.maxX>b.minX&&b.maxY>b.minY)||Math.max(b.maxX-b.minX,b.maxY-b.minY)>LIMITS.extentMm) throw new Error('Dimensions hors domaine ALP-0B (200 mm maximum)')
  return parsed
}
export function parseDrill(file: SourceFile): ParsedLayer {
  sourceGuard(file)
  if (!/^\s*(METRIC|INCH)/im.test(file.text)) throw new Error('Excellon : unités explicites requises')
  // An explicit format is required even for decimal input, avoiding fallback ambiguities.
  if (!/FILE_FORMAT\s*=\s*\d:\d|FORMAT=\{\d:\d|(?:METRIC|INCH),[LT]Z,0+\.0+/i.test(file.text)) throw new Error('Excellon : format de coordonnées explicite requis')
  const parsed=parseExcellon(file.text,{fileName:file.name})
  parsedGuard(parsed,file.name)
  if (parsed.drills?.slots.length) throw new Error('Rainures Excellon non qualifiées pour ALP-0B')
  if (!parsed.drills?.holes.length) throw new Error('Aucun trou dans le fichier Excellon')
  return parsed
}
export function makeVBit(v: VBit): Tool {
  if (![v.angle,v.tipDiameter,v.depth,v.passes].every(Number.isFinite) || v.angle<5 || v.angle>120 || v.tipDiameter<0.01 || v.tipDiameter>1 || v.depth<0.01 || v.depth>0.3 || !Number.isInteger(v.passes) || v.passes<1 || v.passes>4) throw new Error('Outil hors domaine de qualification (angle 5–120°, extrémité 0,01–1 mm, profondeur 0,01–0,30 mm, 1–4 passes)')
  const diameter=v.tipDiameter+2*v.depth*Math.tan(v.angle*Math.PI/360)
  if(diameter>=3.175) throw new Error('Diamètre effectif au-delà du corps de la pointe')
  return { id:'alp-v',number:1,name:'V-bit ALP-0B',type:'vbit',builtIn:false,notes:'Numerical test values; not machining recommendations',
    geometry:{diameter:3.175,tipAngle:v.angle,tipDiameter:v.tipDiameter,fluteLength:1,flutes:1},
    feeds:{spindleRpm:10000,feedXY:100,feedZ:30,stepDown:v.depth,stepOver:0.5} }
}
// Synthetic limits/feeds only. Never bound to or derived from a real controller.
export const TEST_MACHINE: MachineProfile = {
  id:'alp-simulation',name:'ALP-0B NUMERICAL ONLY',description:DISCLAIMER,builtIn:false,postProcessor:'grbl',
  workArea:{x:220,y:220,z:10},maxFeedXY:1000,maxFeedZ:100,spindleMin:0,spindleMax:12000,
  spindleSpinUpSec:0,spindleSpeedControl:true,supportsToolChange:false,supportsArcs:false,
  supportsCannedCycles:false,supportsProbing:false,probeCommand:'G38.2',outputUnits:'mm',decimals:4,
  safeZ:5,travelZ:2,toolChangeZ:5,fileExtension:'nc',lineNumbers:false,customHeader:'',customFooter:'',commentStyle:'parens',
}

export function calculate(request: Omit<CamRequest,'id'>): CamResult {
  const start=performance.now()
  const parsed=parseCopper(request.gerber)
  const drills=request.drills.flatMap(f=>parseDrill(f).drills!.holes)
  const tool=makeVBit(request.tool),diameter=effectiveCutWidth(tool,request.tool.depth)
  const bb=polygonSetBBox(parsed.geometry),dx=5-bb.minX,dy=5-bb.minY
  const copper=transformPolygonSet([1,0,0,1,dx,dy],parsed.geometry)
  const board:Board={ name:request.gerber.name,copper,drills:drills.map(h=>({...h,x:h.x+dx,y:h.y+dy})),
    bounds:polygonSetBBox(copper),pads:parsed.objects.filter(o=>o.kind==='flash').length,
    tracks:parsed.objects.filter(o=>o.kind==='draw'||o.kind==='arc').length,area:polygonSetArea(copper) }
  const layer:ImportedLayer={id:'copper',fileName:request.gerber.name,rawText:request.gerber.text,type:'copper',side:'top',autoDetected:false,
    confidence:1,visible:true,color:'#c98448',order:0,stats:{widthMm:bb.maxX-bb.minX,heightMm:bb.maxY-bb.minY,points:0,pads:board.pads,tracks:board.tracks},parsed}
  const material:Material={width:bb.maxX-bb.minX+10,height:bb.maxY-bb.minY+10,thickness:1.6,copperThickness:0.035,
    offsetX:5,offsetY:5,rotation:0,origin:'bottom-left',doubleSided:false,alignment:{enabled:false,axis:'x',pinDiameter:3,margin:3},useDefaults:false}
  const step:CamStep={id:'isolate',kind:'isolate',name:'Isolation ALP-0B',enabled:true,side:'top',layerIds:['copper'],toolId:tool.id,
    cutDepth:request.tool.depth,safeZ:null,params:{isolation:{passes:request.tool.passes,overlap:0.5,direction:'climb',extraClearance:COPPER_MARGIN,smart:false,ignoreGapsBelow:0},
      clear:{overlap:0.5,direction:'climb',minIslandArea:0,clearMargin:0},cutout:{tabs:0,tabWidth:2,tabHeight:0.5,outside:true},
      drill:{peck:0,retract:1,minDiameter:0,maxDiameter:10,includeSlots:false},holeMill:{minDiameter:0,maxDiameter:10,helical:false}}}
  const ctx=makeContext({step,tool,layers:[layer],material,machine:TEST_MACHINE,boardBBox:bb})
  const segments=generateIsolation(ctx)
  if (!segments.length) throw new Error('Le moteur ne produit aucun parcours')
  if(segments.reduce((n,s)=>n+s.moves.length,0)>100_000) throw new Error('Programme trop volumineux pour ALP-0B')
  const tp:Toolpath={stepId:step.id,stepName:step.name,stepKind:'isolate',side:'top',toolId:tool.id,segments,
    stats:{cutLength:0,rapidLength:0,plungeCount:0,estimatedSeconds:0},warnings:ctx.warnings,problems:ctx.problems}
  const emitted=postProcess([tp],{machine:TEST_MACHINE,tools:[tool],grouping:'per-tool',projectName:'ALE ALP-0B',doubleSided:false,date:'QUALIFICATION - no hardware validation'})[0].text
  const gcode=`(${DISCLAIMER})\n(Parametres numeriques de test - NE PAS UTILISER SUR CNC)\n${emitted}`
  const analysis=analyzeGcode(gcode)
  if(analysis.segments.some(s=>[s.from,s.to].some(p=>p.x<0||p.y<0||p.x>material.width||p.y>material.height))) throw new Error('Parcours hors brut numérique')
  const clearance=checkClearance(analysis.segments,copper,diameter/2)
  return {board,tool:request.tool,diameter,gcode,analysis,clearance,warnings:ctx.warnings,
    problems:ctx.problems.map(p=>({...p,x:p.x+dx,y:p.y+dy})),
    exportAllowed:clearance.collisions===0&&ctx.problems.length===0&&ctx.warnings.length===0,elapsedMs:performance.now()-start}
}
