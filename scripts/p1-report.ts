import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { platform, arch, cpus } from 'node:os'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { fixtures, input } from '../tests/corpus'
import { calculateWorkshop, importLayers } from '../src/cam/workshop-adapter'
import { createOperation, newProject, type Layer } from '../src/project/model'

mkdirSync('reports/p1/gcode',{recursive:true})
const baseline=execFileSync('git',['rev-parse','alp-0b-validated^{}'],{encoding:'utf8'}).trim()
const pin=JSON.parse(execFileSync('git',['show','alp-0b-validated:package.json'],{encoding:'utf8'}))
const current=JSON.parse(readFileSync('package.json','utf8'))
assert.deepEqual(current.dependencies,pin.dependencies)
assert.deepEqual(current.devDependencies,pin.devDependencies)
assert.equal(createHash('sha256').update(readFileSync('package-lock.json')).digest('hex'),createHash('sha256').update(execFileSync('git',['show','alp-0b-validated:package-lock.json'])).digest('hex'))
const records=fixtures.map(f=>{
 const source=input(f),p=newProject()
 p.layers=[{...source.gerber,id:'copper',kind:'top',visible:true},...source.drills.map((d,i)=>({...d,id:`drill-${i}`,kind:'drill',visible:true}))] as Layer[]
 const imported=importLayers(p.layers);assert.equal(imported.issues.length,0)
 p.operations=[createOperation(p.layers[0],p.tools)];p.selectedOperation=p.operations[0].id
 const r=calculateWorkshop(p,p.selectedOperation),b=r.cam.board.bounds
 const bounds=[b.minX,b.minY,b.maxX,b.maxY],error=Math.max(...bounds.map((v,i)=>Math.abs(v-f.bounds[i])))
 assert(error<=0.005);assert(r.cam.exportAllowed);assert.equal(r.cam.clearance.collisions,0);assert(r.removedArea<=0.0001)
 writeFileSync(`reports/p1/gcode/${f.id}-P1-SIMULATION-NON-VALIDE.nc`,r.cam.gcode)
 return {id:f.id,expectedSourceBoundsMm:f.bounds,actualSourceBoundsMm:bounds,maxBoundsErrorMm:error,holes:r.cam.board.drills.map(h=>({x:h.x,y:h.y,diameter:h.diameter,plated:h.plated})),collisions:r.cam.clearance.collisions,removedProtectedCopperMm2:r.removedArea,segments:r.cam.analysis.segments.length,lengthMm:r.length,estimatedSeconds:r.estimatedSeconds,diameterMm:r.cam.diameter,passes:r.passes}
})
const units=JSON.parse(readFileSync('reports/unit-results.json','utf8'))
const browser=JSON.parse(readFileSync('reports/browser-results.json','utf8'))
assert.equal(units.numFailedTests,0);assert.equal(browser.stats.unexpected,0);assert.equal(browser.errors.length,0)
const result={phase:'P1',date:'2026-11-24',executedAt:new Date().toISOString(),baselineCommit:baseline,baselineTag:'alp-0b-validated',environment:{node:process.version,os:platform(),architecture:arch(),cpu:cpus()[0]?.model},dependenciesUnchanged:true,lockfileUnchanged:true,hardwareValidated:false,tests:{unitPassed:units.numPassedTests,browserPassed:browser.stats.expected,browserFailed:browser.stats.unexpected},fixtures:records}
writeFileSync('reports/p1/results.json',JSON.stringify(result,null,2)+'\n')
writeFileSync('reports/P1_GEOMETRY_RESULTS.md',`# Mesures géométriques P1\n\nExécution : ${result.executedAt}. ${platform()} ${arch()}, ${process.version}. Référence ALP-0B : \`${baseline}\`. Coordonnées source conservées ; aucune validation matérielle.\n\n| Circuit | Bornes source obtenues Xmin/Ymin/Xmax/Ymax (mm) | Erreur max (mm) | Collisions | Cuivre protégé retiré (mm²) | Mouvements | Durée théorique (s) |\n| --- | --- | ---: | ---: | ---: | ---: | ---: |\n`+records.map(r=>`| ${r.id} | ${r.actualSourceBoundsMm.map(n=>n.toFixed(4)).join(' / ')} | ${r.maxBoundsErrorMm.toFixed(4)} | ${r.collisions} | ${r.removedProtectedCopperMm2.toFixed(6)} | ${r.segments} | ${r.estimatedSeconds.toFixed(2)} |`).join('\n')+`\n\nAucune translation par couche : les bornes sont comparées directement aux valeurs analytiques d’origine. Les rôles du corpus analytique sont explicitement déclarés cuivre supérieur/perçage. Les conversions d’unités conservent le repère commun. Durée : somme des longueurs 3D divisées par les avances émises ; rapides hypothétiques à 600 mm/min, sans accélérations ni premier positionnement depuis une position physique inconnue.\n\nLe cuivre conservé est la différence entre les polygones de cuivre protégés et le balayage nominal de l’outil calculé avec Clipper2. Le contrôle de collision indépendant reste actif ; cette comparaison polygonale n’est pas une preuve de connectivité électrique ou de qualité d’usinage. Données et positions des trous : [p1/results.json](p1/results.json).\n`)
console.log(JSON.stringify({baseline,fixtures:records.length,tests:result.tests,dependenciesUnchanged:true,lockfileUnchanged:true},null,2))
