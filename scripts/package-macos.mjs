import { cpSync, mkdirSync, readFileSync, writeFileSync, existsSync, rmSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { execFileSync } from 'node:child_process'

if (process.platform !== 'darwin') throw new Error('Ce package doit être créé sur macOS.')
const root = resolve(import.meta.dirname, '..')
const release = join(root, 'release')
const app = join(release, 'ALE PCB Studio.app')
const contents = join(app, 'Contents')
const resources = join(contents, 'Resources')
const cache = join(root, '.packaging-cache')
const arch = process.arch === 'arm64' ? 'arm64' : 'x86_64'
const version = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version
const license = join(cache, `node-${process.version}-LICENSE.txt`)
mkdirSync(cache, { recursive: true })
if (!existsSync(license)) {
  execFileSync('/usr/bin/curl', ['-fL', '--max-time', '60', `https://raw.githubusercontent.com/nodejs/node/${process.version}/LICENSE`, '-o', license], { stdio: 'inherit' })
}
// Only generated output is replaced. Close the previous app before rebuilding.
rmSync(app, { recursive: true, force: true })
mkdirSync(resources, { recursive: true })
mkdirSync(join(contents, 'MacOS'), { recursive: true })
cpSync(join(root, 'dist'), join(resources, 'site'), { recursive: true })
cpSync(join(root, 'scripts/macos/server.mjs'), join(resources, 'server.mjs'))
cpSync(license, join(resources, 'NODE-LICENSE.txt'))
cpSync(join(root, 'THIRD_PARTY_LICENSES.md'), join(resources, 'THIRD_PARTY_LICENSES.md'))
const iconset = join(cache, 'AppIcon.iconset')
mkdirSync(iconset, { recursive: true })
for (const size of [16, 32, 128, 256, 512]) {
  for (const scale of [1, 2]) {
    const pixels = String(size * scale)
    const filename = `icon_${size}x${size}${scale === 2 ? '@2x' : ''}.png`
    execFileSync('/usr/bin/sips', ['-z', pixels, pixels, join(root, 'scripts/macos/AppIcon.png'), '--out', join(iconset, filename)], { stdio: 'pipe' })
  }
}
execFileSync('/usr/bin/iconutil', ['-c', 'icns', iconset, '-o', join(resources, 'AppIcon.icns')], { stdio: 'inherit' })
const libraries = execFileSync('/usr/bin/otool', ['-L', process.execPath], { encoding: 'utf8' })
if (libraries.split('\n').some(line => /^\s+\S/.test(line) && !/^\s+\/(usr\/lib|System\/Library)\//.test(line))) {
  throw new Error('Node dépend de bibliothèques externes. Utiliser le binaire autonome officiel de Node.js.')
}
const architectures = execFileSync('/usr/bin/lipo', ['-archs', process.execPath], { encoding: 'utf8' }).trim().split(/\s+/)
if (architectures.length > 1) {
  execFileSync('/usr/bin/lipo', [process.execPath, '-thin', arch, '-output', join(resources, 'node')])
} else {
  cpSync(process.execPath, join(resources, 'node'))
}
execFileSync('/usr/bin/xcrun', ['swiftc', '-O', '-module-cache-path', join(cache, 'swift'), '-framework', 'AppKit', join(root, 'scripts/macos/Launcher.swift'), '-o', join(contents, 'MacOS/ALE PCB Studio')], { stdio: 'inherit' })
writeFileSync(join(contents, 'Info.plist'), `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleExecutable</key><string>ALE PCB Studio</string>
<key>CFBundleIdentifier</key><string>local.ale.pcb-studio</string>
<key>CFBundleName</key><string>ALE PCB Studio</string>
<key>CFBundleDisplayName</key><string>ALE PCB Studio</string>
<key>CFBundleIconFile</key><string>AppIcon.icns</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleShortVersionString</key><string>${version}</string>
<key>CFBundleVersion</key><string>1</string>
<key>NSHighResolutionCapable</key><true/>
</dict></plist>
`)
execFileSync('/usr/bin/codesign', ['--force', '--sign', '-', join(resources, 'node')], { stdio: 'inherit' })
execFileSync('/usr/bin/codesign', ['--force', '--sign', '-', app], { stdio: 'inherit' })
execFileSync('/usr/bin/codesign', ['--verify', '--deep', '--strict', app], { stdio: 'inherit' })
const instructions = `ALE PCB Studio — macOS ${arch}

1. Décompresser le ZIP, puis déplacer ALE PCB Studio.app dans Applications si souhaité.
2. Installer Google Chrome s’il est absent.
3. Double-cliquer sur ALE PCB Studio.app. Chrome ouvre http://127.0.0.1:5173/.
4. Pour arrêter le serveur : sélectionner ALE PCB Studio dans le Dock, puis Cmd+Q.

Node.js et les fichiers de l’application sont inclus. Aucun Terminal ni accès Internet n’est nécessaire pour le lancement.
Si le port 5173 est occupé par le serveur de développement, l’arrêter avec Ctrl+C dans son Terminal avant de lancer le package.
Les projets enregistrés sont conservés dans le même profil Chrome à la même adresse. Exporter les projets ALE pour les transférer sur un autre Mac ou profil.
Fermer l’onglet Chrome ne quitte pas le lanceur. Terminer toute opération CNC et enregistrer avant de quitter.

Ce package est une copie de la version construite : les changements du code demandent une nouvelle exécution de npm run package:mac.
Signature locale uniquement, sans notarisation Apple. Sur un autre Mac, macOS peut demander une autorisation dans Réglages Système > Confidentialité et sécurité.
Version ${version} ; Node.js ${process.version} ; architecture ${arch} ; construit le ${new Date().toISOString()}.
Les licences tierces figurent dans le paquet, Contents/Resources, et dans l’application.
`
writeFileSync(join(release, 'LIRE-MOI.txt'), instructions)
writeFileSync(join(resources, 'LIRE-MOI.txt'), instructions)
// Re-sign after adding the bundled instructions.
execFileSync('/usr/bin/codesign', ['--force', '--sign', '-', app], { stdio: 'inherit' })
const zip = join(release, `ALE-PCB-Studio-macOS-${arch}.zip`)
execFileSync('/usr/bin/codesign', ['--verify', '--deep', '--strict', app], { stdio: 'inherit' })
rmSync(zip, { force: true })
execFileSync('/usr/bin/ditto', ['-c', '-k', '--sequesterRsrc', '--keepParent', app, zip], { stdio: 'inherit' })
console.log(`Application : ${app}\nPackage ZIP : ${zip}`)
