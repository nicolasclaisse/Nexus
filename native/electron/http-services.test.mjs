import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fork } from 'node:child_process'
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

test('local service API lists add-ons and delegates restart while protecting Nexus', async t => {
  const root = await mkdtemp(join(tmpdir(), 'nexus-http-services-')), addon = join(root, 'addon'), web = join(addon, 'web'), settings = join(root, 'settings')
  await mkdir(web, { recursive: true })
  await writeFile(join(web, 'index.html'), 'test')
  await writeFile(join(addon, 'qg-addon.json'), JSON.stringify({ id:'example', name:'Exemple', version:'1.0.0', apiVersion:1, frontend:'web', backend:'server.mjs' }))
  await writeFile(join(addon, 'server.mjs'), `import { writeFileSync } from 'node:fs'; import { join } from 'node:path'; export async function handleApi(){return false} export async function beforeRestart(){return {hello:'world'}} export async function afterRestart(value){writeFileSync(join(process.env.QG_ADDON_DATA,'restored.json'),JSON.stringify(value))}`)
  const child = fork(fileURLToPath(new URL('./server.mjs', import.meta.url)), [], { env: { ...process.env, QG_PROJECT_ROOT: process.cwd(), QG_SETTINGS_ROOT: settings, QG_SERVER_PORT: '0' }, stdio: ['ignore', 'ignore', 'inherit', 'ipc'] })
  t.after(async () => { if (child.exitCode === null) { const exited = new Promise(resolve => child.once('exit', resolve)); child.kill('SIGTERM'); await exited }; await rm(root, { recursive:true, force:true }) })
  const wait = predicate => new Promise((resolve, reject) => {
    const timer = setTimeout(() => { cleanup(); reject(Error('Timeout')) }, 15000)
    const receive = message => { if (predicate(message)) { cleanup(); resolve(message) } }
    const exited = () => { cleanup(); reject(Error('Serveur arrêté')) }
    const cleanup = () => { clearTimeout(timer); child.off('message', receive); child.off('exit', exited) }
    child.on('message', receive); child.once('exit', exited)
  })
  const { port } = await wait(message => Number.isInteger(message?.port))
  const origin = `http://127.0.0.1:${port}`
  assert.deepEqual(JSON.parse(await readFile(join(settings, 'api.json'), 'utf8')), { origin, pid: child.pid })
  let counter = 0
  const command = async (action, service) => {
    const id = ++counter, result = wait(message => message?.type === 'app-services-result' && message.id === id)
    child.send({ type:'app-services', id, action, service })
    const response = await result; if (response.error) throw Error(response.error); return response.value
  }
  await command('addAddon', addon)
  await command('start', 'example')
  const before = (await command('snapshot')).find(value => value.id === 'example')
  assert.deepEqual((await (await fetch(`${origin}/api/services`)).json()).services, [{ id:'example', name:'Exemple', status:'running' }])
  assert.equal((await fetch(`${origin}/api/services/example/restart`)).status, 405)
  assert.equal((await fetch(`${origin}/api/services/api/restart`, { method:'POST' })).status, 403)
  assert.equal((await fetch(`${origin}/api/services/unknown/restart`, { method:'POST' })).status, 404)
  assert.equal((await fetch(`${origin}/api/services/example/restart`, { method:'POST', headers:{ origin:'https://example.com' } })).status, 403)
  const forwarded = wait(value => value?.type === 'http-service-restart')
  const response = fetch(`${origin}/api/services/example/restart`, { method:'POST' })
  const request = await forwarded
  assert.equal(request.service, 'example')
  await command('restart', request.service)
  child.send({ type:'http-service-restart-result', id:request.id, value:{ id:request.service, status:'running' } })
  assert.deepEqual(await (await response).json(), { id:'example', status:'running' })
  const after = (await command('snapshot')).find(value => value.id === 'example')
  assert.notEqual(after.pid, before.pid)
  assert.deepEqual(JSON.parse(await readFile(join(settings, 'addons-data/example/restored.json'), 'utf8')), { hello:'world' })
})
