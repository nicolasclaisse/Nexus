const base = 'https://api.trello.com/1/'
function safeTrelloUrl(value) {
  try { const url = new URL(value); return url.protocol === 'https:' && url.hostname === 'trello.com' && !url.username && !url.password && !url.port ? url.href : '' } catch { return '' }
}

export function createTrelloClient({ credentials, fetcher = fetch }) {
  async function request(path, params = {}, { method = 'GET', body } = {}) {
    const auth = await credentials()
    if (!auth?.token) throw Object.assign(new Error('Connecte ton compte Trello dans les réglages.'), { status: 401 })
    const url = new URL(path, base)
    for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value)
    const authorization = auth.apiKey ? `OAuth oauth_consumer_key="${auth.apiKey}", oauth_token="${auth.token}"` : `Bearer ${auth.token}`
    let response
    try { response = await fetcher(url, { method, headers: { Accept: 'application/json', Authorization: authorization, ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(15000) }) }
    catch { throw Object.assign(new Error(method === 'GET' ? 'Trello ne répond pas. Vérifie ta connexion.' : 'Trello ne répond pas. Vérifie si la modification a été appliquée avant de réessayer.'), { status: 502 }) }
    if (!response.ok) {
      const status = response.status
      const message = status === 401 ? 'La connexion Trello a expiré ou a été révoquée.' : status === 403 ? 'Accès refusé à cette ressource Trello.' : status === 429 ? 'Trop de demandes à Trello. Réessaie dans un instant.' : method === 'GET' ? 'Impossible de charger les données Trello.' : 'Trello a refusé la modification.'
      throw Object.assign(new Error(message), { status: status === 401 || status === 403 || status === 429 ? status : 502 })
    }
    if (response.status === 204) return null
    return response.json()
  }
  const validId = id => { if (typeof id !== 'string' || !/^[a-f0-9]{24}$/.test(id)) throw Object.assign(new Error('Identifiant Trello invalide.'), { status: 400 }); return id }
  const nameOf = name => { if (typeof name !== 'string' || !name.trim() || name.length > 512) throw Object.assign(new Error('Le titre doit contenir entre 1 et 512 caractères.'), { status: 400 }); return name.trim() }
  const descriptionOf = desc => { if (typeof desc !== 'string' || desc.length > 16384) throw Object.assign(new Error('Description invalide ou trop longue.'), { status: 400 }); return desc }
  return {
    async boards() {
      const boards = await request('members/me/boards', { filter: 'open', fields: 'name,url,starred,closed' })
      if (!Array.isArray(boards)) throw new Error('Réponse Trello invalide.')
      return boards.filter(board => !board.closed).map(({ id, name, url, starred }) => ({ id, name, url: safeTrelloUrl(url), starred: !!starred }))
        .sort((a, b) => Number(b.starred) - Number(a.starred) || a.name.localeCompare(b.name, 'fr', { sensitivity: 'base' }))
    },
    async board(id) {
      if (typeof id !== 'string' || !/^[a-f0-9]{24}$/.test(id)) throw Object.assign(new Error('Tableau invalide.'), { status: 400 })
      const [lists, cards] = await Promise.all([
        request(`boards/${id}/lists`, { filter: 'open', fields: 'name,pos' }),
        request(`boards/${id}/cards`, { filter: 'open', fields: 'name,idList,idShort,url,labels,due,dueComplete,pos,desc' }),
      ])
      if (!Array.isArray(lists) || !Array.isArray(cards)) throw new Error('Réponse Trello invalide.')
      return lists.sort((a, b) => a.pos - b.pos).map(list => ({ id: list.id, name: list.name,
        cards: cards.filter(card => card.idList === list.id).sort((a, b) => a.pos - b.pos).map(({ id, name, idShort, url, labels, due, dueComplete, desc, pos }) => ({ id, name, number: idShort, url: safeTrelloUrl(url), labels, due, dueComplete, desc, pos })) }))
    },
    async createCard(value) {
      const body = { idList: validId(value?.listId), name: nameOf(value?.name), desc: descriptionOf(value?.desc ?? '') }
      const card = await request('cards', {}, { method: 'POST', body })
      return { id: card.id }
    },
    async updateCard(id, value) {
      validId(id)
      if (!value || typeof value !== 'object' || Array.isArray(value)) throw Object.assign(new Error('Carte invalide.'), { status: 400 })
      const body = {}
      if ('name' in value) body.name = nameOf(value.name)
      if ('desc' in value) body.desc = descriptionOf(value.desc)
      if ('listId' in value) body.idList = validId(value.listId)
      if ('pos' in value) {
        if (value.pos !== 'top' && value.pos !== 'bottom' && !(Number.isFinite(value.pos) && value.pos > 0)) throw Object.assign(new Error('Position invalide.'), { status: 400 })
        body.pos = value.pos
      }
      if (!Object.keys(body).length) throw Object.assign(new Error('Aucune modification.'), { status: 400 })
      const card = await request(`cards/${id}`, {}, { method: 'PUT', body })
      return { id: card.id }
    },
    async deleteCard(id) { validId(id); await request(`cards/${id}`, {}, { method: 'DELETE' }); return { deleted: true } },
    async createList(boardId, name) {
      validId(boardId)
      const list = await request(`boards/${boardId}/lists`, { name: nameOf(name) }, { method: 'POST' })
      return { id: list.id }
    },
    async renameList(id, name) {
      validId(id)
      const list = await request(`lists/${id}`, {}, { method: 'PUT', body: { name: nameOf(name) } })
      return { id: list.id }
    },
  }
}
