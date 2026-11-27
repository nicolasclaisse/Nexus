const parentOrigin = (() => {
  try { const url = new URL(document.referrer); return url.protocol === 'http:' && url.hostname === '127.0.0.1' ? url.origin : '' } catch { return '' }
})()
let sequence = 0
const pending = new Map(), views = new Set()
let active = true
addEventListener('message', event => {
  if (!parentOrigin || event.source !== parent || event.origin !== parentOrigin) return
  if (event.data?.channel === 'nexus-visibility') {
    active = event.data.active === true
    for (const update of views) update()
  } else if (event.data?.channel === 'nexus-connections-result') {
    const item = pending.get(event.data.request)
    if (!item) return
    pending.delete(event.data.request); clearTimeout(item.timer)
    event.data.error ? item.reject(new Error(event.data.error)) : item.resolve()
  }
})
function request(action, options = {}) {
  return new Promise((resolve, reject) => {
    if (!parentOrigin || parent === window) { reject(new Error('Nexus indisponible.')); return }
    const id = ++sequence, timer = setTimeout(() => { pending.delete(id); reject(new Error('Nexus ne répond pas.')) }, 10000)
    pending.set(id, { resolve, reject, timer })
    parent.postMessage({ channel: 'nexus-connections', request: id, action, ...options }, parentOrigin)
  })
}
export function openConnection(connectionId) { return request('open', { connectionId }) }
export function mountConnectionView(element, connectionId, url, onError = () => {}) {
  let disposed = false
  const update = () => {
    if (disposed || !active) return
    const { x, y, width, height } = element.getBoundingClientRect()
    if (width && height) request('show', { connectionId, url, rect: { x, y, width, height } }).catch(onError)
  }
  const observer = new ResizeObserver(update)
  observer.observe(element); addEventListener('resize', update); addEventListener('scroll', update, true); views.add(update); update()
  return () => { disposed = true; views.delete(update); observer.disconnect(); removeEventListener('resize', update); removeEventListener('scroll', update, true); if (active) request('hide').catch(() => {}) }
}
