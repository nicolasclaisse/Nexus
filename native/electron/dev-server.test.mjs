import test from 'node:test'
import assert from 'node:assert/strict'
import { fork } from 'node:child_process'
import { once } from 'node:events'
import { fileURLToPath } from 'node:url'
import { normalizeMiniLayout, miniBounds } from './policy.mjs'

test('live mini layout is bounded and preserves viewport clamping', () => {
  assert.deepEqual(normalizeMiniLayout({ width: Infinity, height: -10, gap: 1000, offsetY: NaN }), {
    width: 440, height: 100, gap: 80, offsetY: 0, margin: 8,
  })
  assert.deepEqual(miniBounds({ x: 8, y: 250, width: 36, height: 46 }, { width: 900, height: 620 }, 1,
    { width: 360, height: 200, gap: 12, offsetY: 20 }), { x: 56, y: 193, width: 360, height: 200 })
})

test('mini dev server starts on demand, serves React HMR and stops without stopping QG', { timeout: 25000 }, async () => {
  const child = fork(fileURLToPath(new URL('./server.mjs', import.meta.url)), [], {
    env: { ...process.env, QG_PROJECT_ROOT: fileURLToPath(new URL('../../', import.meta.url)) },
    stdio: ['ignore', 'ignore', 'pipe', 'ipc'], execArgv: [],
  })
  let errors = ''
  child.stderr.on('data', chunk => { errors += chunk })
  try {
    const [ready] = await once(child, 'message', { signal: AbortSignal.timeout(5000) })
    assert.ok(ready.port, errors)
    const request = async (id, enabled) => {
      const result = once(child, 'message', { signal: AbortSignal.timeout(10000) })
      child.send({ type: 'mini-dev', id, enabled })
      const [message] = await result.catch(error => { throw new Error(errors || error.message) })
      assert.equal(message.id, id)
      assert.equal(message.error, undefined, message.error)
      return message.origin
    }
    const devOrigin = await request(1, true)
    assert.match(devOrigin, /^http:\/\/127\.0\.0\.1:\d+$/)
    const html = await (await fetch(`${devOrigin}/music-mini`)).text()
    assert.ok(html.includes('/@vite/client'), html.slice(0, 200))
    const component = await (await fetch(`${devOrigin}/src/MusicMiniPlayer.jsx`)).text()
    assert.ok(component.includes('$RefreshReg$'))
    assert.equal(await request(2, true), devOrigin)
    assert.equal(await request(3, false), null)
    await assert.rejects(fetch(devOrigin))
    assert.equal((await fetch(`http://127.0.0.1:${ready.port}/music-mini`)).status, 200)
  } finally {
    const exited = once(child, 'exit')
    child.kill('SIGTERM')
    await exited
  }
})
