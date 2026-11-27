import test from 'node:test'
import assert from 'node:assert/strict'
import { shortDate, timeAgo } from './format.js'

test('shared relative dates keep the existing app labels', () => {
  const now = Date.UTC(2026, 9, 12)
  for (const [days, label] of [[0, "aujourd'hui"], [1, 'hier'], [7, '7 j'], [30, '1 mois'], [364, '12 mois'], [365, '1 an'], [730, '2 ans']]) {
    assert.equal(timeAgo(now - days * 86400000, now), label)
  }
})
test('short date preserves the prior French format for ISO strings and timestamps', () => {
  for (const value of ['2026-10-12T13:14:00Z', 1791800400000]) {
    assert.equal(shortDate(value), new Date(value).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }))
  }
})
