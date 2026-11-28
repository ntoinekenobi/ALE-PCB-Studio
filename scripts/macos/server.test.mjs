import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, writeFile, mkdir, symlink, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { request } from 'node:http'
import { createLocalServer } from './server.mjs'

test('Le serveur distribue le site local et refuse les fichiers extérieurs', async (t) => {
  const folder = await mkdtemp(join(tmpdir(), 'ale-package-test-'))
  const site = join(folder, 'site')
  await mkdir(site)
  await writeFile(join(site, 'index.html'), '<h1>ALE PCB Studio</h1>')
  await writeFile(join(site, 'worker.js'), 'self.onmessage = () => {}')
  await writeFile(join(folder, 'secret.txt'), 'private')
  await symlink(join(folder, 'secret.txt'), join(site, 'link.txt'))
  const server = await createLocalServer(site)
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(async () => { await new Promise(resolve => server.close(resolve)); await rm(folder, { recursive: true }) })
  const port = server.address().port
  const get = (path, method = 'GET') => new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port, path, method }, response => {
      let body = ''
      response.on('data', data => { body += data })
      response.on('end', () => resolve({ status: response.statusCode, headers: response.headers, body }))
    })
    req.on('error', reject)
    req.end()
  })
  assert.equal((await get('/?developer=1')).body, '<h1>ALE PCB Studio</h1>')
  assert.match((await get('/worker.js')).headers['content-type'], /javascript/)
  assert.equal((await get('/', 'HEAD')).body, '')
  assert.equal((await get('/absent.js')).status, 404)
  assert.equal((await get('/', 'POST')).status, 405)
  assert.equal((await get('/%ZZ')).status, 400)
  assert.equal((await get('/..%2fsecret.txt')).status, 403)
  assert.equal((await get('/link.txt')).status, 403)
})
