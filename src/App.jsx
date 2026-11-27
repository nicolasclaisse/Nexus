import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { Button } from '@qg/ui/chakra'
import ErrorBoundary from './ErrorBoundary.jsx'
import AppIcon from './AppIcon.jsx'
import useAppOrder from './useAppOrder.js'
import { appForModule } from '../native/electron/app-catalog.mjs'

const Settings = lazy(() => import('./Settings.jsx'))

function ServiceGate({ id, children }) {
  const [state, setState] = useState({ id: null, error: '' })
  const [attempt, retry] = useState(0)
  const activate = window.qgDesktop?.services?.activate
  const needsService = !!activate && !!appForModule(id)
  useEffect(() => {
    if (!needsService) return
    let active = true
    setState({ id: null, error: '' })
    activate(id).then(() => { if (active) setState({ id, error: '' }) }).catch(error => { if (active) setState({ id: null, error: error.message }) })
    return () => { active = false }
  }, [id, activate, needsService, attempt])
  if (!needsService || state.id === id) return children
  return <main className="main"><p className="intro" role="status">{state.error || 'Démarrage du service…'}</p>{state.error && <Button onClick={() => retry(value => value + 1)}>Réessayer</Button>}</main>
}

function AddonView({ addon, addons, active = true }) {
  const [origin, setOrigin] = useState(''), [error, setError] = useState('')
  const [project] = useState(() => {
    if (addon.id !== 'devdash') return ''
    try { const value = sessionStorage.getItem('nexus.devdash.target') || ''; sessionStorage.removeItem('nexus.devdash.target'); return /^[a-zA-Z0-9][\w.-]{0,127}$/.test(value) ? value : '' } catch { return '' }
  })
  const frame = useRef(null)
  useEffect(() => {
    if (!origin) return
    const receive = async event => {
      if (event.origin !== origin || event.source !== frame.current?.contentWindow || event.data?.channel !== 'nexus-connections' || location.hash !== `#${addon.id}`) return
      const { request, action, connectionId, url, rect } = event.data
      try {
        if (action === 'open') await window.qgDesktop.connections.open(addon.id, connectionId)
        else if (action === 'hide') await window.qgDesktop.connections.view({ action, addonId: addon.id })
        else if (action === 'show') {
          const host = frame.current.getBoundingClientRect()
          if (!rect || !['x', 'y', 'width', 'height'].every(key => Number.isFinite(rect[key])) || rect.x < 0 || rect.y < 0 || rect.width <= 0 || rect.height <= 0 || rect.x + rect.width > host.width + 1 || rect.y + rect.height > host.height + 1) throw new Error('Zone de la vue invalide.')
          await window.qgDesktop.connections.view({ action, addonId: addon.id, connectionId, url, rect: { x: host.x + rect.x, y: host.y + rect.y, width: rect.width, height: rect.height } })
        } else throw new Error('Action inconnue.')
        frame.current?.contentWindow?.postMessage({ channel: 'nexus-connections-result', request }, origin)
      } catch (error) { frame.current?.contentWindow?.postMessage({ channel: 'nexus-connections-result', request, error: error.message }, origin) }
    }
    addEventListener('message', receive)
    return () => removeEventListener('message', receive)
  }, [addon.id, origin])
  useEffect(() => {
    if (!origin) return
    frame.current?.contentWindow?.postMessage({ channel: 'nexus-visibility', active }, origin)
  }, [active, origin])
  useEffect(() => {
    let active = true
    window.qgDesktop.services.activate(addon.id).then(value => {
      if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(value)) throw new Error('Adresse de l’add-on invalide.')
      if (active) setOrigin(value)
    }).catch(error => { if (active) setError(error.message) })
    return () => { active = false }
  }, [addon.id])
  useEffect(() => {
    const services = window.qgDesktop?.services
    if (!services?.subscribe) return
    return services.subscribe(snapshot => {
      const service = snapshot?.services?.find(item => item.id === addon.id)
      if (service?.status === 'running' && Number.isInteger(service.port) && service.port > 0 && service.port <= 65535) {
        const next = `http://127.0.0.1:${service.port}`
        setOrigin(current => current === next ? current : next)
        setError('')
      }
    })
  }, [addon.id])
  useEffect(() => {
    if (addon.id !== 'markdown' || !origin || !window.qgDesktop?.addons?.chooseDirectory) return
    const receive = async event => {
      if (event.origin !== origin || event.source !== frame.current?.contentWindow || event.data?.channel !== 'nexus-directory-picker') return
      try {
        const path = await window.qgDesktop.addons.chooseDirectory()
        frame.current?.contentWindow?.postMessage({ channel:'nexus-directory-result', path }, origin)
      } catch (error) { frame.current?.contentWindow?.postMessage({ channel:'nexus-directory-result', error:error.message }, origin) }
    }
    window.addEventListener('message', receive)
    return () => window.removeEventListener('message', receive)
  }, [addon.id, origin])
  useEffect(() => {
    if (addon.id !== 'reservations' || !origin) return
    const available = addons.some(item => item.id === 'devdash' && !item.error)
    const receive = event => {
      if (event.origin !== origin || event.source !== frame.current?.contentWindow) return
      if (event.data?.channel === 'nexus-devdash-availability') {
        frame.current?.contentWindow?.postMessage({ channel:'nexus-devdash-availability-result', available }, origin)
      } else if (event.data?.channel === 'nexus-open-devdash' && available && typeof event.data.project === 'string' && /^[a-zA-Z0-9][\w.-]{0,127}$/.test(event.data.project)) {
        try { sessionStorage.setItem('nexus.devdash.target', event.data.project) } catch { return }
        window.dispatchEvent(new CustomEvent('nexus-open-devdash', { detail: event.data.project }))
        location.hash = 'devdash'
      }
    }
    window.addEventListener('message', receive)
    return () => window.removeEventListener('message', receive)
  }, [addon.id, origin, addons])
  useEffect(() => {
    if (addon.id !== 'devdash' || !origin) return
    const receive = event => {
      if (typeof event.detail !== 'string' || !/^[a-zA-Z0-9][\w.-]{0,127}$/.test(event.detail)) return
      frame.current?.contentWindow?.postMessage({ channel: 'nexus-select-devdash-project', project: event.detail }, origin)
      try { sessionStorage.removeItem('nexus.devdash.target') } catch {}
    }
    window.addEventListener('nexus-open-devdash', receive)
    return () => window.removeEventListener('nexus-open-devdash', receive)
  }, [addon.id, origin])
  if (addon.error || error) return <main className="main"><p role="alert">{addon.error || error}</p></main>
  if (!origin) return <main className="main"><p role="status">Démarrage de {addon.name}…</p></main>
  return <iframe ref={frame} className="addon-frame" title={addon.name} sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-downloads allow-modals" allow="clipboard-write" src={origin + '/' + (project ? `?project=${encodeURIComponent(project)}` : '')} onLoad={() => frame.current?.contentWindow?.postMessage({ channel: 'nexus-visibility', active }, origin)} />
}

