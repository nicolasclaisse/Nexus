import test from 'node:test'
import assert from 'node:assert/strict'
import { normalizeOrder, moveApp } from './rail-order.js'

const ids = ['db', 'emails', 'plans', 'stripe']

test('restores a custom order and appends new apps', () => {
  assert.deepEqual(normalizeOrder(['plans', 'db'], ids), ['plans', 'db', 'emails', 'stripe'])
})
test('ignores obsolete apps, duplicates and invalid saved values', () => {
  assert.deepEqual(normalizeOrder(['boss', 'plans', 'plans', null], ids), ['plans', 'db', 'emails', 'stripe'])
  for (const value of [null, {}, 'db']) assert.deepEqual(normalizeOrder(value, ids), ids)
})
test('moves before or after a target in both directions without mutating', () => {
  assert.deepEqual(moveApp(ids, 'stripe', 'db'), ['stripe', 'db', 'emails', 'plans'])
  assert.deepEqual(moveApp(ids, 'db', 'plans', true), ['emails', 'plans', 'db', 'stripe'])
  assert.deepEqual(moveApp(ids, 'emails', 'plans', true), ['db', 'plans', 'emails', 'stripe'])
  assert.deepEqual(moveApp(ids, 'stripe', 'emails', true), ['db', 'emails', 'stripe', 'plans'])
  assert.deepEqual(ids, ['db', 'emails', 'plans', 'stripe'])
})
test('invalid or unchanged moves leave the list intact', () => {
  assert.equal(moveApp(ids, 'db', 'db'), ids)
  assert.equal(moveApp(ids, 'boss', 'db'), ids)
  assert.equal(moveApp(ids, 'db', 'boss'), ids)
})
