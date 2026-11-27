import { useEffect, useRef, useState } from 'react'
import { get, post } from '@qg/http/client'
import { Box, Button, Dialog, Heading, Input, Notice, Portal, Select, StatusBadge, Text } from '@qg/ui/chakra'

const memory = value => value == null ? '—' : value >= 1024 * 1024 ? `${(value / 1024 / 1024).toFixed(1)} Gio` : `${Math.round(value / 1024)} Mio`
export default function Ports() {
  const [data, setData] = useState(null), [busy, setBusy] = useState(true), [error, setError] = useState('')
  const [query, setQuery] = useState(''), [project, setProject] = useState('all'), [status, setStatus] = useState('active'), [sort, setSort] = useState('memory')
  const [selection, setSelection] = useState(null), [stopping, setStopping] = useState(false), [actionError, setActionError] = useState(''), [notice, setNotice] = useState('')
  const refresh = useRef(null), cancel = useRef(null), operation = useRef(false)
  useEffect(() => {
    let disposed = false, controller
    const load = async () => {
      if (controller) return
      controller = new AbortController(); setBusy(true)
      const timer = setTimeout(() => controller.abort(), 20000)
      try {
        const next = await get('/api/ports', { signal: controller.signal, cache: 'no-store' })
        if (!disposed) { setData(next); setError('') }
      } catch (error) {
        if (!disposed) setError(error.status === 404
          ? 'Le serveur du QG n’a pas encore chargé l’app Ports. Quitte complètement QG Electron avec ⌘Q, puis rouvre-le depuis Applications. Un simple rechargement de la page ne suffit pas.'
          : error.name === 'AbortError' ? 'Le relevé a expiré. Réessaie.' : error.message)
      }
      finally { clearTimeout(timer); controller = null; if (!disposed) setBusy(false) }
    }
    refresh.current = load; load()
    return () => { disposed = true; controller?.abort(); refresh.current = null }
  }, [])
  const choose = (row, force = false) => { setActionError(''); setSelection({ ...row, force }) }
  const stop = async () => {
    if (operation.current) return
    operation.current = true; setStopping(true); setActionError(''); setNotice('')
    try {
      const result = await post('/api/ports/stop', { token: selection.token, force: selection.force })
      if (result.stopped) { setSelection(null); setNotice(`Processus ${result.pid} arrêté.`); await refresh.current?.() }
      else { setSelection(current => ({ ...current, canForce: true, force: false })); setActionError(result.message) }
    } catch (error) { setActionError(error.message) }
    finally { operation.current = false; setStopping(false) }
  }
  const rows = data?.rows || [], projects = data?.projects || []
  const unique = new Map(rows.filter(row => row.active).map(row => [row.pid, row]))
  const totalMemory = [...unique.values()].reduce((sum, row) => sum + row.rssKiB, 0)
  const search = query.toLocaleLowerCase('fr').trim()
  const filtered = rows.filter(row => (project === 'all' || row.projects.includes(project))
    && (status === 'all' || (status === 'active' ? row.active : !row.active))
    && (!search || [row.port, row.pid, row.command, ...row.labels, ...row.projects].join(' ').toLocaleLowerCase('fr').includes(search)))
    .sort((a,b) => sort === 'memory' ? (b.treeRssKiB || 0) - (a.treeRssKiB || 0) || a.port-b.port : a.port-b.port || (a.pid || 0)-(b.pid || 0))
  return <main className="ports-page" aria-busy={busy}>
    <div className="ports-heading"><div><Heading fontSize="24px">Ports</Heading><Text mt="6px" color="qg.soft">Les services de tous les projets DevDash de la machine.</Text></div>
      <Button disabled={busy || stopping} onClick={() => refresh.current?.()}>{busy ? 'Relevé…' : 'Actualiser'}</Button></div>
    <div className="ports-summary" role="status">{data && <><span>{new Set(rows.filter(row => row.active).map(row => row.port)).size} ports en écoute</span><span>{unique.size} processus</span><span>{memory(totalMemory)} RSS des processus en écoute</span><span>Actualisé à {new Date(data.at).toLocaleTimeString('fr-FR')}</span></>}</div>
    {error && <Notice>{error}{data ? ' Le dernier relevé reste affiché.' : ''}</Notice>}
    {notice && <Notice status="success">{notice}</Notice>}
    <div className="ports-filters">
      <Input aria-label="Rechercher un port ou un processus" placeholder="Port, service, PID…" value={query} onChange={event => setQuery(event.target.value)} />
      <Select aria-label="Environnement" value={project} onChange={event => setProject(event.target.value)}><option value="all">Tous les environnements</option>{projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</Select>
      <Select aria-label="État des ports" value={status} onChange={event => setStatus(event.target.value)}><option value="active">En écoute</option><option value="all">Tous les ports connus</option><option value="free">Libres</option></Select>
      <Select aria-label="Trier les ports" value={sort} onChange={event => setSort(event.target.value)}><option value="memory">RAM décroissante</option><option value="port">Numéro de port</option></Select>
    </div>
    <div className="ports-table-wrap"><table className="ports-table"><thead><tr><th>Port</th><th>Service / environnement</th><th>Processus</th><th>RAM</th><th>État</th><th><span className="sr-only">Actions</span></th></tr></thead>
      <tbody>{filtered.map(row => <tr key={row.id}>
        <td className="ports-number">{row.port}</td><td><strong>{row.labels.join(' · ') || row.command}</strong><div className="ports-muted">{row.projects.join(' · ')}</div></td>
        <td>{row.active ? <><span>{row.command}</span><div className="ports-muted">PID {row.pid}{row.childCount ? ` · ${row.childCount} sous-processus` : ''}</div></> : '—'}</td>
        <td className="ports-memory" title="Mémoire résidente RSS : indicateur de tendance, mémoire partagée potentiellement comptée plusieurs fois, hors swap et compression.">{row.active ? <>{memory(row.treeRssKiB)}{row.childCount > 0 && <div className="ports-muted">dont {memory(row.rssKiB)} pour le parent</div>}</> : '—'}</td>
        <td><StatusBadge tone={row.active ? 'ok' : 'neutral'}>{row.active ? 'En écoute' : 'Libre'}</StatusBadge></td>
        <td>{row.active && <Button size="xs" variant="qgDanger" disabled={stopping || busy || !!row.protectedReason} title={row.protectedReason || 'Arrêter le processus et ses sous-processus'} onClick={() => choose(row)}>Arrêter</Button>}{row.protectedReason && <div className="ports-protected">Protégé</div>}</td>
      </tr>)}</tbody></table>
      {!busy && !error && !filtered.length && <Text p="24px" color="qg.soft">Aucun port ne correspond à ces filtres.</Text>}
    </div>
    <Dialog.Root open={!!selection} placement="center" role="alertdialog" initialFocusEl={() => cancel.current} closeOnEscape={!stopping} closeOnInteractOutside={!stopping} onOpenChange={({open}) => { if (!open && !stopping) setSelection(null) }}>
      <Portal><Dialog.Backdrop /><Dialog.Positioner><Dialog.Content bg="qg.surface" color="qg.text" border="1px solid" borderColor="qg.line" borderRadius="12px" width="min(500px, calc(100vw - 32px))" p="22px">
        <Dialog.Title fontSize="17px" mb="12px">{selection?.force ? 'Forcer l’arrêt du processus ?' : 'Arrêter ce processus ?'}</Dialog.Title>
        <Dialog.Description><strong>{selection?.labels.join(' · ') || selection?.command}</strong> — port {selection?.port}, PID {selection?.pid}.
          {selection?.childCount > 0 && <> Ses {selection.childCount} sous-processus seront également arrêtés ({memory(selection.treeRssKiB)} RSS au relevé).</>}
          {selection?.otherPorts.length > 1 && <> Ports concernés : {selection.otherPorts.join(', ')}.</>}
          <br />{selection?.force ? 'L’arrêt forcé coupe immédiatement le processus, sans lui laisser terminer son travail.' : 'Un arrêt normal sera demandé. Son gestionnaire peut le relancer automatiquement.'}</Dialog.Description>
        {actionError && <Notice>{actionError}</Notice>}
        <Box display="flex" flexWrap="wrap" justifyContent="space-between" gap="8px" mt="20px"><Button ref={cancel} disabled={stopping} onClick={() => setSelection(null)}>Annuler</Button>
          <Box display="flex" flexWrap="wrap" gap="8px" justifyContent="flex-end">
          {selection?.canForce && !selection.force && <Button variant="qgDanger" disabled={stopping} onClick={() => setSelection(current => ({...current, force:true}))}>Forcer…</Button>}
          <Button variant="qgDanger" color="qg.warn" borderColor="qg.warn" disabled={stopping} onClick={stop}>{stopping ? 'Arrêt en cours…' : selection?.force ? 'Confirmer l’arrêt forcé' : 'Confirmer l’arrêt'}</Button></Box></Box>
      </Dialog.Content></Dialog.Positioner></Portal>
    </Dialog.Root>
  </main>
}
