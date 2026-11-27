import test from 'node:test'
import assert from 'node:assert/strict'
import { beforeRestart, afterRestart } from './index.mjs'

test('restart saves active processes, stops known instances and restores them', async () => {
  const calls = []
  const launcher = {
    listProjects: async () => [{ id: 'dev-b' }],
    stop: async id => calls.push(`stop:${id}`),
    start: async id => { calls.push(`start:${id}`); return { instance: { url: 'http://localhost:1234' } } },
  }
  const discover = async () => [{ id:'12:1234', projectId:'dev-b', name:'Dev B', url:'http://localhost:1234' }, { id:'13:1235', projectId:null }]
  const fetcher = async (url, options) => {
    if (!options.method) return Response.json({ data: [{ name:'example-api', is_running:true }, { name:'other', is_running:false }] })
    calls.push(`process:${new URL(url).pathname}`); return Response.json({ ok:true })
  }
  const snapshot = await beforeRestart({ launcher, discover, fetcher })
  assert.deepEqual(calls, ['stop:12:1234'])
  await afterRestart(snapshot, { launcher, fetcher })
  assert.deepEqual(calls, ['stop:12:1234', 'start:dev-b', 'process:/shell/start/example-api'])
})

test('snapshot failure leaves every instance running', async () => {
  let stopped = false
  const launcher = { listProjects: async () => [], stop: async () => { stopped = true } }
  const discover = async () => [{ id:'12:1234', projectId:'dev-b', name:'Dev B', url:'http://localhost:1234' }]
  await assert.rejects(beforeRestart({ launcher, discover, fetcher: async () => new Response('', { status:503 }) }), /Impossible de lire/)
  assert.equal(stopped, false)
})
