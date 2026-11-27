import { useState } from 'react'
import { Button, Heading, Notice, Text } from '@qg/ui/chakra'

// Official add-ons are installed from their GitHub releases.
const OFFICIAL_ADDONS = [
  { id: 'devdash', name: 'DevDash', description: 'Gestionnaire de process.' },
  { id: 'github', name: 'GitHub', description: 'Pull requests et intégration continue.' },
  { id: 'markdown', name: 'Markdown', description: 'Lecteur de fichiers Markdown.' },
  { id: 'trello', name: 'Trello', description: 'Tableaux et cartes Trello.' },
]

export default function AddonsHome({ onInstalled, installed = [] }) {
  const bridge = window.qgDesktop?.addons
  const [busy, setBusy] = useState(false), [error, setError] = useState('')
  const openLocal = async () => {
    setBusy(true); setError('')
    try {
      const result = await bridge.install()
      if (result?.length) onInstalled(result)
    } catch (error) { setError(error.message) }
    finally { setBusy(false) }
  }
  const installOfficial = async id => {
    setBusy(true); setError('')
    try { const result = await bridge.installOfficial(id); if (result?.length) onInstalled(result) }
    catch (error) { setError(error.message) } finally { setBusy(false) }
  }
  return <div className="addons-home">
    <section className="addons-home-pane" aria-labelledby="addons-market-title">
      <div className="addons-home-content">
        <Heading id="addons-market-title" fontSize="24px">Market</Heading>
        <Text mt="8px" color="qg.soft">Les add-ons officiels de Nexus.</Text>
        {OFFICIAL_ADDONS.length ? <div className="addons-market-list">{OFFICIAL_ADDONS.map(addon => <article className="addons-market-item" key={addon.id}>
          <div><Text fontWeight="600">{addon.name}</Text><Text mt="4px" fontSize="12px" color="qg.soft">{addon.description}</Text></div>
          <Button onClick={() => installOfficial(addon.id)} disabled={!bridge || busy || installed.some(item => item.id === addon.id)}>{installed.some(item => item.id === addon.id) ? 'Installé' : 'Ajouter'}</Button>
        </article>)}</div>
          : <Text className="addons-home-empty" color="qg.faint">Aucun add-on officiel pour le moment.</Text>}
      </div>
    </section>
    <section className="addons-home-pane" aria-labelledby="addons-local-title">
      <div className="addons-home-content">
        <Heading id="addons-local-title" fontSize="24px">Local</Heading>
        <Text mt="8px" color="qg.soft">Ajoute un add-on depuis ton Mac.</Text>
        <Button mt="24px" onClick={openLocal} disabled={!bridge || busy}>{busy ? 'Ouverture…' : 'Choisir un dossier'}</Button>
        {!bridge && <Text mt="12px" color="qg.faint" fontSize="12px">Disponible dans Nexus.</Text>}
      </div>
    </section>
    {error && <div className="addons-home-error"><Notice>{error}</Notice></div>}
  </div>
}
