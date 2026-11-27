import test from 'node:test'
import assert from 'node:assert/strict'
import { boundedRect, isExternalUrl, isMusicNavigation, isConnectionNavigation, hasGoogleSessionCookie } from './policy.mjs'

test('Google session indicator ignores unrelated, empty and expired cookies', () => {
  const cookie = { name: '__Secure-1PSID', value: 'opaque', domain: '.google.com', expirationDate: 200 }
  assert.equal(hasGoogleSessionCookie([cookie], 100), true)
  assert.equal(hasGoogleSessionCookie([{ ...cookie, expirationDate: 99 }], 100), false)
  assert.equal(hasGoogleSessionCookie([{ ...cookie, value: '' }], 100), false)
  assert.equal(hasGoogleSessionCookie([{ ...cookie, domain: '.google.com.evil.test' }], 100), false)
  assert.equal(hasGoogleSessionCookie([{ ...cookie, name: 'CONSENT' }], 100), false)
})

test('connection navigation permits only the declared HTTPS hosts', () => {
  const connection = { hosts: ['login.example.com', 'app.example.com'] }
  assert.equal(isConnectionNavigation(connection, 'https://login.example.com/signin'), true)
  for (const url of ['http://login.example.com/', 'https://evil-login.example.com/', 'https://login.example.com.evil.test/', 'https://user@login.example.com/', 'https://login.example.com:9999/', 'javascript:alert(1)']) assert.equal(isConnectionNavigation(connection, url), false, url)
})

test('embedded music navigation is limited to HTTPS music and Google sign-in domains', () => {
  for (const url of ['https://music.youtube.com/', 'https://music.youtube.com/library', 'https://accounts.google.com/ServiceLogin', 'https://consent.youtube.com/']) {
    assert.equal(isMusicNavigation(url), true, url)
  }
  for (const url of ['http://music.youtube.com/', 'https://music.youtube.com.evil.example/', 'https://accounts.google.com@evil.example/', 'https://user:secret@accounts.google.com/', 'https://accounts.google.com:9999/', 'http://localhost:7777/api/db', 'file:///etc/passwd', 'javascript:alert(1)', 'invalid']) {
    assert.equal(isMusicNavigation(url), false, url)
  }
})

test('external navigation never launches OS commands or arbitrary custom protocols', () => {
  assert.equal(isExternalUrl('https://github.com/example/project'), true)
  assert.equal(isExternalUrl('http://localhost:52810/'), true)
  for (const url of ['file:///etc/passwd', 'javascript:alert(1)', 'my-custom-app:do-something', 'http://untrusted.example/', 'https://user:secret@example.com/']) {
    assert.equal(isExternalUrl(url), false)
  }
})

test('music view fills its module without spilling outside the window, including zoom', () => {
  const viewport = { width: 1000, height: 800 }
  assert.deepEqual(boundedRect({ x: 52, y: 0, width: 948, height: 800 }, viewport), { x: 52, y: 0, width: 948, height: 800 })
  assert.deepEqual(boundedRect({ x: 26, y: 0, width: 474, height: 400 }, viewport, 2), { x: 52, y: 0, width: 948, height: 800 })
  assert.deepEqual(boundedRect({ x: 52, y: 0, width: 99999, height: 99999 }, viewport), { x: 52, y: 0, width: 948, height: 800 })
  for (const rect of [null, {}, { x: NaN, y: 0, width: 500, height: 800 }, { x: 52, y: 0, width: Infinity, height: 800 }, { x: 52, y: 0, width: -1, height: 800 }]) assert.equal(boundedRect(rect, viewport), null)
})

test('mini player stays beside the icon and within the viewport at both ends of the rail', async () => {
  const { miniBounds } = await import('./policy.mjs')
  const viewport = { width: 900, height: 620 }
  assert.deepEqual(miniBounds({ x: 8, y: 12, width: 36, height: 46 }, viewport), { x: 52, y: 8, width: 440, height: 200 })
  assert.deepEqual(miniBounds({ x: 8, y: 562, width: 36, height: 46 }, viewport), { x: 52, y: 412, width: 440, height: 200 })
  assert.deepEqual(miniBounds({ x: 4, y: 6, width: 18, height: 23 }, viewport, 2), { x: 52, y: 8, width: 440, height: 200 })
  assert.equal(miniBounds({ x: NaN, y: 0, width: 36, height: 46 }, viewport), null)
})

test('remote playback metadata is bounded and reduced to the allowed fields', async () => {
  const { playbackSnapshot } = await import('./policy.mjs')
  assert.deepEqual(playbackSnapshot(null), { track: '', artist: '', playing: false, available: false, artwork: '', currentTime: 0, duration: 0 })
  assert.deepEqual(playbackSnapshot({ track: 'a'.repeat(10000), artist: {}, playing: 'true', available: true, arbitrary: '/etc/passwd' }), {
    track: 'a'.repeat(240), artist: '', playing: false, available: true, artwork: '', currentTime: 0, duration: 0,
  })
})

test('album art permits only HTTPS image hosts and playback numbers stay finite', async () => {
  const { playbackSnapshot } = await import('./policy.mjs')
  for (const artwork of ['http://lh3.googleusercontent.com/image', 'https://googleusercontent.com.evil.example/a', 'file:///etc/passwd', 'https://user:pass@i.ytimg.com/a']) {
    assert.equal(playbackSnapshot({ artwork }).artwork, '')
  }
  assert.equal(playbackSnapshot({ artwork: 'https://lh3.googleusercontent.com/album' }).artwork, 'https://lh3.googleusercontent.com/album')
  assert.equal(playbackSnapshot({ currentTime: Infinity, duration: NaN }).currentTime, 0)
})
