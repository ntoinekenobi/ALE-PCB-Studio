import assert from 'node:assert/strict'
import { spawn, execFileSync } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { resolve, join } from 'node:path'
import { setTimeout } from 'node:timers/promises'
import { chromium, expect } from '@playwright/test'

const url = 'http://127.0.0.1:5173/'
async function listening() {
  try { await fetch(url, { signal: AbortSignal.timeout(500) }); return true } catch { return false }
}
assert.equal(await listening(), false, 'Quitter le serveur actif sur le port 5173 avant ce test.')
const folder = await mkdtemp(join(tmpdir(), 'ALE package autonome '))
const app = join(folder, 'ALE PCB Studio.app')
const architecture = process.arch === 'arm64' ? 'arm64' : 'x86_64'
execFileSync('/usr/bin/ditto', ['-x', '-k', resolve(`release/ALE-PCB-Studio-macOS-${architecture}.zip`), folder])
execFileSync('/usr/bin/codesign', ['--verify', '--deep', '--strict', app])
const processApp = spawn(join(app, 'Contents/MacOS/ALE PCB Studio'), [], {
  cwd: folder,
  env: { ...process.env, PATH: '/usr/bin:/bin' },
  stdio: 'ignore',
})
let browser
try {
  for (let attempt = 0; attempt < 60 && !await listening(); attempt++) await setTimeout(250)
  assert.equal(await listening(), true, 'Le lanceur natif doit démarrer le serveur embarqué.')
  const conflict = spawn(join(app, 'Contents/Resources/node'), [join(app, 'Contents/Resources/server.mjs')])
  let error = ''
  conflict.stderr.on('data', data => { error += data })
  const exitCode = await new Promise(resolve => conflict.on('exit', resolve))
  assert.equal(exitCode, 1)
  assert.match(error, /port 5173 est déjà utilisé/)
  browser = await chromium.launch({ channel: 'chrome', headless: true })
  const page = await browser.newPage()
  const errors = []
  const remote = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('request', request => { if (!request.url().startsWith(url)) remote.push(request.url()) })
  await page.goto(`${url}?developer=1`)
  await page.getByText('Outils techniques et exemples', { exact: true }).click()
  await page.getByRole('button', { name: 'Charger la carte de démonstration' }).click()
  await expect(page.getByRole('status', { name: 'État du calcul' })).toHaveText('Calcul vérifié', { timeout: 30000 })
  await expect(page.locator('.layer-item')).toHaveCount(4)
  assert.deepEqual(errors, [])
  assert.deepEqual(remote, [])
  console.log('ZIP extrait hors du projet : signature valide, lanceur natif, Node embarqué, conflit de port, Chrome et calcul CAM vérifiés.')
} finally {
  await browser?.close()
  processApp.kill('SIGTERM')
  for (let attempt = 0; attempt < 30 && await listening(); attempt++) await setTimeout(250)
  const stopped = !await listening()
  if (stopped) await rm(folder, { recursive: true, force: true })
  assert.equal(stopped, true, 'Le serveur doit s’arrêter quand le lanceur disparaît.')
  console.log('Arrêt automatique du serveur vérifié.')
}
