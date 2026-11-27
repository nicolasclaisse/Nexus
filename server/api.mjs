import { rejectNonLocal } from '@qg/http/server'
import { handleAppOrder } from './app-order.mjs'

// In browser development the shell has no native add-on bridge.
export async function handleApi(req, res) {
  const path = new URL(req.url, 'http://localhost').pathname
  if (!path.startsWith('/api/')) return false
  if (rejectNonLocal(req, res) || await handleAppOrder(req, res)) return true
  res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' })
  res.end('route inconnue')
  return true
}
