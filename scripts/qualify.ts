import { writeFileSync, readFileSync, mkdirSync } from 'node:fs'
import { platform, arch, cpus } from 'node:os'
import assert from 'node:assert/strict'
import { performance } from 'node:perf_hooks'
import { calculate, parseCopper } from '../src/cam/tracemill-adapter'
import { DEFAULT_TOOL } from '../src/cam/contracts'
import { polygonSetBBox, polygonSetArea, offset, union } from '../src/vendor/tracemill/geometry'
import { analyzeGcode } from '../src/verification/gcode'
import { compensateSynthetic, SYNTHETIC_SOURCE } from '../src/cam/synthetic-height'
import { fixtures, input, file } from '../tests/corpus'

mkdirSync('reports/gcode',{recursive:true})
const records=fixtures.map(f=>{
  const parsed=parseCopper(input(f).gerber),b=polygonSetBBox(parsed.geometry)
  const actual=[b.minX,b.minY,b.maxX,b.maxY],errors=actual.map((v,i)=>Math.abs(v-f.bounds[i]))
  assert(Math.max(...errors)<=0.005)
  const r=calculate({...input(f),tool:DEFAULT_TOOL})
  assert.equal(r.clearance.collisions,0);assert(r.exportAllowed)
  writeFileSync(`reports/gcode/${f.id}-SIMULATION-NON-VALIDE.nc`,r.gcode)
  return {id:f.id,name:f.name,expectedBoundsMm:f.bounds,measuredBoundsMm:actual,maxDimensionErrorMm:Math.max(...errors),
    areaMm2:polygonSetArea(parsed.geometry),expectedAreaMm2:'area' in f?f.area:null,
    holes:r.board.drills.length,pads:r.board.pads,segments:r.analysis.segments.length,cutMovesChecked:r.clearance.checked,
    collisions:r.clearance.collisions,minToolCopperClearanceMm:r.clearance.minClearance,gcodeLines:r.analysis.lines,
    effectiveDiameterMm:r.diameter,minZ:r.analysis.minZ,maxZ:r.analysis.maxZ,elapsedMs:r.elapsedMs}
})
const benchFile=file('benchmark-300-pads.gbr'),measurements:number[]=[],geometryTimes:number[]=[]
calculate({gerber:benchFile,drills:[],tool:DEFAULT_TOOL}) // warmup, not included
let bench
for(let i=0;i<5;i++){
  const start=performance.now();bench=calculate({gerber:benchFile,drills:[],tool:DEFAULT_TOOL});measurements.push(performance.now()-start)
  assert.equal(bench.clearance.collisions,0);assert(bench.exportAllowed)
  const t=performance.now();offset(union(bench.board.copper),0.1);geometryTimes.push(performance.now()-t)
}
assert(bench)
const median=(a:number[])=>[...a].sort((a,b)=>a-b)[Math.floor(a.length/2)]
const benchmark={fixture:benchFile.name,pads:bench.board.pads,vertices:bench.board.copper.reduce((n,p)=>n+p.outer.length+p.holes.reduce((n,h)=>n+h.length,0),0),
  segments:bench.analysis.segments.length,collisions:bench.clearance.collisions,runs:5,includes:'parse + isolation + post + independent full-radius segment checks',
  totalMs:measurements,medianTotalMs:median(measurements),unionOffsetMs:geometryTimes,medianUnionOffsetMs:median(geometryTimes),heapUsedBytes:process.memoryUsage().heapUsed}
const plane={source:SYNTHETIC_SOURCE,config:{minX:0,minY:0,maxX:40,maxY:40,countX:3,countY:3,probeFeed:0,probeDepth:0,clearanceZ:0},
  z:[0,20,40].flatMap(y=>[0,20,40].map(x=>0.001*x+0.002*y+0.00001*x*y))}
