import { discoverInstances } from './discover.mjs'
import { isLocalRequest, readJsonBody } from '@qg/http/server'
import { createLauncher, prepareShutdown } from './launch.mjs'
import { parseInstanceId } from './stop.mjs'
import { readSettings, saveSettings, readSelection, saveSelection } from './settings.mjs'

async function lifecycleLauncher() {
  const settings = await readSettings()
  return createLauncher({ projectsRoot: settings.projectsRoot, command: settings.command || undefined })
}

async function restoreInstances(launcher, instances, fetcher = fetch) {
  const errors = []
  for (const item of instances) {
    try {
      const { instance } = await launcher.start(item.projectId)
      for (const name of item.processes) {
        const response = await fetcher(`${instance.url}/shell/start/${encodeURIComponent(name)}`, { method: 'POST', signal: AbortSignal.timeout(10_000) })
        if (!response.ok) throw Error(`Impossible de relancer ${name} (${response.status}).`)
      }
    } catch (error) { errors.push(`${item.projectId} : ${error.message}`) }
  }
  if (errors.length) throw Error(`Relance incomplète : ${errors.join(' ; ')}`)
}

export async function beforeRestart(options = {}) {
  const launcher = options.launcher || await lifecycleLauncher()
  const fetcher = options.fetcher || fetch
  const projects = await launcher.listProjects()
  const instances = (await (options.discover || discoverInstances)({ projects })).filter(instance => instance.projectId)
  const saved = []
  // Collect first: a failed snapshot must not stop any instance.
  for (const instance of instances) {
    const response = await fetcher(`${instance.url}/api/processes`, { signal: AbortSignal.timeout(5000) })
    if (!response.ok) throw Error(`Impossible de lire les processus de ${instance.name}.`)
    const data = await response.json()
    if (!Array.isArray(data.data)) throw Error(`Réponse DevDash invalide pour ${instance.name}.`)
    saved.push({ instanceId: instance.id, projectId: instance.projectId, processes: data.data.filter(process => process.is_running === true && typeof process.name === 'string' && /^[\w.-]+$/.test(process.name)).map(process => process.name) })
  }
  const stopped = []
  try {
    for (const item of saved) { await launcher.stop(item.instanceId); stopped.push(item) }
  } catch (error) {
    try { await restoreInstances(launcher, stopped, fetcher) } catch (restoreError) { throw Error(`${error.message} ${restoreError.message}`) }
    throw error
  }
  return saved
}

export async function afterRestart(instances, options = {}) {
  if (!Array.isArray(instances)) throw Error('État de relance DevDash invalide.')
  await restoreInstances(options.launcher || await lifecycleLauncher(), instances, options.fetcher || fetch)
}

export async function beforeStop() { await beforeRestart() }
export async function beforeShutdown() {
  await prepareShutdown()
  const launcher = await lifecycleLauncher()
  const projects = await launcher.listProjects()
  const instances = (await discoverInstances({ projects })).filter(instance => instance.projectId)
  const results = await Promise.allSettled(instances.map(instance => launcher.stop(instance.id)))
  const errors = results.flatMap((result, i) => result.status === 'rejected' ? [`${instances[i].projectId} : ${result.reason.message}`] : [])
  if (errors.length) throw new Error(errors.join(' ; '))
}

export function createHandler(launcher = createLauncher(), discover = discoverInstances) {
  let pending, cached, cachedAt = 0, revision = 0
  const invalidate = () => { revision += 1; cached = null }
  return async function handleApi(req, res) {
    const url = new URL(req.url, 'http://localhost')
    if (!url.pathname.startsWith('/api/devdash/')) return false
    const json = (code, body) => { res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }); res.end(JSON.stringify(body)) }
    if (!isLocalRequest(req)) { json(403, { error: 'Accès local uniquement' }); return true }
    const routes = { '/api/devdash/instances': 'GET', '/api/devdash/projects': 'GET', '/api/devdash/start': 'POST', '/api/devdash/stop': 'POST' }
    if (!routes[url.pathname]) { json(404, { error: 'Route inconnue' }); return true }
    if (req.method !== routes[url.pathname]) { res.setHeader('Allow', routes[url.pathname]); json(405, { error: 'Méthode non autorisée' }); return true }
    try {
      if (url.pathname === '/api/devdash/projects') {
        json(200, (await launcher.listProjects()).map(({ root, ...project }) => project))
        return true
      }
      if (url.pathname === '/api/devdash/stop') {
        let body
        try { body = await readJsonBody(req, { limit: 1024 }) } catch { json(400, { error: 'Corps JSON invalide.' }); return true }
        if (!body || Object.keys(body).length !== 1) { json(400, { error: 'Indique uniquement l’instance à arrêter.' }); return true }
        parseInstanceId(body.instanceId)
        try {
          const result = await launcher.stop(body.instanceId)
          invalidate()
          json(200, result)
        } catch (error) { invalidate(); throw error }
        return true
      }
      if (url.pathname === '/api/devdash/start') {
        let body
        try { body = await readJsonBody(req, { limit: 1024 }) } catch { json(400, { error: 'Corps JSON invalide.' }); return true }
        if (!body || typeof body.projectId !== 'string' || Object.keys(body).length !== 1) {
          json(400, { error: 'Indique uniquement le projet à lancer.' }); return true
        }
        const result = await launcher.start(body.projectId)
        invalidate()
        json(200, result)
        return true
      }
      while (!cached || Date.now() - cachedAt > 3000) {
        if (!pending) {
          const version = revision
          pending = launcher.listProjects().then(projects => discover({ projects })).then(instances => {
            if (version === revision) { cached = instances; cachedAt = Date.now() }
          }).finally(() => { pending = null })
        }
        await pending
      }
      json(200, cached)
    } catch (error) { json(error.status ?? 503, { error: error.message }) }
    return true
  }
}

let configuredHandler, currentConfig
export async function handleApi(req, res) {
  const url = new URL(req.url, 'http://localhost')
  if (!url.pathname.startsWith('/api/devdash/')) return false
  if (!isLocalRequest(req)) { res.writeHead(403, { 'content-type': 'application/json; charset=utf-8' }); res.end(JSON.stringify({ error: 'Accès local uniquement' })); return true }
  if (url.pathname === '/api/devdash/settings' || url.pathname === '/api/devdash/selection') {
    const json = (status, value) => { res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }); res.end(JSON.stringify(value)) }
    try {
      if (req.method === 'GET') json(200, url.pathname.endsWith('/selection') ? { choice: await readSelection() } : await readSettings())
      else if (req.method === 'PUT') {
        const body = await readJsonBody(req, { limit: 8192 })
        if (url.pathname.endsWith('/selection')) json(200, { choice: await saveSelection(body.choice) })
        else { const value = await saveSettings(body); configuredHandler = null; json(200, value) }
      }
      else { res.setHeader('Allow', 'GET, PUT'); json(405, { error: 'Méthode non autorisée' }) }
    } catch (error) { json(400, { error: error.code === 'ENOENT' ? 'Chemin introuvable.' : error.message }) }
    return true
  }
  const settings = await readSettings()
  const key = JSON.stringify(settings)
  if (!configuredHandler || currentConfig !== key) {
    configuredHandler = createHandler(createLauncher({ projectsRoot: settings.projectsRoot, command: settings.command || undefined }))
    currentConfig = key
  }
  return configuredHandler(req, res)
}