function MusicView() {
  const host = useRef(null), [state, setState] = useState({}), [enabled, setEnabled] = useState(true)
  const hasOpened = useRef(false)
  useEffect(() => { window.qgDesktop?.services.activate('youtube-music').catch(error => setState({ error:error.message })) }, [])
  useEffect(() => {
    const music = window.qgDesktop?.music
    if (!music) return
    let active = true
    const update = value => {
      if (!active) return
      if (value.opened) hasOpened.current = true
      else if (hasOpened.current) setEnabled(false)
      setState(value)
    }
    const unsubscribe = music.subscribe(update)
    music.getState().then(update).catch(error => { if (active) setState({ error:error.message }) })
    return () => { active = false; unsubscribe() }
  }, [])
  useEffect(() => {
    const music = window.qgDesktop?.music
    if (!music || !enabled || !host.current) return
    const layout = () => { const { x,y,width,height } = host.current.getBoundingClientRect(); music.show({ x,y,width,height }).catch(error => setState({ error:error.message })) }
    const observer = new ResizeObserver(layout); observer.observe(host.current); layout()
    return () => { observer.disconnect(); music.hide().catch(() => {}) }
  }, [enabled])
  return <main ref={host} className="music-host">
    {state.error ? <p role="alert">{state.error} <Button onClick={() => window.qgDesktop.music.command('reload')}>Réessayer</Button></p>
      : !enabled ? <Button onClick={() => setEnabled(true)}>Ouvrir YouTube Music</Button> : <p>Ouverture de YouTube Music…</p>}
  </main>
}

