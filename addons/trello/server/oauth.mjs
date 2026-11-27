import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { createServer } from 'node:http'
import { readCredentials, saveCredentials } from './credentials.mjs'

const callbackPath = '/trello/oauth/callback'
const tokenUrl = 'https://auth.atlassian.com/oauth/token'
let callbackServer = null, expiryTimer = null, refreshPromise = null, authorizationError = ''
let sessionRevision = 0

function closeCallback() {
  clearTimeout(expiryTimer)
  if (callbackServer) { callbackServer.close(); callbackServer.closeAllConnections(); callbackServer = null }
}

async function exchange(body, fetcher = fetch) {
  let response
  try { response = await fetcher(tokenUrl, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(15000) }) }
  catch { throw new Error('Impossible de contacter Trello pour la connexion.') }
  if (!response.ok) {
    let code = ''
    try { const value = await response.json(); if (/^[a-z_]{1,60}$/.test(value?.error || '')) code = value.error } catch {}
    throw new Error(`Trello a refusé l’échange OAuth (HTTP ${response.status}${code ? `, ${code}` : ''}).`)
  }
  const result = await response.json()
  if (typeof result.access_token !== 'string' || !result.access_token || typeof result.refresh_token !== 'string' || !result.refresh_token || !Number.isFinite(result.expires_in) || result.expires_in <= 0) throw new Error('La réponse de connexion Trello est incomplète.')
  return { token: result.access_token, refreshToken: result.refresh_token, expiresAt: Date.now() + result.expires_in * 1000 }
}

export async function beginAuthorization(clientId, { port = 17847, fetcher = fetch, save = saveCredentials } = {}) {
  if (typeof clientId !== 'string' || !/^[a-zA-Z0-9_-]{8,200}$/.test(clientId)) throw Object.assign(new Error('Identifiant OAuth Trello invalide.'), { status: 400 })
  if (callbackServer) throw Object.assign(new Error('Une connexion Trello est déjà en cours.'), { status: 409 })
  authorizationError = ''
  const revision = ++sessionRevision
  const state = randomBytes(32).toString('base64url'), verifier = randomBytes(48).toString('base64url')
  const challenge = createHash('sha256').update(verifier).digest('base64url')
  let redirectUri
  const instance = createServer(async (req, res) => {
    const target = new URL(req.url, redirectUri)
    if (req.method !== 'GET' || target.pathname !== callbackPath || req.headers.host !== new URL(redirectUri).host) { res.writeHead(404); res.end(); return }
    const received = target.searchParams.get('state') || ''
    if (Buffer.byteLength(received) !== Buffer.byteLength(state) || !timingSafeEqual(Buffer.from(received), Buffer.from(state))) { res.writeHead(400); res.end('Connexion invalide.'); return }
    const code = target.searchParams.get('code')
    if (!code || code.length > 4096) { authorizationError = 'Connexion Trello annulée ou invalide.'; res.writeHead(400); res.end('Connexion annulée ou invalide. Vous pouvez revenir à Nexus.'); closeCallback(); return }
    // Only one callback may exchange this verifier.
    if (callbackServer !== instance) { res.writeHead(409); res.end(); return }
    callbackServer = null; clearTimeout(expiryTimer); instance.close()
    try {
      const tokens = await exchange({ grant_type: 'authorization_code', client_id: clientId, redirect_uri: redirectUri, code, code_verifier: verifier }, fetcher)
      if (revision !== sessionRevision) throw new Error('Connexion annulée.')
      await save({ ...tokens, clientId })
      res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' }); res.end('Connexion Trello enregistrée. Vous pouvez fermer cette page et revenir à Nexus.')
    } catch (error) {
      authorizationError = error.message || 'La connexion Trello a échoué.'
      res.writeHead(502, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' })
      res.end(`${authorizationError} Revenez à Nexus pour réessayer.`)
    }
  })
  callbackServer = instance
  try { await new Promise((resolve, reject) => { instance.once('error', reject); instance.listen(port, '127.0.0.1', resolve) }) }
  catch { callbackServer = null; throw new Error('Le port local 17847 est déjà utilisé. Libère-le puis réessaie.') }
  redirectUri = `http://127.0.0.1:${instance.address().port}${callbackPath}`
  expiryTimer = setTimeout(() => { authorizationError = 'La demande de connexion Trello a expiré.'; closeCallback() }, 5 * 60 * 1000); expiryTimer.unref()
  const url = new URL('https://auth.atlassian.com/authorize')
  for (const [key, value] of Object.entries({ client_id: clientId, redirect_uri: redirectUri, scope: 'read:board:trello write:board:trello offline_access', response_type: 'code', prompt: 'consent', state, code_challenge: challenge, code_challenge_method: 'S256' })) url.searchParams.set(key, value)
  return { url: url.href, redirectUri }
}

export async function validCredentials() {
  const stored = await readCredentials()
  if (!stored?.token || !stored.clientId || !stored.refreshToken) return null
  if (stored.expiresAt > Date.now() + 60000) return stored
  const revision = sessionRevision
  if (!refreshPromise) refreshPromise = (async () => {
    let refreshed
    try { refreshed = await exchange({ grant_type: 'refresh_token', client_id: stored.clientId, refresh_token: stored.refreshToken }) }
    catch (error) { error.status = 401; throw error }
    if (revision !== sessionRevision) throw Object.assign(new Error('Connexion annulée.'), { status: 401 })
    const value = { ...refreshed, clientId: stored.clientId }; await saveCredentials(value); return value
  })().finally(() => { refreshPromise = null })
  return refreshPromise
}

export async function beforeStop() { sessionRevision++; closeCallback() }
export function authorizationState() { return { pending: !!callbackServer, error: authorizationError } }
export function cancelAuthorization() { sessionRevision++; closeCallback(); authorizationError = '' }
