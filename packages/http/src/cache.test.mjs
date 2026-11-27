import test from 'node:test'
import assert from 'node:assert/strict'
import { BoundedCache } from './cache.mjs'

test('evicts least recently used entries and preserves recently read entries', () => {
  const cache = new BoundedCache({ maxEntries: 2 })
  cache.set('a', 1).set('b', 2)
  assert.equal(cache.get('a'), 1)
  cache.set('c', 3)
  assert.deepEqual([...cache.keys()], ['a', 'c'])
  assert.equal(cache.get('b'), undefined)
})

test('expires reads and discards expired values when storing another response', () => {
  let now = 0
  const cache = new BoundedCache({ ttl: 10, now: () => now })
  cache.set('a', 1).set('b', 2)
  now = 10
  assert.equal(cache.has('a'), false)
  cache.set('c', 3)
  assert.deepEqual([...cache.keys()], ['c'])
})

test('bounds bytes including Unicode and does not retain an oversized response', () => {
  const cache = new BoundedCache({ maxBytes: 20 })
  cache.set('a', 'ééé').set('b', 'ééé').set('c', 'ééé')
  assert.ok(cache.bytes <= 20)
  assert.equal(cache.get('a'), undefined)
  cache.set('huge', 'x'.repeat(100))
  assert.equal(cache.has('huge'), false)
  cache.set('b', 'ok')
  cache.delete('c')
  cache.delete('b')
  assert.equal(cache.bytes, 0)
})
