import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fork, execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { createHash } from 'node:crypto'
import { installOfficialAddon } from './official-addons.mjs'

test('official DevDash add-on installs independently, serves its UI and uses its project settings for DevDash and Ports', { timeout: 30000 }, async t => {
  execFileSync(process.execPath, ['scripts/build-devdash-release.mjs'], { cwd: process.cwd(), stdio: 'ignore' })
  const root = await mkdtemp(join(tmpdir(), 'qg-devdash-addon-')), settings = join(root, 'settings'), projects = join(root, 'projects'), project = join(projects, 'example')
  t.after(() => rm(root, { recursive: true, force: true }))
  await mkdir(project, { recursive: true })
  await writeFile(join(project, 'devdash.config.json'), JSON.stringify({ name: 'Test', serverPort: 51234, ports: [{port:51235,label:'test'}] }))
  await writeFile(join(project, 'processes.json'), '[]')
  const version = JSON.parse(await readFile(join(process.cwd(), 'addons/devdash/qg-addon.json'))).version
  const archive = await readFile(join(process.cwd(), `.release/devdash-${version}.zip`))
  const asset = { name:`devdash-${version}.zip`, browser_download_url:`https://github.com/nicolasclaisse/Nexus/releases/download/addon/devdash/v${version}/devdash-${version}.zip`, digest:`sha256:${createHash('sha256').update(archive).digest('hex')}` }
  const fetcher = async url => url.startsWith('https://api.github.com/') ? Response.json([{ tag_name:`addon/devdash/v${version}`, assets:[asset] }]) : new Response(archive)
  const installed = await installOfficialAddon('devdash', join(root, 'official'), fetcher)
  const child = fork(fileURLToPath(new URL('./server.mjs', import.meta.url)), [], { env: { ...process.env, QG_PROJECT_ROOT: process.cwd(), QG_SETTINGS_ROOT: settings, QG_WORKSPACE_ROOT: process.cwd(), QG_SERVER_PORT: '0' }, stdio:['ignore','ignore','inherit','ipc'] })
  const wait = predicate => new Promise((resolve, reject) => {
    const timer = setTimeout(() => { cleanup(); reject(Error('Timeout')) }, 15000)
    const handler = value => { if (predicate(value)) { cleanup(); resolve(value) } }
    const exit = () => { cleanup(); reject(Error('Hub stopped')) }
    const cleanup = () => { clearTimeout(timer); child.off('message',handler); child.off('exit',exit) }
    child.on('message',handler); child.once('exit',exit)
  })
  let id = 0
  const command = async (action, service) => { const seq = ++id, pending = wait(value => value?.type === 'app-services-result' && value.id === seq); child.send({type:'app-services',id:seq,action,service}); const result = await pending; if (result.error) throw Error(result.error); return result.value }
  try {
    await wait(value => Number.isInteger(value?.port))
    assert.equal((await command('listAddons')).length, 0)
    await command('addAddon', installed)
    const origin = await command('start','devdash')
    assert.equal((await fetch(origin)).status, 200)
    const update = await fetch(`${origin}/api/devdash/settings`, { method:'PUT', headers:{ 'content-type':'application/json', origin }, body:JSON.stringify({ projectsRoot:projects, command:'' }) })
    assert.equal(update.status, 200)
    assert.equal((await fetch(`${origin}/api/devdash/projects`).then(r => r.json()))[0].id, 'example')
    const ports = await fetch(`${origin}/api/ports`).then(r => r.json())
    assert.ok(ports.projects.some(x => x.id === 'example'))
    assert.ok(ports.rows.some(x => x.port === 51235))
    assert.equal(JSON.parse(await readFile(join(settings,'addons-data/devdash/devdash.json'),'utf8')).projectsRoot, await (await import('node:fs/promises')).realpath(projects))
    const choice = await fetch(`${origin}/api/devdash/selection`, { method:'PUT', headers:{ 'content-type':'application/json', origin }, body:JSON.stringify({ choice:'project:example' }) })
    assert.equal(choice.status, 200)
    await command('stop','devdash')
    assert.equal((await command('snapshot')).find(x => x.id === 'devdash').status, 'stopped')
    const restarted = await command('start','devdash')
    assert.equal((await fetch(`${restarted}/api/devdash/selection`).then(r => r.json())).choice, 'project:example')
    await command('removeAddon','devdash')
    assert.equal((await command('listAddons')).length, 0)
    assert.ok(await readFile(join(settings,'addons-data/devdash/devdash.json'),'utf8'))
  } finally { const stopped = new Promise(resolve => child.once('exit', resolve)); child.kill('SIGTERM'); await stopped }
})
