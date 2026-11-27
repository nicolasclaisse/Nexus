import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, access, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { runProcess } from './process.mjs'

const run = (script, options) => runProcess(process.execPath, ['-e', script], options)

test('process sends stdin and collects UTF-8 stdout and diagnostics', async () => {
  const result = await run("process.stdin.on('data', data => process.stdout.write(data)); console.error('diagnostic')", { input: 'été' })
  assert.deepEqual(result, { stdout: 'été', stderr: 'diagnostic\n' })
})

test('spawn failures and unsuccessful exits reject without losing diagnostics', async () => {
  await assert.rejects(runProcess('/nonexistent/qg-command', []), { code: 'ENOENT' })
  await assert.rejects(run("console.error('broken probe'); process.exitCode = 2"), error => error.stderr.includes('broken probe'))
})

test('bounds combined output and terminates timed out probes', async () => {
  await assert.rejects(run("process.stdout.write('x'.repeat(10000)); setInterval(() => {}, 1000)", { maxBytes: 100 }), /trop volumineuse/)
  await assert.rejects(run('setInterval(() => {}, 1000)', { timeout: 50 }), /interrompu/)
})

test('an already cancelled request never launches a process', async () => {
  const controller = new AbortController()
  controller.abort()
  await assert.rejects(runProcess('/nonexistent/qg-command', [], { signal: controller.signal }), { name: 'AbortError' })
})

test('cancellation kills a descendant ignoring TERM even after its wrapper exits', { skip: process.platform === 'win32' }, async t => {
  const root = await mkdtemp(join(tmpdir(), 'qg-process-test-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const ready = join(root, 'ready'), leaked = join(root, 'leaked')
  const grandchild = `process.on('SIGTERM', () => {}); require('node:fs').writeFileSync(${JSON.stringify(ready)}, 'ready'); setTimeout(() => require('node:fs').writeFileSync(${JSON.stringify(leaked)}, 'orphan'), 1400)`
  const parent = `require('node:child_process').spawn(process.execPath, ['-e', ${JSON.stringify(grandchild)}], { stdio: 'inherit' }); setInterval(() => {}, 1000)`
  const controller = new AbortController()
  const running = run(parent, { signal: controller.signal, timeout: 10_000 })
  // Attach rejection handling before aborting, including when setup fails.
  const stopped = assert.rejects(running, { name: 'AbortError' })
  t.after(() => controller.abort())
  let started = false
  for (let attempt = 0; attempt < 100; attempt++) {
    try { await access(ready); started = true; break } catch { await delay(20) }
  }
  assert.equal(started, true, 'descendant started')
  controller.abort()
  await stopped
  await delay(1600)
  await assert.rejects(access(leaked), { code: 'ENOENT' })
})
