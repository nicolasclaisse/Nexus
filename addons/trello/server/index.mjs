import { createTrelloClient } from './trello.mjs'
import { readCredentials, deleteCredentials } from './credentials.mjs'
import { beginAuthorization, validCredentials, beforeStop, authorizationState, cancelAuthorization } from './oauth.mjs'
import { readJsonBody } from '@qg/http/server'

const client = createTrelloClient({ credentials: validCredentials })
export { beforeStop }
export const beforeShutdown = beforeStop
export async function handleApi(req, res) {
  const path = new URL(req.url, 'http://localhost').pathname
  if (!path.startsWith('/api/addons/trello/')) return false
  const send = (status, data) => { res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }); res.end(JSON.stringify(data)) }
  try {
    if (req.method === 'GET' && path === '/api/addons/trello/status') send(200, { connected: !!(await readCredentials()), authorization: authorizationState() })
    else if (req.method === 'POST' && path === '/api/addons/trello/authorize') { const body = await readJsonBody(req, { limit: 4096 }); send(200, await beginAuthorization(body.clientId)) }
    else if (req.method === 'POST' && path === '/api/addons/trello/cancel-authorization') { cancelAuthorization(); send(200, {}) }
    else if (req.method === 'GET' && path === '/api/addons/trello/boards') send(200, await client.boards())
    else if (req.method === 'GET' && /^\/api\/addons\/trello\/boards\/[a-f0-9]{24}$/.test(path)) send(200, await client.board(path.split('/').at(-1)))
    else if (req.method === 'POST' && path === '/api/addons/trello/cards') send(201, await client.createCard(await readJsonBody(req, { limit: 40000 })))
    else if (req.method === 'PUT' && /^\/api\/addons\/trello\/cards\/[a-f0-9]{24}$/.test(path)) send(200, await client.updateCard(path.split('/').at(-1), await readJsonBody(req, { limit: 40000 })))
    else if (req.method === 'DELETE' && /^\/api\/addons\/trello\/cards\/[a-f0-9]{24}$/.test(path)) send(200, await client.deleteCard(path.split('/').at(-1)))
    else if (req.method === 'POST' && /^\/api\/addons\/trello\/boards\/[a-f0-9]{24}\/lists$/.test(path)) { const body = await readJsonBody(req, { limit: 4096 }); send(201, await client.createList(path.split('/')[5], body.name)) }
    else if (req.method === 'PUT' && /^\/api\/addons\/trello\/lists\/[a-f0-9]{24}$/.test(path)) { const body = await readJsonBody(req, { limit: 4096 }); send(200, await client.renameList(path.split('/').at(-1), body.name)) }
    else if (req.method === 'POST' && path === '/api/addons/trello/disconnect') { cancelAuthorization(); await deleteCredentials(); send(200, { connected: false }) }
    else send(404, { error: 'Route inconnue.' })
  } catch (error) { send(error.status || 500, { error: error.message || 'Erreur Trello.' }) }
  return true
}
