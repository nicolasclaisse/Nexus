export function isLocalRequest(req) {
  const host = req.headers.host ?? ''
  return /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/.test(host)
    && (!req.headers.origin || req.headers.origin === `http://${host}`)
    && req.headers['sec-fetch-site'] !== 'cross-site'
}

export function readJsonBody(req, { limit = 5_000_000, tooLargeMessage = 'corps de requête trop volumineux', invalidMessage = 'corps de requête illisible' } = {}) {
  if (!Number.isSafeInteger(limit) || limit < 1) throw new RangeError('Limite JSON invalide')
  return new Promise((resolve, reject) => {
    let chunks = [], size = 0, settled = false
    const cleanup = () => {
      req.off('data', onData); req.off('end', onEnd)
      req.off('error', onError); req.off('aborted', onAbort)
    }
    const fail = error => { if (!settled) { settled = true; chunks = []; reject(error) } }
    const onData = chunk => {
      if (settled) return // Discard further data after rejection, without retaining it.
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
      size += buffer.length
      if (size > limit) fail(new Error(tooLargeMessage))
      else chunks.push(buffer)
    }
    const onEnd = () => {
      cleanup()
      if (settled) return
      try { const data = JSON.parse(Buffer.concat(chunks).toString('utf8')); settled = true; chunks = []; resolve(data) }
      catch { fail(new Error(invalidMessage)) }
    }
    const onError = error => { fail(error); cleanup() }
    const onAbort = () => { fail(new Error('requête interrompue')); cleanup() }
    req.on('data', onData); req.once('end', onEnd)
    req.once('error', onError); req.once('aborted', onAbort)
  })
}

export function rejectNonLocal(req, res) {
  if (isLocalRequest(req)) return false
  res.writeHead(403, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  res.end(JSON.stringify({ error: 'Accès local uniquement' }))
  return true
}

// Shared by all standalone apps and the hub. Keep business handlers independent.
export function apiPlugin(name, handleApi) {
  return {
    name,
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        try {
          if (new URL(req.url, 'http://localhost').pathname.startsWith('/api/') && rejectNonLocal(req, res)) return
          if (!(await handleApi(req, res))) next()
        } catch (error) { next(error) }
      })
    },
  }
}
