import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, symlink, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer } from 'node:http'
import { Readable } from 'node:stream'
import { createLauncher } from './launch.mjs'
import { createHandler, beforeRestart, afterRestart } from './index.mjs'

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'qg devdash '))
  t.after(() => rm(root, { recursive: true, force: true }))
  const command = join(root, 'devdash.js')
  await writeFile(command, `#!${process.execPath}
const http = require('node:http')
const fs = require('node:fs')
const config = JSON.parse(fs.readFileSync(process.argv[2] + '/devdash.config.json'))
let running = false
const server = http.createServer((req, res) => {
  res.setHeader('content-type', 'application/json')
  if (req.url === '/fixture-path') { res.end(JSON.stringify({ path: process.env.PATH })); return }
  if (req.url === '/shell/start/fixture' && req.method === 'POST') { running = true; res.end('{}'); return }
  res.end(JSON.stringify(req.url === '/api/config'
    ? { name: config.name, groups: [], hasS3: false, serviceGroups: {} }
    : { data: [{ name: 'fixture', is_running: running }] }))
}).listen(Number(process.env.SERVER_PORT), '127.0.0.1')
process.on('SIGTERM', () => server.close(() => process.exit(0)))
`, { mode: 0o755 })
  const server = createServer()
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const port = server.address().port
  await new Promise(resolve => server.close(resolve))
  const project = join(root, 'alpha')
  await mkdir(project)
  await writeFile(join(project, 'processes.json'), '[]')
  await writeFile(join(project, 'devdash.config.json'), JSON.stringify({ name: 'Fixture DevDash', serverPort: port }))
  const launcher = createLauncher({ projectsRoot: root, logsDir: join(root, 'logs'), command, timeout: 10_000 })
  return { root, project, port, command, launcher }
}

test('catalog accepts configured projects only and never follows a directory symlink', async (t) => {
  const { root, project, launcher } = await fixture(t)
  await symlink(project, join(root, 'linked'))
  await mkdir(join(root, 'invalid'))
  await writeFile(join(root, 'invalid/devdash.config.json'), '{"name":"bad","serverPort":70000}')
  await mkdir(join(root, 'qg'))
  await writeFile(join(root, 'qg/processes.json'), '[]')
  await writeFile(join(root, 'qg/devdash.config.json'), '{"name":"QG","serverPort":52900}')
  const projects = await launcher.listProjects()
  assert.deepEqual(projects.map(project => project.id), ['alpha'])
  await assert.rejects(launcher.start('../alpha'), { status: 404 })
  await assert.rejects(launcher.start('qg'), { status: 404 })
})

test('lifecycle restart restores a real launched instance and its active service', async t => {
  const { launcher, port } = await fixture(t)
  let pid
  t.after(() => { if (pid) { try { process.kill(pid, 'SIGTERM') } catch {} } })
  const first = await launcher.start('alpha'); pid = first.instance.pid
  await fetch(`http://127.0.0.1:${port}/shell/start/fixture`, { method:'POST' })
  const snapshot = await beforeRestart({ launcher })
  assert.deepEqual(snapshot.map(({ projectId, processes }) => ({ projectId, processes })), [{ projectId:'alpha', processes:['fixture'] }])
  await afterRestart(snapshot, { launcher })
  const processes = await (await fetch(`http://127.0.0.1:${port}/api/processes`)).json()
  assert.equal(processes.data[0].is_running, true)
  const next = await launcher.start('alpha'); pid = next.instance.pid
  assert.notEqual(pid, first.instance.pid)
})

test('Dev comes first, followed by the numbered environments in numeric order', async (t) => {
  const { root, project, port, launcher } = await fixture(t)
  await writeFile(join(project, 'devdash.config.json'), JSON.stringify({ name: 'Example Dev 5', serverPort: port }))
  for (const [id, name] of [['dev-b', 'Example Dev 2'], ['dev-j', 'Example Dev 10'], ['dev-launcher', 'Example Dev']]) {
    await mkdir(join(root, id))
    await writeFile(join(root, id, 'processes.json'), '[]')
    await writeFile(join(root, id, 'devdash.config.json'), JSON.stringify({ name, serverPort: port }))
  }
  assert.deepEqual((await launcher.listProjects()).map(project => project.id), ['dev-launcher', 'dev-b', 'alpha', 'dev-j'])
})

