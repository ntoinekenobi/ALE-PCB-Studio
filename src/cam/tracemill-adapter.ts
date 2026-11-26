import { parseGerberText } from '../vendor/tracemill/gerber/parser'
import { parseExcellon } from '../vendor/tracemill/excellon'
import { polygonSetArea, polygonSetBBox, transformPolygonSet } from '../vendor/tracemill/geometry'
import { makeContext } from '../vendor/tracemill/toolpath/context'
import { generateIsolation } from '../vendor/tracemill/toolpath/isolate'
import { effectiveCutWidth } from '../vendor/tracemill/tools/geometry'
import { postProcess } from '../vendor/tracemill/post/postProcess'
import type { CamStep, ImportedLayer, MachineProfile, Material, ParsedLayer, Tool, Toolpath } from '../vendor/tracemill/model/types'
import type { ToolpathSegment } from '../vendor/tracemill/model/types'
import { analyzeGcode } from '../verification/gcode'
import { checkClearance } from '../verification/clearance'
import { DISCLAIMER, type Board, type CamRequest, type CamResult, type SourceFile, type VBit } from './contracts'

export const LIMITS = { fileBytes: 1_000_000, commands: 30_000, vertices: 100_000, extentMm: 200, coordinateMm: 1000 }
export const COPPER_MARGIN = 0.015 // numerical clearance only, NOT a physical qualification margin