const base=calculate({...input(fixtures[0]),tool:DEFAULT_TOOL})
const compensated=compensateSynthetic(base.gcode,plane),analysis=analyzeGcode(compensated)
writeFileSync('reports/gcode/synthetic-height-SIMULATION-NON-VALIDE.nc',compensated)
let maxMidpointErrorMm=0,maxEndpointErrorMm=0,checked=0
const height=(x:number,y:number)=>0.001*x+0.002*y+0.00001*x*y
for(const s of analysis.segments){
  if(s.rapid||s.from.x===s.to.x&&s.from.y===s.to.y||s.to.z>0.2)continue
  maxEndpointErrorMm=Math.max(maxEndpointErrorMm,Math.abs(s.to.z-(-0.1+height(s.to.x,s.to.y))))
  maxMidpointErrorMm=Math.max(maxMidpointErrorMm,Math.abs((s.from.z+s.to.z)/2-(-0.1+height((s.from.x+s.to.x)/2,(s.from.y+s.to.y)/2))))
  checked++
}
assert(maxMidpointErrorMm<=0.002)
const upstream=JSON.parse(readFileSync('src/vendor/tracemill/UPSTREAM.json','utf8'))
const report={date:'2026-11-24',executedAt:new Date().toISOString(),phase:'ALP-0B',hardwareValidated:false,
  environment:{node:process.version,os:platform(),architecture:arch(),cpu:cpus()[0]?.model},upstreamCommit:upstream.commit,
  clipperVersion:JSON.parse(readFileSync('node_modules/clipper2-ts/package.json','utf8')).version,
  fixtures:records,benchmark,syntheticHeight:{checked,maxEndpointErrorMm,maxMidpointErrorMm,originalSegments:base.analysis.segments.length,compensatedSegments:analysis.segments.length},
  limits:{gridMm:0.0001,observedCollapsedWidthMm:0.00004,softwareCoordinateBoundMm:1000,negativeGapMm:0.04}}
writeFileSync('reports/qualification-results.json',JSON.stringify(report,null,2)+'\n')
const fmt=(n:number)=>n.toFixed(4)
const md=`# Résultats géométriques ALP-0B\n\nExécution : ${report.executedAt}. Node ${process.version}, ${platform()} ${arch()}, ${report.environment.cpu}.\n\n**Simulation uniquement ; aucune validation matérielle.** Généré par \`npm run report\`.\n\n| Circuit | Erreur max des bornes (mm) | Aire (mm²) | Trous | Segments | Collisions | Distance libre min (mm) | Temps (ms) |\n| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |\n`+records.map(r=>`| ${r.name} | ${fmt(r.maxDimensionErrorMm)} | ${fmt(r.areaMm2)} | ${r.holes} | ${r.segments} | ${r.collisions} | ${fmt(r.minToolCopperClearanceMm??0)} | ${fmt(r.elapsedMs)} |`).join('\n')+
  `\n\n## Charge reproductible\n\n300 pastilles et 15 pistes de liaison, ${benchmark.vertices} sommets normalisés, ${benchmark.segments} segments. Cinq répétitions après préchauffage. Médiane chaîne complète : **${fmt(benchmark.medianTotalMs)} ms** ; union + offset seuls : **${fmt(benchmark.medianUnionOffsetMs)} ms**. Les contrôles indépendants sont inclus dans la chaîne complète. Mémoire JS instantanée : ${benchmark.heapUsedBytes} octets, pas une mesure de pic. Ce corpus est synthétique ; ce n’est pas une promesse pour tous les PCB.\n\n## Hauteur synthétique\n\nSurface analytique z=0,001x+0,002y+0,00001xy, grille 3×3. ${checked} segments contrôlés. Erreur maximale endpoint : ${maxEndpointErrorMm.toExponential(4)} mm ; milieu : ${maxMidpointErrorMm.toExponential(4)} mm. Le nombre de segments passe de ${base.analysis.segments.length} à ${analysis.segments.length}. Aucun palpage ou import de carte réelle.\n\n## Précision et limites\n\nÉchelle de l’adaptateur : 10 000 unités/mm. Une bande de 0,00004 mm disparaît lors de la quantification ; une bande de 0,0001 mm est conservée dans le test analytique. Les tests de translation couvrent ±1000 mm, pas toute la plage de Clipper. Les arcs sont polygonisés à 0,005 mm. Le contrôle des collisions porte sur le cuivre polygonisé et le rayon entier de l’outil après arrondi du G-Code, avec tolérance 0,00015 mm et marge numérique de 0,015 mm. Il ne prouve ni conformité Gerber universelle ni connectivité électrique.\n\nDonnées brutes, échantillons temporels et versions : [qualification-results.json](qualification-results.json). G-Code émis : répertoire [gcode](gcode/), marqué non validé pour le matériel.\n`
writeFileSync('reports/GEOMETRY_RESULTS.md',md)
console.log(JSON.stringify({fixtures:records.length,benchmark,syntheticHeight:report.syntheticHeight},null,2))
