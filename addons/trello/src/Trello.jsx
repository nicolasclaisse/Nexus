import { useEffect, useState } from 'react'
import { AppMain, AppShell, AppSidebar, Button, Input, NavigationItem, NavigationList, Notice, SettingsButton, SettingsDialog, SidebarControls } from '@qg/ui/chakra'
import { useReadRequests } from '@qg/ui/read-requests'
import { api } from './api.js'
import { CardEditor, ListEditor } from './Editor.jsx'
import { positionForDrop } from './card-position.js'

function Card({ card, onOpen, onDragStart, onDragEnd, onDragOver, onDrop, dragging, moving }) {
  const content = <>
    {!!card.labels?.length && <div className="trello-labels">{card.labels.map(label => <span key={label.id} className={`trello-label trello-label-${label.color || 'none'}`}>{label.name || ' '}</span>)}</div>}
    <span>{card.name}</span>
    {card.due && <span className="trello-card-date">{card.dueComplete ? '✓ ' : ''}{new Date(card.due).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' })}</span>}
  </>
  return <button type="button" className={`trello-card${dragging ? ' is-dragging' : ''}`} onClick={onOpen} draggable={!moving} onDragStart={onDragStart} onDragEnd={onDragEnd} onDragOver={onDragOver} onDrop={onDrop}>{content}</button>
}

export default function Trello() {
  const reads = useReadRequests()
  const [status, setStatus] = useState(null), [boards, setBoards] = useState([]), [selected, setSelected] = useState('')
  const [lists, setLists] = useState(null), [query, setQuery] = useState(''), [error, setError] = useState('')
  const [busy, setBusy] = useState(false), [settingsOpen, setSettingsOpen] = useState(false)
  const [clientId, setClientId] = useState(''), [authorization, setAuthorization] = useState(null), [connecting, setConnecting] = useState(false)
  const [revision, setRevision] = useState(0)
  const [editor, setEditor] = useState(null)
  const [drag, setDrag] = useState(null), [drop, setDrop] = useState(null), [moving, setMoving] = useState(false)
  const loadBoards = async () => {
    const request = reads.start('boards'); setBusy(true); setError('')
    try {
      const result = await api.boards({ signal: request.signal })
      if (request.current()) { setBoards(result); setSelected(current => result.some(board => board.id === current) ? current : result[0]?.id || '') }
    } catch (cause) { if (request.current()) setError(cause.message) }
    finally { if (request.current()) setBusy(false); request.finish() }
  }
  useEffect(() => { let active = true; api.status().then(value => { if (active) { setStatus(value); if (value.connected) loadBoards() } }).catch(cause => { if (active) setError(cause.message) }); return () => { active = false } }, [])
  useEffect(() => {
    if (!authorization) return
    const refresh = () => api.status().then(value => { if (value.connected) { setStatus(value); setAuthorization(null); setSettingsOpen(false); loadBoards() } else if (value.authorization?.error) { setAuthorization(null); setError(value.authorization.error) } }).catch(() => {})
    addEventListener('focus', refresh)
    return () => removeEventListener('focus', refresh)
  }, [authorization])
  useEffect(() => {
    setLists(null)
    if (!selected) return
    const request = reads.start('board'); setBusy(true); setError('')
    api.board(selected, { signal: request.signal }).then(value => { if (request.current()) setLists(value) }).catch(cause => { if (request.current()) setError(cause.message) }).finally(() => { if (request.current()) setBusy(false); request.finish() })
    return () => reads.cancel('board')
  }, [selected, revision])
  useEffect(() => { setQuery(''); setEditor(null) }, [selected])
  const current = boards.find(board => board.id === selected)
  const disconnect = async () => {
    if (!window.confirm('Déconnecter Trello de Nexus ?')) return
    try { await api.disconnect(); reads.cancel('boards'); reads.cancel('board'); setStatus({ connected: false }); setBoards([]); setSelected(''); setLists(null) } catch (cause) { setError(cause.message) }
  }
  const connect = async event => {
    event.preventDefault(); setConnecting(true); setError('')
    try { setAuthorization(await api.authorize(clientId.trim())) } catch (cause) { setError(cause.message) } finally { setConnecting(false) }
  }
  const cancelConnect = async () => {
    try { await api.cancelAuthorization(); setAuthorization(null) } catch (cause) { setError(cause.message) }
  }
  const moveCard = async (event, targetId, targetCardId = null, after = false) => {
    if (!drag || moving) return
    event.preventDefault(); event.stopPropagation()
    const value = positionForDrop(lists, drag.cardId, drag.listId, targetId, targetCardId, after)
    setDrag(null); setDrop(null)
    if (!value) return
    setMoving(true); setError('')
    try { await api.updateCard(drag.cardId, value); setRevision(current => current + 1) }
    catch (cause) { setError(cause.message) }
    finally { setMoving(false) }
  }
  return <AppShell><AppSidebar>
    <SidebarControls><div className="nexus-title-row"><div className="brand"><b>Trello</b></div><SettingsButton onClick={() => setSettingsOpen(true)} /></div></SidebarControls>
    <NavigationList>{boards.map(board => <NavigationItem key={board.id} label={board.name} aria-current={selected === board.id} onClick={() => setSelected(board.id)} />)}</NavigationList>
  </AppSidebar><AppMain className="trello-main">
    <div className="trello-toolbar"><h1>{current?.name || 'Trello'}</h1><Button disabled={!status?.connected || busy} onClick={() => { loadBoards(); setRevision(value => value + 1) }}>Actualiser</Button></div>
    {error && <Notice>{error}</Notice>}
    {!status?.connected && status && <p className="trello-empty">Connecte ton compte Trello depuis les réglages pour afficher tes tableaux.</p>}
    {status?.connected && !boards.length && !busy && !error && <p className="trello-empty">Aucun tableau ouvert.</p>}
    {current && <Input className="trello-search" type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="Rechercher une carte…" aria-label="Rechercher une carte" />}
    {current && lists && <div className="trello-lists">{lists.map(list => {
      const filtered = list.cards.filter(card => card.name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()))
      return <section className={`trello-list${drop?.listId === list.id && !drop.cardId ? ' is-drop-target' : ''}`} key={list.id} onDragOver={event => { if (!drag || moving) return; event.preventDefault(); event.dataTransfer.dropEffect = 'move'; setDrop({ listId: list.id }) }} onDrop={event => moveCard(event, list.id)}><div className="trello-list-heading"><h2>{list.name} <span>{filtered.length}</span></h2><button type="button" className="trello-list-edit" aria-label={`Renommer ${list.name}`} title="Renommer" onClick={() => setEditor({ kind: 'list', list })}>✎</button></div><div className="trello-cards">{filtered.map(card => <div key={card.id} className={`trello-card-slot${drop?.cardId === card.id ? (drop.after ? ' drop-after' : ' drop-before') : ''}`}><Card card={card} moving={moving} dragging={drag?.cardId === card.id} onOpen={() => setEditor({ kind: 'card', card, listId: list.id })} onDragStart={event => { event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/plain', card.id); setDrag({ cardId: card.id, listId: list.id }) }} onDragEnd={() => { setDrag(null); setDrop(null) }} onDragOver={event => { if (!drag || moving) return; event.preventDefault(); event.stopPropagation(); event.dataTransfer.dropEffect = 'move'; const rect = event.currentTarget.getBoundingClientRect(); setDrop({ listId: list.id, cardId: card.id, after: event.clientY > rect.top + rect.height / 2 }) }} onDrop={event => { const rect = event.currentTarget.getBoundingClientRect(); moveCard(event, list.id, card.id, event.clientY > rect.top + rect.height / 2) }} /></div>)}{!filtered.length && <p className="trello-list-empty">Aucune carte</p>}</div><Button variant="ghost" className="trello-add-card" onClick={() => setEditor({ kind: 'card', listId: list.id })}>＋ Ajouter une carte</Button></section>
    })}<Button variant="ghost" className="trello-add-list" onClick={() => setEditor({ kind: 'list' })}>＋ Ajouter une liste</Button></div>}
    {busy && <p className="trello-empty" role="status">Chargement…</p>}
  </AppMain><SettingsDialog open={settingsOpen} onOpenChange={setSettingsOpen} title="Réglages"><div className="trello-settings">
    <h2>Compte Trello</h2>{error && <Notice>{error}</Notice>}{status?.connected ? <><p>Compte connecté.</p><Button onClick={disconnect}>Déconnecter</Button></> : <>
      <p>Configure un client OAuth public Trello avec les autorisations de lecture et d’écriture des tableaux, puis renseigne son identifiant.</p>
      <p>URL de retour : <code>http://127.0.0.1:17847/trello/oauth/callback</code></p>
      <form className="trello-connect-form" onSubmit={connect}><label htmlFor="trello-client-id">Identifiant du client OAuth</label><Input id="trello-client-id" value={clientId} onChange={event => setClientId(event.target.value)} required autoComplete="off" /><Button type="submit" disabled={connecting || !!authorization}>{connecting ? 'Préparation…' : 'Préparer la connexion'}</Button></form>
      {authorization && <><p><a className="trello-authorize" href={authorization.url} target="_blank" rel="noreferrer">Autoriser Trello</a> · Reviens ensuite dans Nexus.</p><Button variant="ghost" onClick={cancelConnect}>Annuler la connexion</Button></>}
    </>}
  </div></SettingsDialog>{editor?.kind === 'card' && <CardEditor key={editor.card?.id || `new-${editor.listId}`} card={editor.card} listId={editor.listId} lists={lists || []} onClose={() => setEditor(null)} onSave={async value => { if (editor.card) await api.updateCard(editor.card.id, value); else await api.createCard(value); setRevision(current => current + 1) }} onDelete={async () => { await api.deleteCard(editor.card.id); setRevision(current => current + 1) }} />}
    {editor?.kind === 'list' && <ListEditor key={editor.list?.id || 'new-list'} list={editor.list} onClose={() => setEditor(null)} onSave={async name => { if (editor.list) await api.renameList(editor.list.id, name); else await api.createList(selected, name); setRevision(current => current + 1) }} />}
  </AppShell>
}
