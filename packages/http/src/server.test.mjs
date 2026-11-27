import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { readJsonBody, isLocalRequest, apiPlugin } from './server.mjs'

test('JSON reader preserves UTF-8 across chunk boundaries and removes listeners', async () => {
  const req = new EventEmitter()
  const promise = readJsonBody(req)
  const body = Buffer.from('{"name":"été €"}')
  for (const byte of body) req.emit('data', Buffer.from([byte]))
  req.emit('end')
  assert.deepEqual(await promise, { name: 'été €' })
  for (const event of ['data', 'end', 'error', 'aborted']) assert.equal(req.listenerCount(event), 0)
})
test('size limit counts bytes and discards further data after rejection', async () => {
  const req = new EventEmitter()
  const promise = readJsonBody(req, { limit: 4, tooLargeMessage: 'Trop grand' })
  const rejected = assert.rejects(promise, /Trop grand/)
  req.emit('data', Buffer.from('"€"')) // 5 bytes, but only 3 characters.
  for (let i = 0; i < 20; i++) req.emit('data', Buffer.alloc(1000))
  req.emit('end')
  await rejected
  assert.equal(req.listenerCount('data'), 0)
})
test('invalid JSON, stream errors and aborted requests reject cleanly', async () => {
  for (const event of ['end', 'error', 'aborted']) {
    const req = new EventEmitter()
    const promise = readJsonBody(req, { invalidMessage: 'JSON invalide' })
    const rejected = assert.rejects(promise, event === 'end' ? /JSON invalide/ : event === 'aborted' ? /interrompue/ : /stream failure/)
    req.emit(event, event === 'error' ? new Error('stream failure') : undefined)
    await rejected
    for (const name of ['data', 'end', 'error', 'aborted']) assert.equal(req.listenerCount(name), 0)
  }
  assert.throws(() => readJsonBody(new EventEmitter(), { limit: 0 }), RangeError)
})
test('local guard accepts loopback only and rejects cross-site origins', () => {
  for (const host of ['localhost:7777', '127.0.0.1:7782', '[::1]:7783']) {
    assert.equal(isLocalRequest({ headers: { host, origin: `http://${host}` } }), true)
  }
  for (const headers of [{ host: 'example.org' }, { host: 'localhost.evil:7777' },
    { host: 'localhost:7777', origin: 'http://localhost:8888' },
    { host: 'localhost:7777', 'sec-fetch-site': 'cross-site' }]) assert.equal(isLocalRequest({ headers }), false)
})
test('shared Vite middleware guards API calls, forwards assets and delegates errors', async t => {
  let middleware
  const handler = t.mock.fn(async () => true)
  apiPlugin('example-api', handler).configureServer({ middlewares: { use(fn) { middleware = fn } } })
  const response = () => ({ writeHead(code) { this.status = code }, end(body) { this.body = body } })
  const next = t.mock.fn()
  const blocked = response()
  await middleware({ url: '/api/example', headers: { host: 'evil.test' } }, blocked, next)
  assert.equal(blocked.status, 403); assert.equal(handler.mock.callCount(), 0)
  await middleware({ url: '/api/example', headers: { host: 'localhost:7777' } }, response(), next)
  assert.equal(handler.mock.callCount(), 1); assert.equal(next.mock.callCount(), 0)
  handler.mock.mockImplementation(async () => false)
  await middleware({ url: '/assets/app.js', headers: {} }, response(), next)
  assert.equal(next.mock.callCount(), 1)
  const error = new Error('handler failure')
  handler.mock.mockImplementation(async () => { throw error })
  await middleware({ url: '/api/example', headers: { host: 'localhost:7777' } }, response(), next)
  assert.equal(next.mock.calls.at(-1).arguments[0], error)
})
