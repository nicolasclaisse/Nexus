// No retries or implicit timeout: requests that write must never be replayed,
// and some local probes legitimately take several minutes.
export async function request(path, options) {
  let response
  try { response = await fetch(path, options) }
  catch (cause) {
    if (cause.name === 'AbortError' || cause.name === 'TimeoutError') throw cause
    throw new Error('Serveur local inaccessible. Vérifie que l’app est démarrée, puis réessaie.', { cause })
  }
  if (response.status === 204) return null
  const text = await response.text()
  let body = text
  if (response.ok || response.headers.get('content-type')?.includes('json')) {
    try { body = JSON.parse(text) }
    catch {
      if (response.ok) {
        const error = new Error('Réponse JSON invalide du serveur local.')
        error.status = response.status
        throw error
      }
    }
  }
  if (response.ok) return body
  const message = typeof body === 'string' ? body : body?.message || body?.error
  const error = new Error(typeof message === 'string' && message ? message : `HTTP ${response.status}`)
  error.status = response.status
  error.body = body // Plans relies on the full 409 payload for conflict resolution.
  throw error
}

export const get = (path, options) => request(path, options)
export const post = (path, body, method = 'POST', options) => request(path, {
  ...options,
  method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
})
