import { useState } from 'react'
import { Button, Input, Notice, SettingsActions, SettingsDialog, SettingsField, SettingsLayout, Textarea } from '@qg/ui/chakra'

export function CardEditor({ card, listId, lists, onClose, onSave, onDelete }) {
  const [name, setName] = useState(card?.name || ''), [desc, setDesc] = useState(card?.desc || ''), [destination, setDestination] = useState(listId)
  const [saving, setSaving] = useState(false), [error, setError] = useState('')
  const submit = async event => {
    event.preventDefault(); if (saving) return
    setError(''); setSaving(true)
    const data = card ? { ...(name.trim() !== card.name ? { name } : {}), ...(desc !== (card.desc || '') ? { desc } : {}), ...(destination !== listId ? { listId: destination } : {}) } : { name, desc, listId: destination }
    try { if (Object.keys(data).length) await onSave(data); onClose() } catch (cause) { setError(cause.message) } finally { setSaving(false) }
  }
  const remove = async () => {
    if (saving || !window.confirm(`Supprimer définitivement la carte « ${card.name} » sur Trello ?`)) return
    setError(''); setSaving(true)
    try { await onDelete(); onClose() } catch (cause) { setError(cause.message) } finally { setSaving(false) }
  }
  return <SettingsDialog open onOpenChange={open => { if (!open && !saving) onClose() }} title={card ? 'Modifier la carte' : 'Nouvelle carte'} busy={saving}>
    <form onSubmit={submit}><SettingsLayout>
      {error && <Notice>{error}</Notice>}
      <SettingsField label="Titre" htmlFor="trello-card-title"><Input id="trello-card-title" required maxLength={512} value={name} onChange={event => setName(event.target.value)} autoFocus /></SettingsField>
      <SettingsField label="Description" htmlFor="trello-card-desc"><Textarea id="trello-card-desc" value={desc} onChange={event => setDesc(event.target.value)} maxLength={16384} rows={6} /></SettingsField>
      <SettingsField label="Liste" htmlFor="trello-card-list"><select id="trello-card-list" value={destination} onChange={event => setDestination(event.target.value)}>{lists.map(list => <option key={list.id} value={list.id}>{list.name}</option>)}</select></SettingsField>
      {card?.url && <a href={card.url} target="_blank" rel="noreferrer" className="trello-authorize">Ouvrir dans Trello</a>}
      {card && <Button type="button" variant="ghost" color="qg.warn" disabled={saving} onClick={remove}>Supprimer la carte</Button>}
      <SettingsActions><Button type="button" disabled={saving} onClick={onClose}>Annuler</Button><Button type="submit" variant="qgPrimary" disabled={saving || !name.trim()}>{saving ? 'Enregistrement…' : 'Enregistrer'}</Button></SettingsActions>
    </SettingsLayout></form>
  </SettingsDialog>
}

export function ListEditor({ list, onClose, onSave }) {
  const [name, setName] = useState(list?.name || ''), [saving, setSaving] = useState(false), [error, setError] = useState('')
  const submit = async event => {
    event.preventDefault(); if (saving) return
    setError(''); setSaving(true)
    try { if (!list || name.trim() !== list.name) await onSave(name); onClose() } catch (cause) { setError(cause.message) } finally { setSaving(false) }
  }
  return <SettingsDialog open onOpenChange={open => { if (!open && !saving) onClose() }} title={list ? 'Renommer la liste' : 'Nouvelle liste'} busy={saving}>
    <form onSubmit={submit}><SettingsLayout>
      {error && <Notice>{error}</Notice>}
      <SettingsField label="Nom" htmlFor="trello-list-name"><Input id="trello-list-name" required maxLength={512} value={name} onChange={event => setName(event.target.value)} autoFocus /></SettingsField>
      <SettingsActions><Button type="button" disabled={saving} onClick={onClose}>Annuler</Button><Button type="submit" variant="qgPrimary" disabled={saving || !name.trim()}>{saving ? 'Enregistrement…' : 'Enregistrer'}</Button></SettingsActions>
    </SettingsLayout></form>
  </SettingsDialog>
}