export default function App() {
  const [addons, setAddons] = useState([])
  const [addonsLoaded, setAddonsLoaded] = useState(false)
  const [addonsError, setAddonsError] = useState('')
  useEffect(() => {
    const bridge = window.qgDesktop?.addons
    if (!bridge) { setAddonsLoaded(true); return }
    let active = true
    const refresh = () => bridge.list().then(value => { if (active) { setAddons(previous => JSON.stringify(previous) === JSON.stringify(value) ? previous : value); setAddonsError(''); setAddonsLoaded(true) } }).catch(error => { if (active) { setAddonsError(error.message); setAddonsLoaded(true) } })
    const unsubscribe = bridge.subscribe(refresh); refresh()
    return () => { active = false; unsubscribe() }
  }, [])
  const MODULES = useMemo(() => [...addons.map(addon => ({ id: addon.id, label: addon.name, hoverPanel: !addon.error && addon.hoverPanel, hint: 'Add-on local', Component: () => addon.id === 'youtube-music' ? (addon.error ? <main className="main"><p role="alert">{addon.error}</p></main> : <MusicView />) : <AddonView addon={addon} addons={addons} /> }))], [addons])
  const MODULE_IDS = useMemo(() => MODULES.map(module => module.id), [MODULES])
  const [active, setActive] = useState(() => location.hash.slice(1) || 'settings')
  const [visited, setVisited] = useState(() => new Set())
  const [order, reorderApps] = useAppOrder(MODULE_IDS)
  const [dragging, setDragging] = useState(null)
  const [drop, setDrop] = useState(null)
  const [announcement, setAnnouncement] = useState('')
  const dragSource = useRef(null)
  const suppressClick = useRef(false)

  const reorder = (source, target, after) => {
    reorderApps(source, target, after)
    const label = MODULES.find(module => module.id === source)?.label
    setAnnouncement(`${label} déplacé ${after ? 'après' : 'avant'} ${MODULES.find(module => module.id === target)?.label}.`)
  }

  const endDrag = () => {
    dragSource.current = null
    setDragging(null); setDrop(null)
    // Do not open the dragged app on pointer release.
    setTimeout(() => { suppressClick.current = false }, 0)
  }

  // Le module courant vit dans l'URL : un rechargement, un favori ou un lien y reviennent.
  useEffect(() => {
    const onHash = () => setActive(location.hash.slice(1) || 'settings')
    addEventListener('hashchange', onHash)
    return () => removeEventListener('hashchange', onHash)
  }, [])

  const choose = (id) => {
    location.hash = id
    setActive(id)
  }

  const settings = { id: 'settings', label: 'Réglages', Component: Settings }
  const current = active === 'settings' || active === 'home' ? settings
    : MODULES.find(module => module.id === active) ?? (addonsLoaded && !addonsError ? MODULES[0] ?? settings : null)
  useEffect(() => {
    if (!current || current.id === 'settings' || current.id === 'youtube-music') return
    setVisited(previous => previous.has(current.id) ? previous : new Set([...previous, current.id]))
  }, [current?.id])
  useEffect(() => {
    document.title = current?.label ?? 'QG'
  }, [current?.label])

  return (
    <div className="hub">
      <nav className="rail" aria-label="Modules">
        <span id="rail-help" className="sr-only">Glisser une app pour la déplacer. Au clavier : Alt + flèche haut ou bas.</span>
        {order.map(id => MODULES.find(module => module.id === id)).filter(Boolean).map((module) => (
          <Button unstyled
            key={module.id}
            className={`rail-item${dragging === module.id ? ' is-dragging' : ''}${drop?.id === module.id ? ` drop-${drop.after ? 'after' : 'before'}` : ''}`}
            draggable
            aria-current={module.id === current?.id}
            disabled={!module.Component}
            title={module.hoverPanel ? undefined : `${module.label} — ${module.hint}\nGlisser pour réorganiser`}
            aria-label={module.label}
            aria-describedby="rail-help"
            onClick={() => { if (!suppressClick.current) choose(module.id) }}
            onMouseEnter={event => {
              if (module.hoverPanel && !dragSource.current) {
                const { x, y, width, height } = event.currentTarget.getBoundingClientRect()
                window.qgDesktop?.hoverPanel.action('show', { id: module.id, anchor: { x, y, width, height } }).catch(() => {})
              }
            }}
            onMouseLeave={() => { if (module.hoverPanel) window.qgDesktop?.hoverPanel.action('hide').catch(() => {}) }}
            onFocus={event => {
              if (module.hoverPanel) {
                const { x, y, width, height } = event.currentTarget.getBoundingClientRect()
                window.qgDesktop?.hoverPanel.action('show', { id: module.id, anchor: { x, y, width, height } }).catch(() => {})
              }
            }}
            onBlur={() => { if (module.hoverPanel) window.qgDesktop?.hoverPanel.action('hide').catch(() => {}) }}
            onDragStart={event => {
              window.qgDesktop?.hoverPanel.action('dismiss').catch(() => {})
              dragSource.current = module.id; suppressClick.current = true
              setDragging(module.id)
              event.dataTransfer.effectAllowed = 'move'
              event.dataTransfer.setData('text/plain', module.id)
            }}
            onDragOver={event => {
              if (!dragSource.current || dragSource.current === module.id) return
              event.preventDefault(); event.dataTransfer.dropEffect = 'move'
              const rect = event.currentTarget.getBoundingClientRect()
              setDrop({ id: module.id, after: event.clientY > rect.top + rect.height / 2 })
            }}
            onDrop={event => {
              if (!dragSource.current) return
              event.preventDefault()
              const rect = event.currentTarget.getBoundingClientRect()
              reorder(dragSource.current, module.id, event.clientY > rect.top + rect.height / 2)
              endDrag()
            }}
            onDragEnd={endDrag}
            onKeyDown={event => {
              if (!event.altKey || !['ArrowUp', 'ArrowDown'].includes(event.key)) return
              event.preventDefault()
              const direction = event.key === 'ArrowDown' ? 1 : -1
              const target = order[order.indexOf(module.id) + direction]
              if (target) reorder(module.id, target, direction > 0)
            }}
          >
            <span className="rail-icon"><AppIcon id={module.id} /></span>
          </Button>
        ))}
        <Button unstyled className="rail-item rail-settings" aria-label="Réglages" title="Réglages"
          aria-current={current?.id === 'settings'} onClick={() => choose('settings')}>
          <span className="rail-icon"><AppIcon id="settings" /></span>
        </Button>
      </nav>
      <span className="sr-only" role="status" aria-live="polite">{announcement}</span>

      {addons.filter(addon => addon.id !== 'youtube-music' && (visited.has(addon.id) || current?.id === addon.id)).map(addon => (
        <div key={addon.id} className={`module ${addon.id}-root`} hidden={current?.id !== addon.id}>
          <ErrorBoundary module={addon.name}><AddonView addon={addon} addons={addons} active={current?.id === addon.id} /></ErrorBoundary>
        </div>
      ))}
      {(!current || current.id === 'settings' || current.id === 'youtube-music') && <div className={`module ${current?.id || 'loading'}-root`}>
        {!current ? <main className="main"><p role="status">{addonsError || 'Chargement des add-ons…'}</p></main> : current.Component ? (
          <ErrorBoundary module={current.label} key={current?.id}>
            <Suspense fallback={<main className="main"><p className="intro" role="status">Chargement de {current.label}…</p></main>}>
              <ServiceGate id={current?.id}><current.Component /></ServiceGate>
            </Suspense>
          </ErrorBoundary>
        ) : (
          <main className="main module-crash-panel">
            <p className="intro">Module « {current.label} » à venir.</p>
          </main>
        )}
      </div>}
    </div>
  )
}
