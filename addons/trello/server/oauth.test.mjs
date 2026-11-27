import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { beginAuthorization, beforeStop } from './oauth.mjs'

test('OAuth callback validates state and exchanges its PKCE verifier only once', async t => {
  t.after(beforeStop)
  let saved, exchangeBody, calls = 0
  const fetcher = async (_url, options) => {
    calls++; exchangeBody = JSON.parse(options.body)
    return { ok: true, json: async () => ({ access_token: 'test-access', refresh_token: 'test-refresh', expires_in: 3600 }) }
  }
  const auth = await beginAuthorization('test-client-id', { port: 0, fetcher, save: async value => { saved = value } })
  const url = new URL(auth.url)
  assert.equal(url.searchParams.get('code_challenge_method'), 'S256')
  assert.deepEqual(url.searchParams.get('scope').split(' '), ['read:board:trello', 'write:board:trello', 'offline_access'])
  assert.equal(url.searchParams.get('redirect_uri'), auth.redirectUri)
  const bad = await fetch(`${auth.redirectUri}?code=abc&state=wrong`)
  assert.equal(bad.status, 400); assert.equal(calls, 0)
  const good = await fetch(`${auth.redirectUri}?code=abc&state=${encodeURIComponent(url.searchParams.get('state'))}`)
  assert.equal(good.status, 200); assert.equal(calls, 1)
  assert.equal(createHash('sha256').update(exchangeBody.code_verifier).digest('base64url'), url.searchParams.get('code_challenge'))
  assert.equal(saved.token, 'test-access'); assert.equal(saved.clientId, 'test-client-id')
})

test('OAuth callback reports a safe Trello error without exposing provider details', async t => {
  t.after(beforeStop)
  const fetcher = async () => ({ ok: false, status: 403, json: async () => ({ error: 'invalid_client', error_description: 'sensitive-provider-detail' }) })
  const auth = await beginAuthorization('test-client-id', { port: 0, fetcher, save: async () => { throw new Error('unexpected save') } })
  const state = new URL(auth.url).searchParams.get('state')
  const response = await fetch(`${auth.redirectUri}?code=secret-code&state=${encodeURIComponent(state)}`)
  const text = await response.text()
  assert.equal(response.status, 502)
  assert.match(text, /HTTP 403, invalid_client/)
  assert.doesNotMatch(text, /secret-code|sensitive-provider-detail/)
})

test('OAuth callback distinguishes a keychain failure', async t => {
  t.after(beforeStop)
  const fetcher = async () => ({ ok: true, json: async () => ({ access_token: 'test-access', refresh_token: 'test-refresh', expires_in: 3600 }) })
  const auth = await beginAuthorization('test-client-id', { port: 0, fetcher, save: async () => { throw new Error('Impossible d’enregistrer la connexion dans le trousseau.') } })
  const state = new URL(auth.url).searchParams.get('state')
  const response = await fetch(`${auth.redirectUri}?code=abc&state=${encodeURIComponent(state)}`)
  assert.equal(response.status, 502)
  assert.match(await response.text(), /trousseau/)
})
