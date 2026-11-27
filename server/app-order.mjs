import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { readJsonBody } from '@qg/http/server'

const defaultFile = process.env.QG_ADDON_VARIANT === '1' && process.env.QG_SETTINGS_ROOT
  ? `${process.env.QG_SETTINGS_ROOT}/app-order.json`
  : fileURLToPath(new URL('../.settings/app-order.json', import.meta.url))

function validOrder(order) {
  return Array.isArray(order) && order.length > 0 && order.length <= 100
    && order.every(id => typeof id === 'string' && /^[a-z0-9-]{1,64}$/.test(id))
    && new Set(order).size === order.length
}

export function createAppOrderHandler(file = defaultFile) {
  let queue = Promise.resolve()
  return async (req, res) => {
    if (new URL(req.url, 'http://localhost').pathname !== '/api/app-order') return false
    const send = (status, body) => {
      res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
      res.end(JSON.stringify(body))
    }
    if (!['GET', 'POST', 'PUT'].includes(req.method)) {
      res.setHeader('Allow', 'GET, POST, PUT')
      send(405, { error: 'méthode non autorisée' })
      return true
    }
    let incoming
    if (req.method !== 'GET') {
      try { incoming = (await readJsonBody(req, { limit: 10_000 }))?.order }
      catch { send(400, { error: 'ordre invalide' }); return true }
      if (!validOrder(incoming)) { send(400, { error: 'ordre invalide' }); return true }
    }
    // Serialize initialization and updates: opening another page must never reset an existing order.
    const operation = queue.then(async () => {
      let order = null
      try {
        order = JSON.parse(await readFile(file, 'utf8'))
        if (!validOrder(order)) throw new Error('ordre enregistré invalide')
      } catch (error) { if (error.code !== 'ENOENT') throw error }
      if (req.method === 'PUT' || (req.method === 'POST' && order === null)) {
        await mkdir(dirname(file), { recursive: true })
        await writeFile(`${file}.tmp`, JSON.stringify(incoming) + '\n', { mode: 0o600 })
        await rename(`${file}.tmp`, file)
        order = incoming
      }
      send(200, { order })
    })
    queue = operation.catch(() => {})
    await operation
    return true
  }
}

export const handleAppOrder = createAppOrderHandler()
