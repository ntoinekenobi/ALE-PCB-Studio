import { readFileSync, readdirSync } from 'node:fs'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'

function walk(dir) { return readdirSync(dir,{withFileTypes:true}).flatMap(e=>e.isDirectory()?walk(`${dir}/${e.name}`):[`${dir}/${e.name}`]) }
const manifest=JSON.parse(readFileSync('src/vendor/tracemill/UPSTREAM.json','utf8'))
for(const f of manifest.files) assert.equal(createHash('sha256').update(readFileSync(`src/vendor/tracemill/${f.path}`)).digest('hex'),f.sha256,`Upstream changed: ${f.path}`)
for(const f of walk('src').filter(f=>/\.[jt]sx?$/.test(f))) {
  const text=readFileSync(f,'utf8')
  if (f !== 'src/grbl/web-serial.ts')
    assert(!/navigator\s*(?:\.\s*serial|\[\s*['"]serial)|requestPort\s*\(|getPorts\s*\(|SerialPort|serialport|from\s*['"](?:electron|node:)/.test(text),`Hardware/native boundary: ${f}`)
  else
    assert(!/from\s*['"](?:electron|node:)|getPorts\s*\(/.test(text),`Web Serial isolation broken: ${f}`)
  if(f.includes('/verification/')) assert(!/from\s*['"][^'"]*(?:vendor|clipper|tracemill)/.test(text),`Verifier must be independent: ${f}`)
  if(!f.includes('/vendor/')&&!f.includes('/cam/')) assert(!/from\s*['"][^'"]*vendor/.test(text),`Vendor adapter bypass: ${f}`)
}
console.log(`Boundaries OK; ${manifest.files.length} upstream files byte-identical; Web Serial isolated; no Electron/native imports; independent verifier.`)
