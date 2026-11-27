import test from 'node:test'
import assert from 'node:assert/strict'
import { createTrelloClient } from './trello.mjs'

test('loads boards and ordered columns without placing credentials in URLs', async () => {
  const calls = [], id = 'a'.repeat(24)
  const fetcher = async (url, options) => {
    calls.push({ url: url.href, authorization: options.headers.Authorization })
    let data
    if (url.pathname.endsWith('/members/me/boards')) data = [{ id, name: 'Bêta', starred: false }, { id: 'b'.repeat(24), name: 'Alpha', starred: true }]
    else if (url.pathname.endsWith('/lists')) data = [{ id: 'later', name: 'Terminé', pos: 2 }, { id: 'first', name: 'À faire', pos: 1 }]
    else data = [{ id: 'card2', idList: 'first', name: 'Deux', pos: 2, url: 'javascript:alert(1)' }, { id: 'card1', idList: 'first', name: 'Une', pos: 1, url: 'https://trello.com/c/example' }]
    return { ok: true, json: async () => data }
  }
  const client = createTrelloClient({ credentials: async () => ({ token: 'secret-test' }), fetcher })
  assert.deepEqual((await client.boards()).map(value => value.name), ['Alpha', 'Bêta'])
  const lists = await client.board(id)
  assert.deepEqual(lists.map(value => value.name), ['À faire', 'Terminé'])
  assert.deepEqual(lists[0].cards.map(value => value.name), ['Une', 'Deux'])
  assert.equal(lists[0].cards[1].url, '')
  assert.ok(calls.every(call => !call.url.includes('secret-test') && call.authorization === 'Bearer secret-test'))
  await assert.rejects(client.board('../invalid'), /Tableau invalide/)
})

test('reports expired credentials and Trello rate limits', async () => {
  const disconnected = createTrelloClient({ credentials: async () => null })
  await assert.rejects(disconnected.boards(), error => error.status === 401)
  const limited = createTrelloClient({ credentials: async () => ({ token: 'secret-test' }), fetcher: async () => ({ ok: false, status: 429 }) })
  await assert.rejects(limited.boards(), error => error.status === 429)
})

test('creates and edits cards and lists with validated fields and one write per action', async () => {
  const calls = [], listId = 'a'.repeat(24), cardId = 'b'.repeat(24), boardId = 'c'.repeat(24)
  const client = createTrelloClient({ credentials: async () => ({ token: 'secret-test' }), fetcher: async (url, options) => { calls.push({ url, ...options }); return { ok: true, json: async () => ({ id: cardId }) } } })
  await client.createCard({ listId, name: ' Nouvelle carte ', desc: 'Description' })
  assert.equal(calls[0].method, 'POST')
  assert.equal(calls[0].url.pathname, '/1/cards')
  assert.deepEqual(JSON.parse(calls[0].body), { idList: listId, name: 'Nouvelle carte', desc: 'Description' })
  await client.updateCard(cardId, { listId, name: 'Modifiée' })
  assert.equal(calls[1].method, 'PUT')
  assert.deepEqual(JSON.parse(calls[1].body), { name: 'Modifiée', idList: listId })
  await client.createList(boardId, 'À faire')
  assert.equal(calls[2].url.searchParams.get('name'), 'À faire')
  assert.equal(calls[2].method, 'POST')
  await client.renameList(listId, 'Terminé')
  assert.deepEqual(JSON.parse(calls[3].body), { name: 'Terminé' })
  await assert.rejects(client.createCard({ listId: '../x', name: 'Carte' }), error => error.status === 400)
  await assert.rejects(client.updateCard(cardId, { name: '  ' }), error => error.status === 400)
  await assert.rejects(client.updateCard(cardId, { unexpected: 'field' }), error => error.status === 400)
  assert.equal(calls.length, 4)
})

test('an ambiguous write failure warns before retrying', async () => {
  let calls = 0
  const client = createTrelloClient({ credentials: async () => ({ token: 'test' }), fetcher: async () => { calls++; throw new Error('timeout') } })
  await assert.rejects(client.createCard({ listId: 'a'.repeat(24), name: 'Carte' }), /Vérifie si la modification a été appliquée/)
  assert.equal(calls, 1)
})

test('moves and deletes cards using the Trello API, with validated positions', async () => {
  const calls = [], cardId = 'b'.repeat(24), listId = 'a'.repeat(24)
  const client = createTrelloClient({ credentials: async () => ({ token: 'test' }), fetcher: async (url, options) => { calls.push({ url, ...options }); return { ok: true, status: options.method === 'DELETE' ? 204 : 200, json: async () => ({ id: cardId }) } } })
  await client.updateCard(cardId, { listId, pos: 123.5 })
  assert.deepEqual(JSON.parse(calls[0].body), { idList: listId, pos: 123.5 })
  assert.deepEqual(await client.deleteCard(cardId), { deleted: true })
  assert.equal(calls[1].method, 'DELETE')
  assert.equal(calls[1].url.pathname, `/1/cards/${cardId}`)
  await assert.rejects(client.updateCard(cardId, { pos: -1 }), error => error.status === 400)
  await assert.rejects(client.deleteCard('../bad'), error => error.status === 400)
  assert.equal(calls.length, 2)
})
