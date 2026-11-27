import { useEffect, useRef, useState } from 'react'
import { get, post } from '@qg/http/client'
import { Box, Button, Dialog, Heading, Input, Menu, Notice, Portal, SettingsActions, SettingsButton, SettingsDialog, SettingsField, SettingsLayout, Text } from '@qg/ui/chakra'

const STORAGE_KEY = 'qg.devdash.selection.v2'
const requestedProject = new URLSearchParams(location.search).get('project')
const initialProject = requestedProject && /^[a-zA-Z0-9][\w.-]{0,127}$/.test(requestedProject) ? `project:${requestedProject}` : ''
export default function DevDashModule({ PortsView, initialPorts = false }) {
  const [showPorts, setShowPorts] = useState(initialPorts)
  const [settingsOpen, setSettingsOpen] = useState(false), [settings, setSettings] = useState(null)
  const [settingsError, setSettingsError] = useState(''), [settingsBusy, setSettingsBusy] = useState(false)
  const openSettings = async () => {
    setSettingsOpen(true); setSettingsError(''); setSettingsBusy(true)
    try { setSettings(await get('/api/devdash/settings')) } catch (error) { setSettingsError(error.message) } finally { setSettingsBusy(false) }
  }
  const saveSettings = async event => {
    event.preventDefault(); setSettingsBusy(true); setSettingsError('')
    try { await post('/api/devdash/settings', settings, 'PUT'); setSettingsOpen(false); setChoice(''); setBoundId(null); refresh.current?.() }
    catch (error) { setSettingsError(error.message) } finally { setSettingsBusy(false) }
  }
  const [instances, setInstances] = useState([])
  const [projects, setProjects] = useState([])
  const [choice, setChoice] = useState(() => {
    if (initialProject) return initialProject
    try {
      return localStorage.getItem(STORAGE_KEY) || (Number(localStorage.getItem('qg.devdash.port.v1')) ? `legacy:${localStorage.getItem('qg.devdash.port.v1')}` : '')
    } catch { return '' }
  })
  const [choiceLoaded, setChoiceLoaded] = useState(false)
  const [busy, setBusy] = useState(true)
  const [starting, setStarting] = useState(false)
  const [stopping, setStopping] = useState(false)
  const operation = useRef(false)
  const [confirmation, setConfirmation] = useState(null)
  const cancelStop = useRef(null)
  const [error, setError] = useState('')
  const [launchError, setLaunchError] = useState('')
  const [loaded, setLoaded] = useState(false)
  const [boundId, setBoundId] = useState(null)
  const refresh = useRef(null)
  useEffect(() => {
    const receive = event => {
      if (event.source !== window.parent || event.data?.channel !== 'nexus-select-devdash-project' || typeof event.data.project !== 'string' || !/^[a-zA-Z0-9][\w.-]{0,127}$/.test(event.data.project)) return
      setChoice(`project:${event.data.project}`); setBoundId(null); setLaunchError(''); setShowPorts(false)
      refresh.current?.()
    }
    window.addEventListener('message', receive)
    return () => window.removeEventListener('message', receive)
  }, [])
  useEffect(() => {
    let disposed = false, controller
    const load = async () => {
      if (controller) return
      controller = new AbortController()
      if (!disposed) setBusy(true)
      try {
        const [found, available] = await Promise.all([
          get('/api/devdash/instances', { signal: controller.signal }),
          get('/api/devdash/projects', { signal: controller.signal }),
        ])
        if (!disposed) { setInstances(found); setProjects(available); setError(''); setLoaded(true) }
      } catch (error) { if (!disposed && error.name !== 'AbortError') setError(error.message) }
      finally { controller = null; if (!disposed) setBusy(false) }
    }
    refresh.current = load
    load()
    return () => { disposed = true; controller?.abort(); refresh.current = null }
  }, [])

  const project = projects.find(project => choice === `project:${project.id}`) ?? null
  const projectInstance = project ? instances.find(instance => instance.projectId === project.id) : null
  const candidate = projectInstance ?? instances.find(instance => choice === `instance:${instance.id}`) ?? null
  const selected = candidate && (boundId === null || candidate.id === boundId) ? candidate : null
  useEffect(() => {
    let active = true
    get('/api/devdash/selection').then(data => { if (active && !initialProject && data.choice) setChoice(data.choice) }).catch(() => {}).finally(() => { if (active) setChoiceLoaded(true) })
    return () => { active = false }
  }, [])
  useEffect(() => {
    if (!choiceLoaded || !initialChoice.current) return
    try { if (choice) localStorage.setItem(STORAGE_KEY, choice); else localStorage.removeItem(STORAGE_KEY) } catch {}
    if (!choice.startsWith('legacy:')) post('/api/devdash/selection', { choice }, 'PUT').catch(() => {})
  }, [choice, choiceLoaded])
  // Keep a disappeared instance bound to its identity until an explicit selection or launch.
  useEffect(() => { if (selected && boundId === null) setBoundId(selected.id) }, [selected, boundId])
  const initialChoice = useRef(false)
  useEffect(() => {
    if (!loaded || !choiceLoaded || initialChoice.current) return
    initialChoice.current = true
    if (choice === 'project:qg') {
      setChoice(projects[0] ? `project:${projects[0].id}` : '')
      return
    }
    const legacy = choice.startsWith('legacy:')
      ? instances.find(instance => instance.port === Number(choice.slice(7))) : null
    if (legacy || !choice) {
      const initial = legacy ?? instances[0]
      setChoice(initial
        ? initial.projectId ? `project:${initial.projectId}` : `instance:${initial.id}`
        : projects[0] ? `project:${projects[0].id}` : '')
    }
  }, [loaded, choiceLoaded, instances, projects, choice])

  const start = async () => {
    if (!project || operation.current) return
    operation.current = true
    setStarting(true); setLaunchError('')
    try {
      const { instance } = await post('/api/devdash/start', { projectId: project.id })
      setInstances(current => [...current.filter(item => item.id !== instance.id && item.projectId !== project.id), instance])
      setBoundId(instance.id)
      refresh.current?.()
    } catch (error) { setLaunchError(error.message) }
    finally { operation.current = false; setStarting(false) }
  }
  const stop = async () => {
    if (!confirmation || operation.current) return
    const target = confirmation
    operation.current = true
    setStopping(true); setLaunchError('')
    try {
      await post('/api/devdash/stop', { instanceId: target.id })
      setInstances(current => current.filter(instance => instance.pid !== target.pid))
      setBoundId(null)
      setConfirmation(null)
      if (!project) setChoice('')
    } catch (error) { setLaunchError(error.message) }
    finally {
      operation.current = false
      setStopping(false)
      refresh.current?.()
    }
  }
  const otherInstances = instances.filter(instance => !projects.some(project => project.id === instance.projectId))
  const choose = (value) => { setChoice(value); setBoundId(null); setLaunchError('') }
  const options = [
    ...projects.map(project => {
      const instance = instances.find(instance => instance.projectId === project.id)
      return { value: `project:${project.id}`, label: `${project.name} · :${instance?.port ?? project.port} · ${instance ? `${instance.running}/${instance.total} actifs` : 'arrêté'}` }
    }),
    ...otherInstances.map(instance => ({ value: `instance:${instance.id}`, label: `${instance.name} · :${instance.port} · ${instance.running}/${instance.total} actifs` })),
  ]
  const choiceLabel = options.find(option => option.value === choice)?.label ?? (choice ? 'Sélection indisponible' : 'Choisir un projet…')

  if (showPorts && PortsView) return <Box h="100%" minH="0" display="flex" flexDirection="column">
    <Box as="header" className="devdash-toolbar"><Heading as="h1" fontSize="16px">DevDash</Heading><Button onClick={() => setShowPorts(false)}>Retour aux projets</Button></Box>
    <PortsView />
  </Box>
  return <Box h="100%" minH="0" display="flex" flexDirection="column">
    <Box as="header" className="devdash-toolbar">
      <Box>
        <div className="nexus-title-row"><Heading as="h1" fontSize="16px">DevDash</Heading><SettingsButton label="Réglages DevDash" onClick={openSettings} disabled={starting || stopping} /></div>
        <Text fontSize="11px" color="qg.faint">Gestionnaire de process</Text>
      </Box>
      {PortsView && <Button onClick={() => setShowPorts(true)}>Ports</Button>}
      <Box className="devdash-picker">
        <span id="devdash-project-label">Projet</span>
        <Menu.Root positioning={{ placement: 'bottom-start', flip: false, sameWidth: true }} closeOnSelect
          onSelect={({ value }) => { if (value === choice) choose(value) }}>
          <Menu.Trigger asChild>
            <Button className="devdash-select" disabled={starting || stopping || !options.length} aria-labelledby="devdash-project-label devdash-project-value">
              <span id="devdash-project-value" className="devdash-select-label">{choiceLabel}</span>
              <span aria-hidden="true">⌄</span>
            </Button>
          </Menu.Trigger>
          <Portal>
            <Menu.Positioner>
              <Menu.Content aria-label="Projets DevDash" className="devdash-project-menu" maxH="none" overflow="visible"
                minW="var(--reference-width)" maxW="calc(100vw - 32px)" bg="qg.surface" color="qg.text" borderColor="qg.line">
                <Menu.RadioItemGroup value={choice} onValueChange={({ value }) => choose(value)}>
                  {options.map(option => <Menu.RadioItem key={option.value} value={option.value} className="devdash-project-option" whiteSpace="normal">
                    <Box w="16px" flexShrink="0"><Menu.ItemIndicator>✓</Menu.ItemIndicator></Box>
                    <Menu.ItemText>{option.label}</Menu.ItemText>
                  </Menu.RadioItem>)}
                </Menu.RadioItemGroup>
              </Menu.Content>
            </Menu.Positioner>
          </Portal>
        </Menu.Root>
      </Box>
      {project && !selected && <Button className="primary" onClick={start} disabled={starting || stopping || busy}>
        {starting ? 'Démarrage…' : projectInstance ? 'Afficher DevDash' : 'Lancer DevDash'}
      </Button>}
      {selected && <Button variant="qgDanger" onClick={() => { setLaunchError(''); setConfirmation(selected) }} disabled={starting || stopping || busy}>
        {stopping ? 'Arrêt en cours…' : 'Arrêter'}
      </Button>}
      {selected && <a href={selected.url} target="_blank" rel="noreferrer">Ouvrir à part ↗</a>}
    </Box>
    <SettingsDialog open={settingsOpen} onOpenChange={setSettingsOpen} title="Réglages" busy={settingsBusy}>
        <SettingsLayout as="form" onSubmit={saveSettings}>
          <SettingsField label="Dossier des projets" htmlFor="devdash-root"><Input id="devdash-root" value={settings?.projectsRoot ?? ''} disabled={!settings || settingsBusy} onChange={event => setSettings({ ...settings, projectsRoot: event.target.value })} /></SettingsField>
          <SettingsField label="Chemin de DevDash (facultatif)" htmlFor="devdash-command"><Input id="devdash-command" placeholder="Détection automatique" value={settings?.command ?? ''} disabled={!settings || settingsBusy} onChange={event => setSettings({ ...settings, command: event.target.value })} /></SettingsField>
          {settingsError && <Notice>{settingsError}</Notice>}
          <SettingsActions><Button type="button" disabled={settingsBusy} onClick={() => setSettingsOpen(false)}>Annuler</Button><Button variant="qgPrimary" type="submit" disabled={!settings || settingsBusy}>Enregistrer</Button></SettingsActions>
        </SettingsLayout>
    </SettingsDialog>
    <Dialog.Root open={Boolean(confirmation)} placement="center" role="alertdialog"
      initialFocusEl={() => cancelStop.current} closeOnEscape={!stopping} closeOnInteractOutside={!stopping}
      onOpenChange={({ open }) => { if (!open && !stopping) setConfirmation(null) }}>
      <Portal>
        <Dialog.Backdrop />
        <Dialog.Positioner>
          <Dialog.Content bg="qg.surface" color="qg.text" border="1px solid" borderColor="qg.line" borderRadius="12px" width="min(440px, calc(100vw - 32px))" p="22px">
            <Dialog.Title fontSize="16px" mb="12px">Arrêter DevDash ?</Dialog.Title>
            <Dialog.Description mb="16px">
              Le tableau de bord « {confirmation?.name} » et les services qu’il pilote seront arrêtés.
              Les fichiers et les bases de données seront conservés.
            </Dialog.Description>
            {launchError && <Notice>{launchError}</Notice>}
            <Box display="flex" justifyContent="space-between" gap="8px" mt="16px">
              <Button ref={cancelStop} disabled={stopping} onClick={() => setConfirmation(null)}>Annuler</Button>
              <Button variant="qgDanger" color="qg.warn" borderColor="qg.warn" disabled={stopping} onClick={stop}>{stopping ? 'Arrêt en cours…' : 'Confirmer l’arrêt'}</Button>
            </Box>
          </Dialog.Content>
        </Dialog.Positioner>
      </Portal>
    </Dialog.Root>
    {error && <Box px="16px"><Notice>DevDash indisponible : {error}</Notice></Box>}
    {launchError && !confirmation && <Box px="16px"><Notice>{launchError}</Notice></Box>}
    {selected ? <iframe key={selected.id} className="devdash-frame" src={selected.url} title={`DevDash — ${selected.name}`} allow="clipboard-write" />
      : <Box p="32px">
        <Text color="qg.soft" role="status">{starting ? `Démarrage de DevDash pour ${project?.id}…`
          : busy && !loaded ? 'Recherche des projets et des DevDash ouverts…'
          : project ? projectInstance ? 'Cette instance a changé. Clique sur « Afficher DevDash » pour la reprendre.' : `DevDash est arrêté pour ${project.id}. Clique sur « Lancer DevDash » pour l’ouvrir ici.`
          : choice ? 'La sélection n’est plus disponible. Choisis un projet dans la liste.'
          : projects.length || instances.length ? 'Choisis un projet dans la liste.'
          : 'Aucun projet DevDash trouvé. Les projets configurés dans le dossier choisi apparaîtront ici.'}</Text>
        <Text mt="12px" fontSize="12px" color="qg.faint">DevDash tourne en arrière-plan et reste actif quand tu quittes QG. Le lancement du tableau de bord ne démarre pas les services du projet.</Text>
      </Box>}
  </Box>
}
