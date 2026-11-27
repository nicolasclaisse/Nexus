import { mkdir, readFile, readdir, realpath, rename, stat, writeFile } from 'node:fs/promises'
import { isAbsolute, join, relative, sep } from 'node:path'
import { randomUUID } from 'node:crypto'
import { readJsonBody } from '@qg/http/server'

const configPath = () => join(process.env.QG_ADDON_DATA, 'markdown.json')
async function getRoots() {
  try {
    const value = JSON.parse(await readFile(configPath(), 'utf8'))
    const roots = Array.isArray(value.roots) ? value.roots : value.root ? [value.root] : []
    if (roots.some(root => typeof root !== 'string' || !isAbsolute(root))) throw Error('Réglages des dossiers invalides.')
    return roots
  } catch (error) { if (error.code === 'ENOENT') return []; throw error }
}
const overlaps = (a, b) => { const rel = relative(a, b); return rel === '' || (rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel)) }
async function target(root, path) {
  if (typeof path !== 'string' || isAbsolute(path) || path.includes('\0')) throw Error('Chemin invalide.')
  const result = await realpath(join(root, path))
  const rel = relative(root, result)
  if (rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)) throw Error('Chemin hors du dossier choisi.')
  return result
}
export async function handleApi(req, res) {
  const url = new URL(req.url, 'http://localhost')
  if (!url.pathname.startsWith('/api/markdown/')) return false
  const reply = (status, body) => { res.writeHead(status, { 'content-type':'application/json; charset=utf-8', 'cache-control':'no-store' }); res.end(JSON.stringify(body)) }
  try {
    if (url.pathname === '/api/markdown/settings' && req.method === 'GET') { reply(200, { roots: await getRoots() }); return true }
    if (url.pathname === '/api/markdown/settings' && req.method === 'PUT') {
      const value = await readJsonBody(req, { limit: 65536 })
      const roots = value?.roots ?? (value?.root ? [value.root] : null)
      if (!Array.isArray(roots) || roots.length > 100 || roots.some(root => typeof root !== 'string' || !isAbsolute(root))) throw Error('Indique des chemins absolus valides.')
      const resolved = []
      for (const root of roots) {
        const path = await realpath(root)
        if (!(await stat(path)).isDirectory()) throw Error('Choisis un dossier.')
        if (resolved.some(existing => overlaps(existing, path) || overlaps(path, existing))) throw Error('Ce dossier est déjà présent ou inclus dans un autre dossier sélectionné.')
        resolved.push(path)
      }
      await mkdir(process.env.QG_ADDON_DATA, { recursive:true, mode:0o700 })
      const file = configPath(), tmp = `${file}.${randomUUID()}.tmp`
      await writeFile(tmp, JSON.stringify({ roots: resolved }), { mode:0o600 }); await rename(tmp, file)
      reply(200, { roots: resolved }); return true
    }
    const roots = await getRoots(); if (!roots.length) { reply(400, { error:'Choisis un dossier dans les réglages.' }); return true }
    const selected = url.searchParams.get('root') || (roots.length === 1 ? roots[0] : '')
    if (!roots.includes(selected)) throw Error('Dossier non configuré.')
    const root = await realpath(selected)
    if (root !== selected) throw Error('Le dossier configuré a changé. Ajoute-le à nouveau dans les réglages.')
    const path = url.searchParams.get('path') || ''
    const resolved = await target(root, path)
    if (url.pathname === '/api/markdown/list' && req.method === 'GET') {
      const entries = await readdir(resolved, { withFileTypes:true })
      reply(200, { entries: entries.filter(item => !item.name.startsWith('.') && (item.isDirectory() || (item.isFile() && /\.md$/i.test(item.name)))).map(item => ({ name:item.name, directory:item.isDirectory() })).sort((a,b) => Number(b.directory) - Number(a.directory) || a.name.localeCompare(b.name)) }); return true
    }
    if (url.pathname === '/api/markdown/file' && req.method === 'GET') {
      if (!/\.md$/i.test(resolved) || !(await stat(resolved)).isFile() || (await stat(resolved)).size > 2 * 1024 * 1024) throw Error('Fichier Markdown invalide ou trop volumineux.')
      reply(200, { content:await readFile(resolved, 'utf8') }); return true
    }
    reply(404, { error:'Route inconnue.' }); return true
  } catch (error) { reply(400, { error:error.message }); return true }
}