test('real background launch coalesces concurrent requests and reuses an existing process', async (t) => {
  const { launcher, port } = await fixture(t)
  let pid
  t.after(() => { if (pid) { try { process.kill(pid, 'SIGTERM') } catch {} } })
  const [first, second] = await Promise.all([launcher.start('alpha'), launcher.start('alpha')])
  pid = first.instance.pid
  assert.equal(first.reused, false)
  assert.equal(second.instance.pid, pid)
  assert.equal(first.instance.projectId, 'alpha')
  assert.equal(first.instance.running, 0)
  const path = (await (await fetch(`http://127.0.0.1:${port}/fixture-path`)).json()).path.split(':')
  assert.ok(path.includes('/opt/homebrew/bin'))
  assert.ok(path.includes('/usr/local/bin'))
  const third = await launcher.start('alpha')
  assert.equal(third.reused, true)
  assert.equal(third.instance.pid, pid)
})

test('an occupied port is refused without stopping its process', async (t) => {
  const { launcher, port } = await fixture(t)
  const other = createServer((req, res) => res.end('another app'))
  await new Promise(resolve => other.listen(port, '127.0.0.1', resolve))
  t.after(() => new Promise(resolve => other.close(resolve)))
  await assert.rejects(launcher.start('alpha'), { status: 409 })
  assert.equal(await (await fetch(`http://127.0.0.1:${port}`)).text(), 'another app')
})

test('startup failure is reported and does not poison the next attempt', async (t) => {
  const { launcher, command } = await fixture(t)
  await writeFile(command, `#!${process.execPath}\nprocess.exit(1)\n`, { mode: 0o755 })
  for (let attempt = 0; attempt < 2; attempt++) {
    await assert.rejects(launcher.start('alpha'), { status: 503 })
  }
})

test('HTTP launch accepts only a known project id and rejects cross-site mutations', async () => {
  const launches = []
  const handler = createHandler({
    listProjects: async () => [{ id: 'alpha', name: 'Alpha', port: 52800, root: '/private/project' }],
    start: async (id) => { launches.push(id); return { instance: { id: '42:52800' }, reused: false } },
  })
  const request = async (body, headers = { host: 'localhost:7777' }, url = '/api/devdash/start', method = 'POST') => {
    const req = Readable.from([body])
    Object.assign(req, { url, method, headers })
    let status, result
    await handler(req, { setHeader() {}, writeHead(code) { status = code }, end(text) { result = JSON.parse(text) } })
    return { status, result }
  }
  for (const headers of [{ host: 'evil.example' }, { host: 'localhost:7777', origin: 'https://evil.example' },
    { host: 'localhost:7777', 'sec-fetch-site': 'cross-site' }]) {
    assert.equal((await request('{"projectId":"alpha"}', headers)).status, 403)
  }
  for (const body of ['null', '{}', 'invalid', '{"projectId":"alpha","command":"touch /tmp/unsafe"}', 'x'.repeat(1100)]) {
    assert.equal((await request(body)).status, 400)
  }
  assert.deepEqual(launches, [])
  assert.equal((await request('{"projectId":"alpha"}')).status, 200)
  assert.deepEqual(launches, ['alpha'])
  const catalog = await request('', undefined, '/api/devdash/projects', 'GET')
  assert.equal(catalog.status, 200)
  assert.equal('root' in catalog.result[0], false)
})

test('a launched fixture stops, duplicate stops coalesce, and the project can restart', async t => {
  const { launcher, port } = await fixture(t)
  let pid
  t.after(() => { if (pid) { try { process.kill(pid, 'SIGTERM') } catch {} } })
  const first = await launcher.start('alpha')
  pid = first.instance.pid
  const [a, b] = await Promise.all([launcher.stop(first.instance.id), launcher.stop(first.instance.id)])
  assert.equal(a.stopped, first.instance.id)
  assert.deepEqual(b, a)
  await assert.rejects(fetch(`http://127.0.0.1:${port}`))
  await assert.rejects(launcher.stop(first.instance.id), { status: 409 })
  const next = await launcher.start('alpha')
  pid = next.instance.pid
  assert.notEqual(next.instance.pid, first.instance.pid)
  assert.equal(next.instance.port, port)
})