function surroundsWholeLayer(segment: ToolpathSegment, bounds: ReturnType<typeof polygonSetBBox>): boolean {
  const points=segment.moves.filter(move=>move.kind!=="rapid"&&move.kind!=="retract"&&move.kind!=="dwell")
  if(points.length<4)return false
  const first=points[0],last=points[points.length-1]
  if(Math.hypot(first.x-last.x,first.y-last.y)>.05)return false
  const minX=Math.min(...points.map(point=>point.x)),maxX=Math.max(...points.map(point=>point.x)),
    minY=Math.min(...points.map(point=>point.y)),maxY=Math.max(...points.map(point=>point.y)),
    width=bounds.maxX-bounds.minX,height=bounds.maxY-bounds.minY,
    segmentWidth=maxX-minX,segmentHeight=maxY-minY,
    centerX=(minX+maxX)/2,centerY=(minY+maxY)/2,
    layerCenterX=5+width/2,layerCenterY=5+height/2
  return segmentWidth>=width*.9&&segmentHeight>=height*.9&&
    Math.abs(centerX-layerCenterX)<=Math.max(.5,width*.05)&&
    Math.abs(centerY-layerCenterY)<=Math.max(.5,height*.05)
}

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
  const hasIntegerFormat = /FILE_FORMAT\s*=\s*\d:\d|FORMAT=\{\d:\d|(?:METRIC|INCH),[LT]Z,0+\.0+/i.test(file.text)
  const coordinates = [...file.text.matchAll(/[XY]([+-]?(?:\d+(?:\.\d*)?|\.\d+))/gi)].map((match) => match[1])
  // KiCad's recommended/default decimal output is self-describing: every X/Y word is literal.
  // Integer coordinates remain rejected unless their suppressed-zero format is explicit.
  const allCoordinatesAreDecimal = coordinates.length > 0 && coordinates.every((value) => value.includes('.'))
  if (!hasIntegerFormat && !allCoordinatesAreDecimal) throw new Error('Excellon : format de coordonnées explicite requis (ou coordonnées décimales)')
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
  const rawParsed=parseCopper(request.gerber)
  const transform=request.transform
  const matrix: [number,number,number,number,number,number]=transform
    ? [
        transform.mirrorX?-1:1,
        0,
        0,
        transform.mirrorY?-1:1,
        (transform.mirrorX?2*transform.axisX:0)+transform.offsetX,
        (transform.mirrorY?2*transform.axisY:0)+transform.offsetY,
      ]
    : [1,0,0,1,0,0]
  const mapPoint=<T extends {x:number;y:number}>(p:T):T=>({
    ...p,
    x:matrix[0]*p.x+matrix[2]*p.y+matrix[4],
    y:matrix[1]*p.x+matrix[3]*p.y+matrix[5],
  } as T)
  const geometry=transformPolygonSet(matrix,rawParsed.geometry)
  const parsed={...rawParsed,geometry,bbox:polygonSetBBox(geometry)}
  const drills=request.drills.flatMap(f=>parseDrill(f).drills!.holes.map(mapPoint))
  const tool=makeVBit(request.tool),diameter=effectiveCutWidth(tool,request.tool.depth)
  const settings=request.machining
  if(settings && (![settings.feedXY,settings.feedZ,settings.spindle,settings.safeZ].every(Number.isFinite)||settings.feedXY<1||settings.feedXY>1000||settings.feedZ<1||settings.feedZ>100||settings.spindle<1||settings.spindle>12000||settings.safeZ<0.5||settings.safeZ>10)) throw new Error('Paramètres d’usinage hors domaine logiciel')
  if(settings) tool.feeds={...tool.feeds,feedXY:settings.feedXY,feedZ:settings.feedZ,spindleRpm:settings.spindle}
  const machine=settings?{...TEST_MACHINE,safeZ:settings.safeZ,travelZ:settings.safeZ,toolChangeZ:settings.safeZ}:TEST_MACHINE
  const bb=polygonSetBBox(parsed.geometry),dx=request.sourceCoordinates?0:5-bb.minX,dy=request.sourceCoordinates?0:5-bb.minY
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
  const ctx=makeContext({step,tool,layers:[layer],material,machine,boardBBox:bb})
  let segments=generateIsolation(ctx)
  if(request.excludeOuterBoundary){
    const withoutOuter=segments.filter(segment=>!surroundsWholeLayer(segment,bb))
    if(withoutOuter.length)segments=withoutOuter
  }
  // Keep the qualified internal stock placement; invert that shared placement before posting.
  // Source layers are never transformed in P1. Legacy ALP-0B output remains byte-identical.
  if(request.sourceCoordinates) for(const segment of segments) for(const move of segment.moves) {
    move.x+=bb.minX-5;move.y+=bb.minY-5
    if(move.cx!==undefined)move.cx+=bb.minX-5
    if(move.cy!==undefined)move.cy+=bb.minY-5
  }
  if (!segments.length) throw new Error('Le moteur ne produit aucun parcours')
  if(segments.reduce((n,s)=>n+s.moves.length,0)>100_000) throw new Error('Programme trop volumineux pour ALP-0B')
  const tp:Toolpath={stepId:step.id,stepName:step.name,stepKind:'isolate',side:'top',toolId:tool.id,segments,
    stats:{cutLength:0,rapidLength:0,plungeCount:0,estimatedSeconds:0},warnings:ctx.warnings,problems:ctx.problems}
  const emitted=postProcess([tp],{machine,tools:[tool],grouping:'per-tool',projectName:'ALE ALP-0B',doubleSided:false,date:'QUALIFICATION - no hardware validation'})[0].text
  const gcode=`(${DISCLAIMER})\n(Parametres numeriques de test - NE PAS UTILISER SUR CNC)\n${emitted}`
  const analysis=analyzeGcode(gcode)
  const minX=request.sourceCoordinates?bb.minX-5:0,minY=request.sourceCoordinates?bb.minY-5:0
  if(analysis.segments.some(s=>[s.from,s.to].some(p=>p.x<minX||p.y<minY||p.x>minX+material.width||p.y>minY+material.height))) throw new Error('Parcours hors brut numérique')
  const clearance=checkClearance(analysis.segments,copper,diameter/2)
  return {board,tool:request.tool,diameter,gcode,analysis,clearance,warnings:ctx.warnings,
    problems:ctx.problems.map(p=>({...p,x:p.x+dx,y:p.y+dy})),
    exportAllowed:clearance.collisions===0&&ctx.problems.length===0&&ctx.warnings.length===0,elapsedMs:performance.now()-start}
}
