import { isLocalRequest, readJsonBody } from '@qg/http/server'
import { createPortsManager } from './manager.mjs'
import { readProjects } from './system.mjs'
import { readSettings } from '../server/settings.mjs'

export function createPortsHandler(manager = createPortsManager()) {
  return async (req, res) => {
    const path = new URL(req.url, 'http://localhost').pathname
    if (!path.startsWith('/api/ports')) return false
    const send = (status, value) => { res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }); res.end(JSON.stringify(value)) }
    if (!isLocalRequest(req)) { send(403, { error: 'Accès local uniquement' }); return true }
    const method = { '/api/ports': 'GET', '/api/ports/stop': 'POST' }[path]
    if (!method) { send(404, { error: 'Route inconnue' }); return true }
    if (req.method !== method) { res.setHeader('Allow', method); send(405, { error: 'Méthode non autorisée' }); return true }
    try {
      if (method === 'GET') send(200, await manager.list())
      else {
        let body
        try { body = await readJsonBody(req, { limit: 1024 }) } catch { throw Object.assign(new Error('Corps JSON invalide.'), { status: 400 }) }
        if (!body || typeof body.token !== 'string' || !/^[a-f0-9-]{36}$/.test(body.token)
          || typeof body.force !== 'boolean' || Object.keys(body).some(key => !['token', 'force'].includes(key))) throw Object.assign(new Error('Sélection d’arrêt invalide.'), { status: 400 })
        send(200, await manager.stop(body.token, body.force))
      }
    } catch (error) { send(error.status || 503, { error: error.message }) }
    return true
  }
}
export const handleApi = createPortsHandler(createPortsManager({ projects: async () => readProjects((await readSettings()).projectsRoot) }))
