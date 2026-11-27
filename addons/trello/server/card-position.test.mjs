import test from 'node:test'
import assert from 'node:assert/strict'
import { positionForDrop } from '../src/card-position.js'

test('computes positions between cards and in empty lists without changing other cards', () => {
  const lists = [{ id: 'a', cards: [{ id: 'a1', pos: 10 }, { id: 'a2', pos: 20 }, { id: 'a3', pos: 30 }] }, { id: 'b', cards: [{ id: 'b1', pos: 10 }, { id: 'b2', pos: 30 }] }, { id: 'empty', cards: [] }]
  assert.deepEqual(positionForDrop(lists, 'a1', 'a', 'b', 'b2'), { listId: 'b', pos: 20 })
  assert.deepEqual(positionForDrop(lists, 'a1', 'a', 'b', 'b1'), { listId: 'b', pos: 'top' })
  assert.deepEqual(positionForDrop(lists, 'a1', 'a', 'empty'), { listId: 'empty', pos: 'top' })
  assert.deepEqual(positionForDrop(lists, 'a1', 'a', 'a', 'a2', true), { pos: 25 })
  assert.deepEqual(positionForDrop(lists, 'a1', 'a', 'a'), { pos: 'bottom' })
  assert.equal(positionForDrop(lists, 'a1', 'a', 'a', 'a2'), null)
  assert.equal(positionForDrop(lists, 'a1', 'a', 'a', 'a1'), null)
  assert.equal(positionForDrop(lists, 'a1', 'a', 'missing'), null)
})
