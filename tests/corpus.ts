import { readFileSync } from 'node:fs'
import manifest from '../src/data/fixture-manifest.json'
import type { SourceFile } from '../src/cam/contracts'
export const fixtures=manifest
export const file=(name:string):SourceFile=>({name,text:readFileSync(new URL(`../public/fixtures/${name}`,import.meta.url),'utf8')})
export const input=(fixture:typeof manifest[number])=>({gerber:file(`${fixture.id}.gbr`),drills:fixture.drills.map(file)})
