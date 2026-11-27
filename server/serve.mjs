// Sert le build de production + l'API. Utilisé par `yarn start`, après `yarn build`.
import { createServer } from 'node:http'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { handleApi } from './api.mjs'
import { serveStatic } from './static.mjs'

const DIST = join(dirname(fileURLToPath(import.meta.url)), '..', 'dist')
const PORT = Number(process.env.QG_PORT ?? process.env.BACKOFFICE_PORT ?? 7777)

createServer(async (req, res) => {
  try {
    if (await handleApi(req, res)) return
    await serveStatic(req, res, DIST)
  } catch (error) {
    console.error('[qg:server]', error.code ?? error.name)
    if (!res.headersSent) res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' })
    res.end('erreur interne du QG')
  }
}).listen(PORT, '127.0.0.1', () => console.log(`QG → http://localhost:${PORT}`))
