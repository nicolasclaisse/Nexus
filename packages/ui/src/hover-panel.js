// The parent origin is the Nexus shell that embedded this add-on page.
const parentOrigin = (() => {
  try { const url = new URL(document.referrer); return url.hostname === '127.0.0.1' && url.protocol === 'http:' ? url.origin : '' } catch { return '' }
})()
const pending = new Map(), listeners = new Set()
let sequence = 0
const send = (action, value, request) => {
  if (!parentOrigin || parent === window) throw new Error('Panneau Nexus indisponible.')
  parent.postMessage({ channel: 'nexus-hover-panel', action, value, request }, parentOrigin)
}
addEventListener('message', event => {
  if (event.source !== parent || event.origin !== parentOrigin || event.data?.channel !== 'nexus-hover-panel') return
  const { action, request, value, error } = event.data
  if (action === 'music-update') listeners.forEach(listener => listener(value))
  if (action === 'result' && pending.has(request)) {
    const { resolve, reject, timer } = pending.get(request); clearTimeout(timer); pending.delete(request)
    error ? reject(new Error(error)) : resolve(value)
  }
})
function request(action, value) {
  return new Promise((resolve, reject) => {
    const id = ++sequence
    const timer = setTimeout(() => { pending.delete(id); reject(new Error('Nexus ne répond pas.')) }, 5000)
    pending.set(id, { resolve, reject, timer })
    try { send(action, value, id) } catch (error) { clearTimeout(timer); pending.delete(id); reject(error) }
  })
}
export const hoverPanel = {
  dismiss: () => send('dismiss'),
  hold: () => send('hold'),
  hide: () => send('hide'),
  // Temporary adapter while the YouTube Music view remains in the Nexus core.
  music: {
    getState: () => request('music-state'),
    command: value => request('music-command', value),
    subscribe: listener => { listeners.add(listener); return () => listeners.delete(listener) },
  },
}
