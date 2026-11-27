// Reservation owners are local Codex thread IDs, not ChatGPT web-chat IDs.
export function conversationUrl(id) {
  return typeof id === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)
    ? `codex://threads/${id}` : null
}

export function isConversationUrl(value) {
  if (typeof value !== 'string') return false
  const prefix = 'codex://threads/'
  return value.startsWith(prefix) && conversationUrl(value.slice(prefix.length)) === value
}
