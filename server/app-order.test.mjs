import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createAppOrderHandler } from './app-order.mjs'

test('app order persists across sessions and initialization never resets another page', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'qg-order-'))
  const file = join(directory, 'settings', 'order.json')
  let handler = createAppOrderHandler(file)
  const server = createServer(async (req, res) => {
    try { if (!await handler(req, res)) { res.writeHead(404); res.end() } }
    catch { res.writeHead(500); res.end() }
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(async () => {
    await new Promise(resolve => server.close(resolve))
    await rm(directory, { recursive: true, force: true })
  })
  const request = async (method = 'GET', order) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/app-order`, {
      method, ...(order === undefined ? {} : {
        headers: { 'content-type': 'application/json' }, body: JSON.stringify({ order }),
      }),
    })
    return { status: response.status, body: await response.json() }
  }
  assert.deepEqual((await request()).body, { order: null })
  const first = ['origin', 'plans', 'devdash']
  const second = ['plans', 'devdash', 'origin']
  const initializations = await Promise.all([request('POST', first), request('POST', second)])
  assert.deepEqual(initializations[0].body.order, initializations[1].body.order)
  assert.ok([first, second].some(order => JSON.stringify(order) === JSON.stringify(initializations[0].body.order)))
  assert.deepEqual((await request('PUT', second)).body.order, second)
  assert.deepEqual((await request('POST', first)).body.order, second)
  handler = createAppOrderHandler(file)
  assert.deepEqual((await request()).body.order, second)
  for (const invalid of [null, [], ['plans', 'plans'], ['../private'], [12], Array(101).fill('plans')]) {
    assert.equal((await request('PUT', invalid)).status, 400)
    assert.deepEqual((await request()).body.order, second)
  }
  assert.equal((await request('DELETE')).status, 405)
})
