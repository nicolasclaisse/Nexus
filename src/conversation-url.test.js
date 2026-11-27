import test from 'node:test'
import assert from 'node:assert/strict'
import { conversationUrl, isConversationUrl } from './conversation-url.js'

const id = '01a167e3-3af2-7a11-8c8d-0208bf59c91a'
test('conversation links open only an existing thread ID, with no prompt or action', () => {
  assert.equal(conversationUrl(id), `codex://threads/${id}`)
  assert.equal(isConversationUrl(conversationUrl(id)), true)
  for (const value of [null, '', 'qg:123', 'agent-thread', 'new', `${id}?prompt=hello`, `${id}/wake`]) assert.equal(conversationUrl(value), null)
  for (const value of [`codex://threads/${id}?prompt=hello`, `codex://threads/${id}#fragment`, `codex://threads/${id}/wake`, 'codex://threads/new', 'codex://settings', `codex://user@threads/${id}`, `https://threads/${id}`]) assert.equal(isConversationUrl(value), false)
})
