import { readFile, realpath } from 'node:fs/promises'
import { extname, isAbsolute, relative, resolve, sep } from 'node:path'

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2' }
const inside = (root, target) => {
  const rel = relative(root, target)
  return rel !== '' && rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel)
}

export async function serveStatic(req, res, root) {
  const text = (code, message) => { res.writeHead(code, { 'content-type': 'text/plain; charset=utf-8' }); res.end(req.method === 'HEAD' ? undefined : message) }
  if (!['GET', 'HEAD'].includes(req.method)) { res.setHeader('Allow', 'GET, HEAD'); text(405, 'méthode non autorisée'); return }
  let pathname
  try { pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname) }
  catch { text(400, 'chemin invalide'); return }
  const target = resolve(root, `.${pathname === '/' ? '/index.html' : pathname}`)
  if (!inside(resolve(root), target)) { text(403, 'chemin hors du build'); return }
  try {
    // Resolve symlinks too: dist must never expose files outside the build.
    const [canonicalRoot, canonicalFile] = await Promise.all([realpath(root), realpath(target)])
    if (!inside(canonicalRoot, canonicalFile)) { text(403, 'chemin hors du build'); return }
    const body = await readFile(canonicalFile)
    res.writeHead(200, { 'content-type': MIME[extname(target)] ?? 'application/octet-stream', 'content-length': body.length })
    res.end(req.method === 'HEAD' ? undefined : body)
  } catch (error) {
    if (['ENOENT', 'ENOTDIR', 'EISDIR'].includes(error.code)) text(404, 'introuvable')
    else throw error
  }
}
