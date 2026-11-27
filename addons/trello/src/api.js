import { get, post } from '@qg/http/client'

export const api = {
  status: () => get('/api/addons/trello/status'),
  boards: options => get('/api/addons/trello/boards', options),
  board: (id, options) => get(`/api/addons/trello/boards/${encodeURIComponent(id)}`, options),
  disconnect: () => post('/api/addons/trello/disconnect', {}),
  authorize: clientId => post('/api/addons/trello/authorize', { clientId }),
  cancelAuthorization: () => post('/api/addons/trello/cancel-authorization', {}),
  createCard: value => post('/api/addons/trello/cards', value),
  updateCard: (id, value) => post(`/api/addons/trello/cards/${encodeURIComponent(id)}`, value, 'PUT'),
  deleteCard: id => post(`/api/addons/trello/cards/${encodeURIComponent(id)}`, {}, 'DELETE'),
  createList: (id, name) => post(`/api/addons/trello/boards/${encodeURIComponent(id)}/lists`, { name }),
  renameList: (id, name) => post(`/api/addons/trello/lists/${encodeURIComponent(id)}`, { name }, 'PUT'),
}
