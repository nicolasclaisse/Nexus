import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fork } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

test('empty hub stays available and its own service cannot be stopped', async t => {
  const settings = await mkdtemp(join(tmpdir(), 'nexus-hub-'))
  t.after(() => rm(settings, { recursive:true, force:true }))
  const child = fork(fileURLToPath(new URL('./server.mjs', import.meta.url)), [], { env:{ ...process.env, QG_PROJECT_ROOT:process.cwd(), QG_SETTINGS_ROOT:settings, QG_SERVER_PORT:'0' }, stdio:['ignore','ignore','inherit','ipc'] })
  const wait = predicate => new Promise((resolve, reject) => {
    const timer = setTimeout(() => { cleanup(); reject(Error('Timeout')) }, 15000)
    const receive = value => { if (predicate(value)) { cleanup(); resolve(value) } }
    const exit = () => { cleanup(); reject(Error('Hub stopped')) }
    const cleanup = () => { clearTimeout(timer); child.off('message', receive); child.off('exit', exit) }
    child.on('message', receive); child.once('exit', exit)
  })
  try {
    const { port } = await wait(value => Number.isInteger(value?.port))
    assert.equal((await fetch(`http://127.0.0.1:${port}/health`)).status, 200)
    assert.equal((await fetch(`http://127.0.0.1:${port}/api/veille/prs`)).status, 404)
    const pending = wait(value => value?.type === 'app-services-result' && value.id === 1)
    child.send({ type:'app-services', id:1, action:'stop', service:'api' })
    assert.match((await pending).error, /inconnu/)
  } finally { const stopped = new Promise(resolve => child.once('exit', resolve)); child.kill('SIGTERM'); await stopped }
})
