import test from 'node:test'
import assert from 'node:assert/strict'
import { Readable } from 'node:stream'
import { createStopper } from './stop.mjs'
import { createHandler } from './index.mjs'

const instance = { id: '123:52810', pid: 123, port: 52810, name: 'Dev', projectId: 'dev-launcher' }
const setup = (options = {}) => {
  const signals = []
  let alive = true
  const stop = createStopper({
    discover: async () => [instance],
    identity: async () => alive ? 'original process' : null,
    signal: (...args) => { signals.push(args); alive = false },
    ...options,
  })
  return { stop, signals }
}

test('stop targets the verified DevDash only and waits until it has exited', async () => {
  const { stop, signals } = setup()
  assert.deepEqual(await stop(instance.id), { stopped: instance.id, pid: 123, port: 52810 })
  assert.deepEqual(signals, [[123, 'SIGTERM']])
})

test('invalid, vanished, unrelated and QG instances can never receive a signal', async () => {
  for (const id of [null, {}, '', '0:52810', '123:0', '123:65536', '1e2:52810', '999999999999:1', '123:52810;anything']) {
    const { stop, signals } = setup()
    await assert.rejects(stop(id), { status: 400 })
    assert.deepEqual(signals, [])
  }
  for (const found of [[], [{ ...instance, id: '124:52810', pid: 124 }], [{ ...instance, name: 'QG' }], [{ ...instance, projectId: 'qg' }]]) {
    const { stop, signals } = setup({ discover: async () => found })
    await assert.rejects(stop(instance.id), { status: 409 })
    assert.deepEqual(signals, [])
  }
  const { stop, signals } = setup()
  await assert.rejects(stop(`${process.pid}:52810`), { status: 409 })
  assert.deepEqual(signals, [])
})

test('a reused PID during verification is refused before signalling', async () => {
  let reads = 0
  const { stop, signals } = setup({ identity: async () => ++reads === 1 ? 'original' : 'replacement' })
  await assert.rejects(stop(instance.id), { status: 409 })
  assert.deepEqual(signals, [])
})

test('a hanging shutdown is reported without force-killing and PID replacement is left alone', async () => {
  const signals = []
  const hanging = setup({ identity: async () => 'original', signal: (...args) => signals.push(args), timeout: 10 })
  await assert.rejects(hanging.stop(instance.id), { status: 504 })
  assert.deepEqual(signals, [[123, 'SIGTERM']])
  let reads = 0
  const replaced = setup({ identity: async () => ++reads <= 2 ? 'original' : 'replacement' })
  await replaced.stop(instance.id)
  assert.deepEqual(replaced.signals, [[123, 'SIGTERM']])
})

test('HTTP stop accepts a verified instance ID only and rejects cross-site callers', async () => {
  const stops = []
  const handler = createHandler({ stop: async id => { stops.push(id); return { stopped: id } } })
  const request = async (body, headers = { host: 'localhost:7777' }, method = 'POST') => {
    const req = Readable.from([body])
    Object.assign(req, { url: '/api/devdash/stop', method, headers })
    let status, result
    await handler(req, { setHeader() {}, writeHead(code) { status = code }, end(text) { result = JSON.parse(text) } })
    return { status, result }
  }
  for (const headers of [{ host: 'evil.example' }, { host: 'localhost:7777', origin: 'https://evil.example' }, { host: 'localhost:7777', 'sec-fetch-site': 'cross-site' }]) {
    assert.equal((await request('{"instanceId":"123:52810"}', headers)).status, 403)
  }
  for (const body of ['null', '{}', 'invalid', '{"instanceId":"123:52810","pid":123}', '{"instanceId":"123:77777"}', 'x'.repeat(1100)]) {
    assert.equal((await request(body)).status, 400)
  }
  assert.equal((await request('', undefined, 'GET')).status, 405)
  assert.deepEqual(stops, [])
  assert.equal((await request('{"instanceId":"123:52810"}')).status, 200)
  assert.deepEqual(stops, ['123:52810'])
})

test('a discovery started before shutdown cannot put the stopped instance back in the cache', async () => {
  let resolveOld, started
  const old = new Promise(resolve => { resolveOld = resolve })
  const discovering = new Promise(resolve => { started = resolve })
  let calls = 0
  const handler = createHandler({
    listProjects: async () => [],
    stop: async id => ({ stopped: id }),
  }, async () => {
    calls++
    if (calls === 1) { started(); return old }
    return []
  })
  const request = async (url, body) => {
    const req = Readable.from(body ? [JSON.stringify(body)] : [])
    Object.assign(req, { url, method: body ? 'POST' : 'GET', headers: { host: 'localhost:7777' } })
    let status, result
    await handler(req, { setHeader() {}, writeHead(code) { status = code }, end(text) { result = JSON.parse(text) } })
    assert.equal(status, 200)
    return result
  }
  const listing = request('/api/devdash/instances')
  await discovering
  await request('/api/devdash/stop', { instanceId: instance.id })
  resolveOld([instance])
  assert.deepEqual(await listing, [])
  assert.equal(calls, 2)
  assert.deepEqual(await request('/api/devdash/instances'), [])
  assert.equal(calls, 2)
})
