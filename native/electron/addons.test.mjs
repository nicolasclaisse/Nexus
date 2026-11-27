import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, readFile, rm, symlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fork } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { readManifest } from './addon-registry.mjs'

test('connections require declared HTTPS login hosts and reject duplicate IDs', async t => {
  const root = await mkdtemp(join(tmpdir(), 'nexus-connections-test-')), web = join(root, 'web')
  t.after(() => rm(root, { recursive: true, force: true }))
  await mkdir(web); await writeFile(join(web, 'index.html'), '')
  const connection = { id: 'example', name: 'Exemple', loginUrl: 'https://login.example.com/', hosts: ['login.example.com', 'app.example.com'] }
  const manifest = { id: 'example', name: 'Exemple', version: '1.0.0', apiVersion: 1, frontend: 'web', connections: [connection] }
  const save = () => writeFile(join(root, 'qg-addon.json'), JSON.stringify(manifest))
  await save(); assert.deepEqual(readManifest(root).connections, [connection])
  connection.loginUrl = 'https://other.example.com/'; await save(); assert.throws(() => readManifest(root))
  connection.loginUrl = 'http://login.example.com/'; await save(); assert.throws(() => readManifest(root))
  connection.loginUrl = 'https://login.example.com/'; connection.hosts = ['*.example.com']; await save(); assert.throws(() => readManifest(root))
  connection.hosts = ['login.example.com']; manifest.connections.push({ ...connection }); await save(); assert.throws(() => readManifest(root))
})

test('hover panels must reference an HTML file inside the frontend and bounded dimensions', async t => {
  const root = await mkdtemp(join(tmpdir(), 'nexus-panel-test-')), web = join(root, 'web')
  t.after(() => rm(root, { recursive: true, force: true }))
  await mkdir(web)
  await writeFile(join(web, 'index.html'), '')
  await writeFile(join(web, 'panel.html'), '')
  await writeFile(join(root, 'outside.html'), '')
  await symlink(join(root, 'outside.html'), join(web, 'escape.html'))
  const manifest = { id: 'example', name: 'Exemple', version: '1.0.0', apiVersion: 1, frontend: 'web', hoverPanel: { entry: 'panel.html', width: 350, height: 160 } }
  const save = () => writeFile(join(root, 'qg-addon.json'), JSON.stringify(manifest))
  await save()
  assert.deepEqual(readManifest(root).hoverPanel, manifest.hoverPanel)
  for (const entry of ['../outside.html', 'escape.html', 'panel.html?query', '/panel.html']) {
    manifest.hoverPanel.entry = entry; await save(); assert.throws(() => readManifest(root))
  }
  manifest.hoverPanel.entry = 'panel.html'; manifest.hoverPanel.width = 601; await save()
  assert.throws(() => readManifest(root))
})

test('local add-ons install, run in their own service, survive a hub restart and preserve data on removal', async t => {
  const root = await mkdtemp(join(tmpdir(), 'qg-addon-test-')), addon = join(root, 'example'), web = join(addon, 'web'), settings = join(root, 'settings')
  t.after(() => rm(root, { recursive: true, force: true }))
  await mkdir(web, { recursive: true })
  await writeFile(join(web, 'index.html'), '<h1>Exemple</h1>')
  await writeFile(join(addon, 'server.mjs'), `import { writeFileSync } from 'node:fs'; import { join } from 'node:path'; export async function handleApi(req,res){ if(req.url !== '/api/addons/example/ping') return false; writeFileSync(join(process.env.QG_ADDON_DATA,'data.txt'),'saved'); res.end('pong'); return true } export async function beforeRestart(){return { running:['example'] }} export async function afterRestart(value){writeFileSync(join(process.env.QG_ADDON_DATA,'restored.json'),JSON.stringify(value))}`)
  await writeFile(join(addon, 'qg-addon.json'), JSON.stringify({ id:'example', name:'Exemple', version:'1.0.0', apiVersion:1, frontend:'web', backend:'server.mjs' }))
  const outside = join(root, 'outside'); await mkdir(outside); await symlink(outside, join(addon, 'escape'))
  const bad = JSON.parse(await readFile(join(addon, 'qg-addon.json'))); bad.frontend = 'escape'; await writeFile(join(addon, 'qg-addon.json'), JSON.stringify(bad))
  assert.throws(() => readManifest(addon))
  bad.frontend = 'web'; await writeFile(join(addon, 'qg-addon.json'), JSON.stringify(bad))
  let counter = 0
  async function hub() {
    const child = fork(fileURLToPath(new URL('./server.mjs', import.meta.url)), [], { env:{ ...process.env, QG_PROJECT_ROOT:process.cwd(), QG_SETTINGS_ROOT:settings, QG_SERVER_PORT:'0' }, stdio:['ignore','ignore','inherit','ipc'] })
    const wait = predicate => new Promise((resolve, reject) => {
      const timer = setTimeout(() => { cleanup(); reject(Error('Timeout')) }, 15000)
      const receive = value => { if (predicate(value)) { cleanup(); resolve(value) } }
      const exit = () => { cleanup(); reject(Error('Hub stopped')) }
      const cleanup = () => { clearTimeout(timer); child.off('message', receive); child.off('exit', exit) }
      child.on('message', receive); child.once('exit', exit)
    })
    const port = (await wait(value => Number.isInteger(value?.port))).port
    return { child, origin: `http://127.0.0.1:${port}`, async command(action, service) {
      const id = ++counter, pending = wait(value => value?.type === 'app-services-result' && value.id === id)
      child.send({ type:'app-services', id, action, service }); const result = await pending
      if (result.error) throw Error(result.error); return result.value
    }, async close() { const exit = new Promise(resolve => child.once('exit', resolve)); child.kill('SIGTERM'); await exit } }
  }
  let first = await hub()
  try {
    assert.equal((await first.command('listAddons')).length, 0)
    assert.equal((await first.command('addAddon', addon))[0].id, 'example')
    await assert.rejects(first.command('addAddon', addon))
    const address = await first.command('start', 'example')
    assert.equal(await (await fetch(address)).text(), '<h1>Exemple</h1>')
    assert.match((await fetch(address)).headers.get('content-security-policy'), new RegExp(`frame-ancestors ${first.origin}`))
    assert.equal(await (await fetch(`${address}/api/addons/example/ping`)).text(), 'pong')
    assert.equal((await fetch(`${address}/api/addons/example/ping`, { headers:{ origin:'https://evil.test' } })).status, 403)
    assert.equal((await first.command('snapshot')).find(x => x.id === 'example').status, 'running')
    await first.command('restart', 'example')
    assert.deepEqual(JSON.parse(await readFile(join(settings, 'addons-data/example/restored.json'), 'utf8')), { running:['example'] })
  } finally { await first.close() }
  const second = await hub()
  try {
    assert.equal((await second.command('listAddons'))[0].id, 'example')
    assert.equal((await second.command('start', 'example')).startsWith('http://127.0.0.1:'), true)
    await second.command('removeAddon', 'example')
    assert.deepEqual(await second.command('listAddons'), [])
    assert.equal(await readFile(join(settings, 'addons-data/example/data.txt'), 'utf8'), 'saved')
    await assert.rejects(second.command('start', 'example'))
  } finally { await second.close() }
})
