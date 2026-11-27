import { useEffect, useRef, useState } from 'react'
import { Box, Button, Dialog, Heading, Notice, Portal, StatusBadge, Text } from '@qg/ui/chakra'

const labels = { running: 'En marche', stopped: 'Arrêté', starting: 'Démarrage…', restarting: 'Relance…', error: 'En erreur', unresponsive: 'Ne répond pas' }
export default function Services({ embedded = false, addons = [] }) {
  const bridge = window.qgDesktop?.services
  const [data, setData] = useState(null), [loading, setLoading] = useState(false), [pending, setPending] = useState(false)
  const [error, setError] = useState(''), [selection, setSelection] = useState(null), [notice, setNotice] = useState('')
  const cancel = useRef(null), operation = useRef(false), alive = useRef(false)
  useEffect(() => {
    alive.current = true
    if (!bridge) return () => { alive.current = false }
    let active = true
    const unsubscribe = bridge.subscribe(value => { if (active) { setData(value) } })
    setLoading(true)
    bridge.getState().then(value => { if (active) setData(value) }).catch(() => { if (active) setError('Les services ne sont pas disponibles. Quitte puis rouvre QG Electron pour charger cette fonction.') }).finally(() => { if (active) setLoading(false) })
    return () => { active = false; alive.current = false; unsubscribe() }
  }, [bridge])
  const refresh = async () => {
    setLoading(true); setError('')
    try { const value = await bridge.getState(); if (alive.current) setData(value) }
    catch (error) { if (alive.current) setError(error.message) }
    finally { if (alive.current) setLoading(false) }
  }
  const restart = async () => {
    if (operation.current) return
    operation.current = true; setPending(true); setError(''); setNotice('')
    const service = selection
    try {
      if (service.action === 'remove') {
        await window.qgDesktop.addons.remove(service.id)
        const result = await bridge.getState()
        if (alive.current) { setData(result); setSelection(null); setNotice(`${service.name} retiré.`) }
      } else {
        const result = await bridge[service.action === 'stop' ? 'stop' : 'restart'](service.id)
        if (alive.current) { setData(result); setSelection(null); setNotice(`${service.name} : action terminée.`) }
      }
    } catch (error) { if (alive.current) setError(error.message) }
    finally { operation.current = false; if (alive.current) setPending(false) }
  }
  const busy = loading || pending || !!data?.busy
  return <section className={`services-page${embedded ? ' services-embedded' : ''}`}>
    <div className="services-heading"><div><Heading fontSize="24px">Services</Heading></div>
      <Button disabled={!bridge || busy} onClick={refresh}>{loading ? 'Vérification…' : 'Actualiser'}</Button></div>
    {!bridge && <Notice status="warning">{window.qgDesktop ? 'Quitte complètement QG Electron avec ⌘Q, puis rouvre-le pour activer cette app.' : 'La gestion des services est disponible dans QG Electron.'}</Notice>}
    {error && !selection && <Notice>{error}</Notice>}
    {notice && <Notice status="success">{notice}</Notice>}
    <div className="services-grid">{data?.services.filter(service => service.addon).map(service => <article className="service-card" key={service.id}>
      <div className="service-card-heading"><Heading fontSize="16px">{service.name}</Heading><StatusBadge tone={service.status === 'running' ? 'ok' : ['error','unresponsive'].includes(service.status) ? 'warn' : 'neutral'}>{data.busy === service.id ? 'Relance…' : labels[service.status] || service.status}</StatusBadge></div>
      <Text mt="12px" color="qg.soft" fontSize="13px">{addons.find(addon => addon.id === service.id)?.version ? `Version ${addons.find(addon => addon.id === service.id).version}` : service.description}</Text>
      {service.kind === 'app' && <Text mt="10px" fontSize="13px" color="qg.soft">RAM du processus : {service.rssKiB == null ? '—' : `${(service.rssKiB / 1024).toFixed(1)} Mio`}{service.memoryDeltaKiB != null && ` (${service.memoryDeltaKiB >= 0 ? '+' : ''}${(service.memoryDeltaKiB / 1024).toFixed(1)} Mio depuis le premier relevé)`}</Text>}
      <div className="service-details">{service.pid && <span>PID {service.pid}</span>}{service.port && <span>Port {service.port}</span>}</div>
      {service.error && <Text mt="10px" fontSize="12px" color="qg.warn">{service.error}</Text>}
      <Box display="flex" gap="8px" mt="auto" flexWrap="wrap"><Button disabled={busy || service.canRestart === false} title={service.protectedReason} onClick={() => { setError(''); setSelection({ ...service, action: 'restart' }) }}>{service.canRestart === false ? 'QG protégé' : service.status === 'stopped' ? 'Démarrer' : 'Relancer'}</Button>{service.kind === 'app' && service.status !== 'stopped' && <Button disabled={busy} onClick={() => { setError(''); setSelection({ ...service, action: 'stop' }) }}>Arrêter</Button>}<Button disabled={busy} variant="ghost" color="qg.warn" onClick={() => { setError(''); setSelection({ ...service, action: 'remove' }) }}>Supprimer</Button></Box>
    </article>)}</div>
    {data && !data.services.some(service => service.addon) && <Text color="qg.faint" fontSize="12px">Aucun service d’add-on.</Text>}
    {data?.services.some(service => service.addon) && <Text mt="16px" fontSize="11px" color="qg.faint">RAM relevée à l’ouverture ou sur Actualiser, pour le processus de chaque app uniquement. Dernier relevé : {new Date(data.at).toLocaleTimeString('fr-FR')} · Contrôle à l’ouverture ou sur Actualiser.</Text>}
    <Dialog.Root open={!!selection} placement="center" role="alertdialog" initialFocusEl={() => cancel.current} closeOnEscape={!pending} closeOnInteractOutside={!pending} onOpenChange={({open}) => { if (!open && !pending) setSelection(null) }}>
      <Portal><Dialog.Backdrop /><Dialog.Positioner><Dialog.Content bg="qg.surface" color="qg.text" border="1px solid" borderColor="qg.line" borderRadius="12px" width="min(480px, calc(100vw - 32px))" p="22px">
        <Dialog.Title fontSize="17px" mb="12px">{selection?.action === 'remove' ? 'Supprimer' : selection?.action === 'stop' ? 'Arrêter' : selection?.status === 'stopped' ? 'Démarrer' : 'Relancer'} {selection?.name} ?</Dialog.Title>
        <Dialog.Description>{selection?.action === 'remove' ? 'L’add-on sera retiré de Nexus. Ses fichiers et ses données seront conservés.' : 'Les requêtes en cours de cette app seront interrompues. Les tâches confiées à d’autres processus peuvent continuer. Nexus reste ouvert.'}</Dialog.Description>
        {error && <Notice>{error}</Notice>}
        <Box display="flex" justifyContent="space-between" gap="8px" mt="20px"><Button ref={cancel} disabled={pending} onClick={() => setSelection(null)}>Annuler</Button><Button variant={['stop','remove'].includes(selection?.action) ? 'qgDanger' : 'qgPrimary'} disabled={pending} onClick={restart}>{pending ? 'Opération en cours…' : 'Confirmer'}</Button></Box>
      </Dialog.Content></Dialog.Positioner></Portal>
    </Dialog.Root>
  </section>
}
