import test from 'node:test'
import assert from 'node:assert/strict'
import { get, post, request } from './client.js'

test('GET forwards options and decodes JSON; empty 204 is supported', async t => {
  const signal = new AbortController().signal
  const fetch = t.mock.method(globalThis, 'fetch', async () => new Response('{"ready":true}'))
  assert.deepEqual(await get('/api/example', { signal }), { ready: true })
  assert.deepEqual(fetch.mock.calls[0].arguments, ['/api/example', { signal }])
  fetch.mock.mockImplementation(async () => new Response(null, { status: 204 }))
  assert.equal(await get('/api/example'), null)
})
test('JSON writes preserve POST/PATCH/DELETE and never retry', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => new Response('{}'))
  for (const method of ['POST', 'PATCH', 'DELETE']) {
    await post('/api/example', { id: 1 }, method)
    assert.deepEqual(fetch.mock.calls.at(-1).arguments, ['/api/example', { method, headers: { 'content-type': 'application/json' }, body: '{"id":1}' }])
  }
  fetch.mock.mockImplementation(async () => { throw new TypeError('Failed to fetch') })
  await assert.rejects(post('/api/example', {}), /Serveur local inaccessible/)
  assert.equal(fetch.mock.callCount(), 4)
})
test('HTTP errors retain status and full conflict payload for Plans', async t => {
  const payload = { message: 'Fichier modifié', current: { sections: [{ raw: 'contenu récent' }] } }
  t.mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify(payload), { status: 409, headers: { 'content-type': 'application/json' } }))
  await assert.rejects(get('/api/plans/section'), error => {
    assert.equal(error.message, 'Fichier modifié'); assert.equal(error.status, 409)
    assert.deepEqual(error.body, payload)
    return true
  })
})
test('both JSON error fields, text and empty/invalid error bodies are readable', async t => {
  const fetch = t.mock.method(globalThis, 'fetch')
  for (const [body, contentType, expected] of [
    ['{"error":"Accès refusé"}', 'application/json', 'Accès refusé'],
    ['erreur locale', 'text/plain', 'erreur locale'],
    ['', 'text/plain', 'HTTP 503'],
    ['null', 'application/json', 'HTTP 503'],
    ['{"broken"', 'application/json', '{"broken"'],
  ]) {
    fetch.mock.mockImplementation(async () => new Response(body, { status: 503, headers: { 'content-type': contentType } }))
    await assert.rejects(get('/api/example'), error => error.message === expected && error.status === 503)
  }
})
test('successful invalid JSON is explicit and cancellation is preserved', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => new Response('<html>not JSON</html>'))
  await assert.rejects(request('/api/example'), /Réponse JSON invalide/)
  const aborted = new DOMException('Cancelled', 'AbortError')
  fetch.mock.mockImplementation(async () => { throw aborted })
  await assert.rejects(get('/api/example'), error => error === aborted)
})

test('a cancellable email render forwards its signal without changing its JSON request', async t => {
  const controller = new AbortController()
  const fetch = t.mock.method(globalThis, 'fetch', async (_path, options) => {
    options.signal.throwIfAborted()
    return new Response('{}')
  })
  await post('/api/emails/render-one', { template: 'preview' }, 'POST', { signal: controller.signal })
  const options = fetch.mock.calls[0].arguments[1]
  assert.equal(options.signal, controller.signal)
  assert.equal(options.method, 'POST')
  assert.equal(options.body, '{"template":"preview"}')
  controller.abort()
  await assert.rejects(post('/api/emails/render-one', {}, 'POST', { signal: controller.signal }), { name: 'AbortError' })
  assert.equal(fetch.mock.callCount(), 2)
})
