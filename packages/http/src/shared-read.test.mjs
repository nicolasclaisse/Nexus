import test from 'node:test'
import assert from 'node:assert/strict'
import { createSharedRead } from './shared-read.mjs'

const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done }); return { promise, resolve } }

test('coalesces readers and keeps work alive when just one reader cancels', async () => {
  const read = createSharedRead(), result = deferred()
  const a = new AbortController(), b = new AbortController()
  let calls = 0, workSignal
  const produce = signal => { calls++; workSignal = signal; return result.promise }
  const first = read('render', produce, a.signal), second = read('render', produce, b.signal)
  const cancelled = assert.rejects(first, { name: 'AbortError' })
  await Promise.resolve()
  a.abort()
  await cancelled
  assert.equal(workSignal.aborted, false)
  result.resolve('html')
  assert.equal(await second, 'html')
  assert.equal(calls, 1)
})

test('last reader cancels the producer and a later reader starts fresh work', async () => {
  const read = createSharedRead(), oldResult = deferred(), newResult = deferred()
  const controller = new AbortController()
  let oldSignal
  const first = read('render', signal => { oldSignal = signal; return oldResult.promise }, controller.signal)
  const cancelled = assert.rejects(first, { name: 'AbortError' })
  await Promise.resolve()
  controller.abort()
  await cancelled
  assert.equal(oldSignal.aborted, true)
  const second = read('render', () => newResult.promise)
  oldResult.resolve('stale')
  await Promise.resolve()
  const third = read('render', () => { throw new Error('must reuse new work') })
  newResult.resolve('fresh')
  assert.deepEqual(await Promise.all([second, third]), ['fresh', 'fresh'])
})
