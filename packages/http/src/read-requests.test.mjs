import test from 'node:test'
import assert from 'node:assert/strict'
import { ReadRequests } from './read-requests.js'

test('a superseded selection is aborted and cannot overwrite the latest response', async () => {
  const reads = new ReadRequests()
  const first = reads.start('customer'), second = reads.start('customer')
  let displayed = null
  await Promise.resolve().then(() => { if (second.current()) displayed = 'new customer' })
  await Promise.resolve().then(() => { if (first.current()) displayed = 'old customer' })
  first.finish()
  assert.equal(first.signal.aborted, true)
  assert.equal(second.current(), true)
  assert.equal(displayed, 'new customer')
})

test('independent reads stay active until navigation/unmount closes all lanes', () => {
  const reads = new ReadRequests()
  const catalog = reads.start('catalog'), detail = reads.start('detail')
  assert.equal(catalog.current(), true)
  reads.close()
  assert.equal(catalog.signal.aborted, true)
  assert.equal(detail.current(), false)
  assert.equal(reads.start('late response').signal.aborted, true)
  reads.open()
  assert.equal(reads.start('remounted').current(), true)
})
