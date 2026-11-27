import { fork, execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { createAddonRegistry } from './addon-registry.mjs'
import { APPS, appForPath } from './app-catalog.mjs'
import { createServerSupervisor } from './service-supervisor.mjs'
const exec = promisify(execFile)
export function createAppManager({ onChange = () => {}, spawn = (id, addon) => fork(fileURLToPath(new URL('./app-worker.mjs', import.meta.url)), [], {
  env: { ...process.env, QG_APP_ID: id, ...(addon ? { QG_ADDON_MANIFEST: JSON.stringify(addon), QG_ADDON_DATA: join(process.env.QG_SETTINGS_ROOT || join(process.env.QG_PROJECT_ROOT, '.settings'), 'addons-data', id) } : {}) }, stdio: ['ignore', 'ignore', 'inherit', 'ipc'], execArgv: [],
}) } = {}) {
  const blocked = new Set(), supervisors = new Map(), addons = new Map()
  const registry = createAddonRegistry(join(process.env.QG_SETTINGS_ROOT || join(process.env.QG_PROJECT_ROOT, '.settings'), 'addons.json'))
  const register = addon => {
    addons.set(addon.id, addon)
    supervisors.set(addon.id, createServerSupervisor({ spawn: () => spawn(addon.id, addon), onChange, reusePort: false }))
  }
  for (const id of Object.keys(APPS)) supervisors.set(id, createServerSupervisor({ spawn: () => spawn(id), onChange, reusePort: false }))
  for (const addon of registry.list()) register(addon)
  const valid = id => { if (!supervisors.has(id)) throw new Error('Service inconnu.'); if (addons.get(id)?.error) throw new Error(addons.get(id).error); return supervisors.get(id) }
  const state = () => [...Object.entries(APPS), ...addons].map(([id, app]) => ({ id, name: app.name, description: app.error || (addons.has(id) ? 'Add-on local' : 'Service de l’app'), ...supervisors.get(id).state(), ...(app.error ? { status: 'error', error: app.error } : {}), kind: 'app', addon: addons.has(id) }))
  const listAddons = () => [...addons.values()].map(({ id, name, version, root, error, hoverPanel, connections }) => ({ id, name, version, root, error, hoverPanel, connections }))
  const addAddon = folder => { const addon = registry.add(folder); register(addon); onChange(); return listAddons() }
  const removeAddon = async id => { if (!addons.has(id)) throw new Error('Add-on inconnu.'); const service = supervisors.get(id); blocked.add(id); try { await service.idle(); await service.lifecycle('beforeStop'); await service.stop(); registry.remove(id); addons.delete(id); supervisors.delete(id); onChange(); return listAddons() } finally { blocked.delete(id) } }
  const start = async id => { const service = valid(id); blocked.delete(id); await service.idle(); if (blocked.has(id)) throw new Error('Service arrêté.'); return service.start() }
  const stop = async id => { const service = valid(id); blocked.add(id); try { await service.idle(); if (addons.has(id)) await service.lifecycle('beforeStop'); await service.stop() } catch (error) { blocked.delete(id); throw error } }
  const restart = async id => {
    const service = valid(id); blocked.delete(id); await service.idle()
    const state = addons.has(id) ? await service.lifecycle('beforeRestart') : null
    let destination
    try { destination = await service.restart() }
    catch (error) {
      if (state !== null) {
        try { await service.start(); await service.lifecycle('afterRestart', state) }
        catch (recovery) { throw new Error(`${error.message} Restauration impossible : ${recovery.message}`) }
      }
      throw error
    }
    if (state !== null) await service.lifecycle('afterRestart', state)
    return destination
  }
  async function memory() {
    const pids = state().map(s => s.pid).filter(Number.isInteger)
    if (!pids.length) return {}
    try {
      const { stdout } = await exec('ps', ['-p', pids.join(','), '-o', 'pid=,rss='], { timeout: 5000, maxBuffer: 100000 })
      return Object.fromEntries(stdout.trim().split('\n').map(line => line.trim().split(/\s+/).map(Number)).filter(row => row.length === 2 && row.every(Number.isFinite)))
    } catch { return {} }
  }
  async function snapshot() {
    const before = state(), rss = await memory()
    return before.map(item => ({ ...item, rssKiB: item.pid === supervisors.get(item.id)?.state().pid ? rss[item.pid] ?? null : null }))
  }
  async function route(req, res) {
    const path = new URL(req.url, 'http://localhost').pathname
    const id = appForPath(path) || (path.match(/^\/api\/addons\/([a-z][a-z0-9-]{1,47})(?:\/|$)/)?.[1] && addons.has(path.split('/')[3]) ? path.split('/')[3] : null)
    if (!id) return false
    if (blocked.has(id)) { res.writeHead(503, { 'content-type': 'application/json' }); res.end(JSON.stringify({error:'Service arrêté. Rouvre l’app ou démarre-le depuis Services.'})); return true }
    const service = valid(id)
    const destination = await service.start()
    if (blocked.has(id)) { res.writeHead(503); res.end('Service arrêté.'); return true }
    if (req.destroyed || res.destroyed) return true
    const { request } = await import('node:http')
    const target = new URL(destination)
    const upstream = request({ hostname: '127.0.0.1', port: target.port, path: req.url, method: req.method, headers: req.headers }, reply => {
      res.writeHead(reply.statusCode, reply.headers); reply.pipe(res)
    })
    const abort = () => { if (!res.writableEnded) upstream.destroy() }
    res.once('close', abort)
    upstream.once('error', () => { if (!res.headersSent) res.writeHead(503); if (!res.destroyed) res.end('Service indisponible.') })
    req.pipe(upstream)
    return true
  }
  const shutdown = () => Promise.allSettled([...supervisors.entries()].map(async ([id, service]) => {
    blocked.add(id)
    await service.idle()
    try { if (addons.has(id)) await service.lifecycle('beforeShutdown') }
    catch (error) { console.error(`[nexus:${id}] Échec de la fermeture : ${error.message}`) }
    finally { await service.stop() }
  }))
  return { state, snapshot, start, stop, restart, listAddons, addAddon, removeAddon, route, shutdown }
}
