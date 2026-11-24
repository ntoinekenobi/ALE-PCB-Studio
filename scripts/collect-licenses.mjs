import { readFileSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs'
const packages=['clipper2-ts','delaunator','robust-predicates','react','react-dom','scheduler']
mkdirSync('public/licenses',{recursive:true})
const inventory=[]
let all='ALE PCB Studio ALP-0B — Third-party notices\nNo hardware validation.\n\n'
all+='PCB TraceMill subset — MIT — Copyright (c) 2026 TraceMill contributors\n'+readFileSync('src/vendor/tracemill/LICENSE','utf8')+'\n\n'
for(const name of packages){
  const dir=`node_modules/${name}`,pkg=JSON.parse(readFileSync(`${dir}/package.json`,'utf8'))
  const licenseFiles=readdirSync(dir).filter(f=>/^LICENSE|^COPYING/i.test(f))
  if(!licenseFiles.length)throw new Error(`No license file for ${name}`)
  inventory.push({name,version:pkg.version,license:pkg.license,licenseFiles})
  all+=`\n===== ${name} ${pkg.version} (${pkg.license}) =====\n`
  if(name==='clipper2-ts') {
    all+='Original copyright headers from the distributed source files:\n'
    for(const file of readdirSync(`${dir}/src`).filter(f=>f.endsWith('.ts')).sort()) {
      const source=readFileSync(`${dir}/src/${file}`,'utf8')
      const header=source.match(/^\/\*[\s\S]*?\*\//)?.[0]
      if(header&&/copyright/i.test(header)) all+=`\n${file}\n${header}\n`
    }
  }
  for(const f of licenseFiles)all+=readFileSync(`${dir}/${f}`,'utf8')+'\n'
}
writeFileSync('public/licenses/THIRD_PARTY_NOTICES.txt',all)
writeFileSync('reports/runtime-licenses.json',JSON.stringify(inventory,null,2)+'\n')
const lock=JSON.parse(readFileSync('package-lock.json','utf8'))
writeFileSync('reports/dependency-licenses.json',JSON.stringify(Object.entries(lock.packages).filter(([path])=>path).map(([path,p])=>({path,version:p.version,license:p.license??'UNSPECIFIED',development:!!p.dev,optional:!!p.optional,integrity:p.integrity})),null,2)+'\n')
console.log('Runtime license texts and inventory collected; originals preserved.')
