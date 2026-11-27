import { isConversationUrl } from '../../src/conversation-url.js'

export function hasGoogleSessionCookie(cookies, now = Date.now() / 1000) {
  return cookies.some(cookie => ['__Secure-1PSID', '__Secure-3PSID', 'SID'].includes(cookie.name) && Boolean(cookie.value) && cookie.domain?.replace(/^\./, '') === 'google.com' && (!cookie.expirationDate || cookie.expirationDate > now))
}

export function isConnectionNavigation(connection, value) {
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && !url.username && !url.password && !url.port && connection.hosts.includes(url.hostname)
  } catch { return false }
}

export function isMusicNavigation(value) {
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && !url.username && !url.password && !url.port && [
      'music.youtube.com', 'youtube.com', 'www.youtube.com', 'accounts.youtube.com', 'consent.youtube.com',
      'accounts.google.com', 'consent.google.com', 'myaccount.google.com', 'accounts.google.fr', 'consent.google.fr',
    ].includes(url.hostname)
  } catch { return false }
}

export function isExternalUrl(value) {
  if (isConversationUrl(value)) return true
  try {
    const url = new URL(value)
    return !url.username && !url.password && (url.protocol === 'https:'
      || (url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)))
  } catch { return false }
}

export function boundedRect(rect, viewport, zoom = 1) {
  if (!rect || !['x', 'y', 'width', 'height'].every(key => Number.isFinite(rect[key]))) return null
  const x = Math.max(0, Math.min(viewport.width, Math.round(rect.x * zoom)))
  const y = Math.max(0, Math.min(viewport.height, Math.round(rect.y * zoom)))
  const width = Math.max(0, Math.min(viewport.width - x, Math.round(rect.width * zoom)))
  const height = Math.max(0, Math.min(viewport.height - y, Math.round(rect.height * zoom)))
  return width && height ? { x, y, width, height } : null
}

export function normalizeMiniLayout(value = {}) {
  const number = (key, fallback, min, max) => Number.isFinite(value?.[key]) ? Math.max(min, Math.min(max, value[key])) : fallback
  return {
    width: number('width', 440, 180, 600), height: number('height', 200, 100, 500),
    gap: number('gap', 8, 0, 80), offsetY: number('offsetY', 0, -1000, 1000), margin: number('margin', 8, 0, 48),
  }
}

export function miniBounds(anchor, viewport, zoom = 1, options) {
  const icon = boundedRect(anchor, viewport, zoom)
  if (!icon) return null
  const config = normalizeMiniLayout(options)
  const margin = config.margin, width = Math.round(Math.min(config.width, viewport.width - margin * 2)), height = Math.round(Math.min(config.height, viewport.height - margin * 2))
  return {
    x: Math.round(Math.max(margin, Math.min(icon.x + icon.width + config.gap, viewport.width - width - margin))),
    y: Math.round(Math.max(margin, Math.min(icon.y + icon.height / 2 - height / 2 + config.offsetY, viewport.height - height - margin))),
    width, height,
  }
}

export function playbackSnapshot(value) {
  let artwork = ''
  try {
    const url = new URL(value?.artwork)
    if (url.protocol === 'https:' && !url.username && !url.password && !url.port
      && ['ytimg.com', 'googleusercontent.com', 'ggpht.com'].some(host => url.hostname === host || url.hostname.endsWith(`.${host}`))) artwork = url.href.slice(0, 2048)
  } catch {}
  return {
    track: typeof value?.track === 'string' ? value.track.slice(0, 240) : '',
    artist: typeof value?.artist === 'string' ? value.artist.slice(0, 240) : '',
    playing: value?.playing === true,
    available: value?.available === true,
    artwork,
    currentTime: Number.isFinite(value?.currentTime) ? Math.max(0, value.currentTime) : 0,
    duration: Number.isFinite(value?.duration) ? Math.max(0, value.duration) : 0,
  }
}
