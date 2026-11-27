import { existsSync, mkdirSync, readFileSync, realpathSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'
import { randomUUID } from 'node:crypto'
import { APPS } from './app-catalog.mjs'

const reserved = new Set([...Object.keys(APPS), 'api', 'music', 'settings', 'services', 'ports'])
const within = (root, path) => { const rel = relative(root, path); return rel && rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel) }
export function readManifest(folder) {
  if (typeof folder !== 'string' || !isAbsolute(folder)) throw new Error('Dossier d’add-on invalide.')
  const root = realpathSync(folder)
  if (!statSync(root).isDirectory()) throw new Error('Dossier d’add-on invalide.')
  const file = join(root, 'qg-addon.json')
  if (statSync(file).size > 65536) throw new Error('Manifeste trop volumineux.')
  const manifest = JSON.parse(readFileSync(file, 'utf8'))
  const { id, name, version, apiVersion, frontend, backend, hoverPanel, connections = [] } = manifest
  if (typeof id !== 'string' || !/^[a-z][a-z0-9-]{1,47}$/.test(id) || reserved.has(id)) throw new Error('Identifiant d’add-on invalide ou réservé.')
  if (typeof name !== 'string' || !name.trim() || name.length > 80 || typeof version !== 'string' || !/^\d+\.\d+\.\d+$/.test(version) || apiVersion !== 1) throw new Error('Nom, version ou compatibilité QG invalide.')
  if (!Array.isArray(connections) || connections.length > 20) throw new Error('Connexions invalides.')
  const seenConnections = new Set()
  const declaredConnections = connections.map(connection => {
    if (!connection || typeof connection !== 'object' || !/^[a-z][a-z0-9-]{1,47}$/.test(connection.id || '') || seenConnections.has(connection.id) || typeof connection.name !== 'string' || !connection.name.trim() || connection.name.length > 80 || !Array.isArray(connection.hosts) || !connection.hosts.length || connection.hosts.length > 30) throw new Error('Connexion invalide.')
    const hosts = connection.hosts.map(host => {
      if (typeof host !== 'string' || host.length > 253 || !/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(host)) throw new Error('Domaine de connexion invalide.')
      return host
    })
    let url
    try { url = new URL(connection.loginUrl) } catch { throw new Error('Page de connexion invalide.') }
    if (url.protocol !== 'https:' || url.username || url.password || url.port || !hosts.includes(url.hostname)) throw new Error('Page de connexion invalide.')
    seenConnections.add(connection.id)
    return { id: connection.id, name: connection.name.trim(), loginUrl: url.href, hosts: [...new Set(hosts)] }
  })
  const fileInRoot = (value, directory) => {
    if (typeof value !== 'string' || isAbsolute(value)) throw new Error('Chemin du manifeste invalide.')
    const path = realpathSync(resolve(root, value))
    if (!within(root, path) || !(directory ? statSync(path).isDirectory() : statSync(path).isFile())) throw new Error('Fichier de l’add-on invalide.')
    return path
  }
  const webRoot = fileInRoot(frontend, true)
  if (!statSync(join(webRoot, 'index.html')).isFile() || !within(webRoot, realpathSync(join(webRoot, 'index.html')))) throw new Error('Interface index.html manquante ou invalide.')
  let panel = null
  if (hoverPanel !== undefined) {
    if (!hoverPanel || typeof hoverPanel !== 'object' || Array.isArray(hoverPanel) || typeof hoverPanel.entry !== 'string' || !/^[a-zA-Z0-9_/-]+\.html$/.test(hoverPanel.entry) || hoverPanel.entry.split('/').some(part => !part || part === '..' || part === '.')) throw new Error('Panneau de l’add-on invalide.')
    const entry = realpathSync(resolve(webRoot, hoverPanel.entry))
    if (!within(webRoot, entry) || !statSync(entry).isFile()) throw new Error('Page du panneau invalide.')
    if (!Number.isFinite(hoverPanel.width) || hoverPanel.width < 180 || hoverPanel.width > 600 || !Number.isFinite(hoverPanel.height) || hoverPanel.height < 100 || hoverPanel.height > 500) throw new Error('Dimensions du panneau invalides.')
    panel = { entry: hoverPanel.entry, width: hoverPanel.width, height: hoverPanel.height }
  }
  const serverFile = backend ? fileInRoot(backend, false) : null
  if (serverFile && !serverFile.endsWith('.mjs')) throw new Error('Le service doit être un fichier .mjs.')
  return { id, name: name.trim(), version, apiVersion, root, webRoot, serverFile, hoverPanel: panel, connections: declaredConnections }
}
export function createAddonRegistry(file) {
  let stored = []
  try { stored = JSON.parse(readFileSync(file, 'utf8')); if (!Array.isArray(stored)) throw Error('Registre invalide.') }
  catch (error) { if (error.code !== 'ENOENT') throw error }
  const records = new Map()
  for (const item of stored) {
    if (!item || typeof item.id !== 'string' || typeof item.root !== 'string' || records.has(item.id) || reserved.has(item.id)) continue
    try { const addon = readManifest(item.root); if (addon.id !== item.id) throw Error('Identifiant modifié.'); records.set(item.id, addon) }
    catch { records.set(item.id, { id: item.id, name: item.name || item.id, version: item.version || '', root: item.root, error: 'Dossier ou manifeste indisponible.' }) }
  }
  const persist = () => {
    mkdirSync(resolve(file, '..'), { recursive: true, mode: 0o700 })
    const tmp = `${file}.${randomUUID()}.tmp`
    writeFileSync(tmp, JSON.stringify([...records.values()].map(({ id, name, version, root }) => ({ id, name, version, root })), null, 2) + '\n', { mode: 0o600 })
    renameSync(tmp, file)
  }
  return {
    list: () => [...records.values()].map(value => ({ ...value })),
    add: folder => { const value = readManifest(folder); if (records.has(value.id)) throw Error('Un add-on porte déjà cet identifiant.'); records.set(value.id, value); try { persist() } catch (error) { records.delete(value.id); throw error }; return value },
    remove: id => { const value = records.get(id); if (!value) throw Error('Add-on inconnu.'); records.delete(id); try { persist() } catch (error) { records.set(id, value); throw error } },
  }
}
