import { createServer } from 'node:http'
import { APPS } from './app-catalog.mjs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { mkdirSync } from 'node:fs'
import { rejectNonLocal } from '@qg/http/server'
import { serveStatic } from '../../server/static.mjs'
const id = process.env.QG_APP_ID
const addon = process.env.QG_ADDON_MANIFEST ? JSON.parse(process.env.QG_ADDON_MANIFEST) : null
if (!Object.hasOwn(APPS, id) && addon?.id !== id) throw new Error('Service inconnu')
if (addon) mkdirSync(process.env.QG_ADDON_DATA, { recursive: true, mode: 0o700 })
const app = APPS[id]
const entries = addon ? (addon.serverFile ? [addon.serverFile] : []) : (app.services || [`modules/${id}/server/index.mjs`])
const modules = await Promise.all(entries.map(async entry => import(pathToFileURL(resolve(process.env.QG_PROJECT_ROOT, entry)).href)))
const handlers = modules.map(module => module.handleApi)
if (handlers.some(handler => typeof handler !== 'function')) throw new Error('Service invalide')
const server = createServer(async (req, res) => {
  try {
    if (rejectNonLocal(req, res)) return
    for (const handleApi of handlers) if (await handleApi(req, res)) return
    if (addon && !new URL(req.url, 'http://localhost').pathname.startsWith('/api/')) {
      res.setHeader('Content-Security-Policy', `frame-ancestors http://127.0.0.1:${process.env.QG_HUB_PORT}`)
      await serveStatic(req, res, addon.webRoot); return
    }
    res.writeHead(404); res.end('route inconnue')
  } catch (error) {
    console.error(`[qg:${id}]`, error?.code ?? error?.name)
    if (!res.headersSent) res.writeHead(500)
    res.end('erreur interne')
  }
})
server.listen(0, '127.0.0.1', () => process.send?.({ port: server.address().port }))
process.on('message', async message => {
  if (message?.type !== 'addon-lifecycle' || !['beforeStop', 'beforeRestart', 'afterRestart', 'beforeShutdown'].includes(message.action)) return
  try {
    const hook = modules.find(module => typeof module[message.action] === 'function')?.[message.action]
    process.send?.({ type: 'addon-lifecycle-result', id: message.id, value: hook ? await hook(message.value) : null })
  } catch (error) { process.send?.({ type: 'addon-lifecycle-result', id: message.id, error: error.message }) }
})
const shutdown = () => { server.close(); server.closeAllConnections(); setTimeout(() => process.exit(0), 500).unref() }
process.once('disconnect', shutdown)
process.once('SIGTERM', shutdown)
