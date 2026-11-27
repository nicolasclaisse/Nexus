import { useEffect, useState } from 'react'
import { Box, Button, Heading, Notice, Text } from '@qg/ui/chakra'

export default function Connections({ addons }) {
  const [busy, setBusy] = useState(''), [error, setError] = useState('')
  const [states, setStates] = useState({})
  const connections = new Map()
  for (const addon of addons) for (const connection of addon.connections || []) {
    const existing = connections.get(connection.id)
    if (existing) existing.addons.push(addon.name)
    else connections.set(connection.id, { ...connection, addonId: addon.id, addons: [addon.name] })
  }
  const key = [...connections.values()].map(connection => `${connection.addonId}:${connection.id}`).join('|')
  useEffect(() => {
    const bridge = window.qgDesktop?.connections
    if (!bridge) return
    let active = true
    const refresh = id => {
      for (const item of connections.values()) if (!id || id === item.id) {
        bridge.status(item.addonId, item.id).then(value => { if (active) setStates(current => ({ ...current, [item.id]: value.state })) }).catch(() => { if (active) setStates(current => ({ ...current, [item.id]: 'unknown' })) })
      }
    }
    const unsubscribe = bridge.subscribe(refresh); refresh()
    return () => { active = false; unsubscribe() }
  }, [key])
  if (!connections.size) return null
  const run = async (connection, action) => {
    if (action === 'clear' && !window.confirm(`Déconnecter ${connection.name} ? La session sera effacée pour tous les add-ons qui l’utilisent.`)) return
    setBusy(connection.id); setError('')
    try { await window.qgDesktop.connections[action](connection.addonId, connection.id) }
    catch (cause) { setError(cause.message) }
    finally { setBusy('') }
  }
  return <section className="connections-settings" aria-label="Connexions">
    <Heading fontSize="20px">Connexions</Heading>
    {error && <Notice>{error}</Notice>}
    {[...connections.values()].map(connection => <Box key={connection.id} className="settings-card" mt="12px" display="flex" alignItems="center" gap="12px" justifyContent="space-between" flexWrap="wrap">
      <Box><Text fontWeight="600">{connection.name}</Text><Text color="qg.faint" fontSize="11px">{connection.addons.join(' · ')}</Text></Box>
      <Box display="flex" gap="8px"><Button disabled={!!busy} onClick={() => run(connection, 'open')}>{states[connection.id] === 'signed-out' ? 'Se connecter' : 'Ouvrir'}</Button><Button variant="ghost" disabled={!!busy} onClick={() => run(connection, 'clear')}>Déconnecter</Button></Box>
    </Box>)}
  </section>
}
