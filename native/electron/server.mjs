import { createServer } from 'node:http'
import { randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { serveStatic } from '../../server/static.mjs'
import { rejectNonLocal } from '@qg/http/server'
import { handleAppOrder } from '../../server/app-order.mjs'
import { createAppManager } from './app-manager.mjs'

const send = message => { if (process.connected) process.send(message, () => {}) }
const manager = createAppManager({ onChange: () => send({ type: 'app-services-changed', services: manager.state() }) })
function requestServiceRestart(service) {
  return new Promise((resolve, reject) => {
    if (!process.connected) { reject(Object.assign(new Error('Nexus est indisponible.'), { status: 503 })); return }
    const id = randomUUID()
    const cleanup = () => { clearTimeout(timer); process.off('message', receive); process.off('disconnect', disconnected) }
    const receive = message => {
      if (message?.type !== 'http-service-restart-result' || message.id !== id) return
      cleanup()
      if (message.error) reject(Object.assign(new Error(message.error), { status: message.status || 502 }))
      else resolve(message.value)
    }
    const disconnected = () => { cleanup(); reject(Object.assign(new Error('Nexus est indisponible.'), { status: 503 })) }
    const timer = setTimeout(() => { cleanup(); reject(Object.assign(new Error('La relance ne répond pas ; vérifie son état avant de réessayer.'), { status: 504 })) }, 150000)
    process.on('message', receive); process.once('disconnect', disconnected)
    process.send({ type: 'http-service-restart', id, service }, error => { if (error) disconnected() })
  })
}
process.on('message', async message => {
  if (message?.type !== 'app-services') return
  try {
    const action = message.action
    if (!['snapshot', 'start', 'stop', 'restart', 'listAddons', 'addAddon', 'removeAddon'].includes(action)) throw new Error('Action inconnue.')
    const value = ['snapshot', 'listAddons'].includes(action) ? await manager[action]() : await manager[action](message.service)
    send({ type: 'app-services-result', id: message.id, value })
  } catch (error) { send({ type: 'app-services-result', id: message.id, error: error.message }) }
})

const root = resolve(process.env.QG_PROJECT_ROOT)
let devServer, devQueue = Promise.resolve()
process.on('message', message => {
  if (message?.type !== 'mini-dev') return
  devQueue = devQueue.then(async () => {
    try {
      if (message.enabled && !devServer) {
        const { createServer } = await import('vite')
        devServer = await createServer({ root, optimizeDeps: { noDiscovery: true, include: ['react', 'react-dom/client', 'react/jsx-runtime', '@chakra-ui/react', '@emotion/react'] }, server: { host: '127.0.0.1', port: 0, strictPort: false, open: false } })
        await devServer.listen()
      } else if (!message.enabled && devServer) {
        devServer.httpServer?.closeAllConnections()
        await devServer.close(); devServer = null
      }
      const address = devServer?.httpServer.address()
      send({ type: 'mini-dev', id: message.id, origin: address ? `http://127.0.0.1:${address.port}` : null })
    } catch (error) {
      await devServer?.close().catch(() => {})
      devServer = null
      send({ type: 'mini-dev', id: message.id, error: error.message })
    }
  })
})
const server = createServer(async (req, res) => {
  try {
    if (req.url === '/health' && req.method === 'GET') {
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' })
      res.end(JSON.stringify({ service: 'qg-electron-api', pid: process.pid }))
      return
    }
    const pathname = new URL(req.url, 'http://localhost').pathname
    if (pathname.startsWith('/api/') && rejectNonLocal(req, res)) return
    if (pathname === '/api/services' || pathname.startsWith('/api/services/')) {
      const respond = (status, value) => { res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }); res.end(JSON.stringify(value)) }
      if (pathname === '/api/services') {
        if (req.method !== 'GET') { res.setHeader('allow', 'GET'); respond(405, { error: 'Méthode non autorisée.' }); return }
        respond(200, { services: manager.state().filter(item => item.addon).map(({ id, name, status }) => ({ id, name, status })) }); return
      }
      const match = pathname.match(/^\/api\/services\/([a-z][a-z0-9-]{1,47})\/restart$/)
      if (!match) { respond(404, { error: 'Route inconnue.' }); return }
      if (req.method !== 'POST') { res.setHeader('allow', 'POST'); respond(405, { error: 'Méthode non autorisée.' }); return }
      const service = match[1]
      if (service === 'api') { respond(403, { error: 'Le service Nexus ne peut pas être relancé depuis Nexus.' }); return }
      if (!manager.state().some(item => item.id === service && item.addon)) { respond(404, { error: 'Service inconnu.' }); return }
      try { respond(200, await requestServiceRestart(service)) }
      catch (error) { respond(error.status || 502, { error: error.message }); }
      return
    }
    if (await handleAppOrder(req, res) || await manager.route(req, res)) return
    if (pathname.startsWith('/api/')) { res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' }); res.end('route inconnue'); return }
    if (req.url === '/hover-panel' || req.url === '/music-mini') req.url = '/index.html'
    await serveStatic(req, res, join(root, '.electron-test/web'))
  } catch (error) {
    console.error('[qg:electron-server]', error.code ?? error.name)
    if (!res.headersSent) res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' })
    res.end('erreur interne du QG')
  }
})
const requestedPort = Number(process.env.QG_SERVER_PORT || 0)
if (!Number.isInteger(requestedPort) || requestedPort < 0 || requestedPort > 65535) throw new Error('Port QG invalide')
const locationFile = process.env.QG_SETTINGS_ROOT ? join(process.env.QG_SETTINGS_ROOT, 'api.json') : null
function publishLocation(port) {
  if (!locationFile) return
  try {
    mkdirSync(process.env.QG_SETTINGS_ROOT, { recursive: true, mode: 0o700 })
    const temporary = `${locationFile}.${randomUUID()}.tmp`
    writeFileSync(temporary, JSON.stringify({ origin: `http://127.0.0.1:${port}`, pid: process.pid }) + '\n', { mode: 0o600 })
    renameSync(temporary, locationFile)
  } catch (error) { console.error('[nexus:api-location]', error.code || error.name) }
}
function clearLocation() {
  if (!locationFile) return
  try { if (JSON.parse(readFileSync(locationFile, 'utf8')).pid === process.pid) unlinkSync(locationFile) } catch {}
}
server.listen(requestedPort, '127.0.0.1', () => { const port = server.address().port; process.env.QG_HUB_PORT = String(port); publishLocation(port); send({ port }) })
// This private server belongs only to the Electron prototype.
let closing = false
const shutdown = async () => { if (closing) return; closing = true; clearLocation(); server.close(); server.closeAllConnections(); await manager.shutdown(); process.exit(0) }
process.once('disconnect', shutdown)
process.once('SIGTERM', shutdown)
