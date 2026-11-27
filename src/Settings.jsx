import { useEffect, useState } from 'react'
import { Heading, Text } from '@qg/ui/chakra'
import Services from './Services.jsx'
import AddonsSettings from './AddonsSettings.jsx'
import Connections from './Connections.jsx'

export default function Settings() {
  const [addons, setAddons] = useState(null)
  useEffect(() => {
    const bridge = window.qgDesktop?.addons
    if (!bridge) { setAddons([]); return }
    let active = true
    const refresh = () => bridge.list().then(value => { if (active) setAddons(value) }).catch(() => {})
    const unsubscribe = bridge.subscribe(refresh); refresh()
    return () => { active = false; unsubscribe() }
  }, [])
  return <main className={`settings-page${addons?.length === 0 ? ' is-empty' : ''}`}>
    {addons?.length > 0 && <><Heading fontSize="24px">Réglages</Heading><Text mt="8px" color="qg.soft">Les préférences du QG.</Text></>}
    <AddonsSettings items={addons} onInstalled={setAddons} />
    {addons?.length > 0 && <><Connections addons={addons} /><Services embedded addons={addons} /></>}
  </main>
}
