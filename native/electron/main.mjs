import { createRequire } from 'node:module'
const { app, BrowserWindow, WebContentsView, ipcMain, Menu, session, shell, dialog, screen } = createRequire(import.meta.url)('electron')
import { fork, execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { readFileSync, mkdirSync, openSync, closeSync, rmSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { boundedRect, miniBounds, normalizeMiniLayout, playbackSnapshot, isExternalUrl, isMusicNavigation, isConnectionNavigation, hasGoogleSessionCookie } from './policy.mjs'
import { createServerSupervisor } from './service-supervisor.mjs'
import { APPS, appForModule } from './app-catalog.mjs'
import { initialAddonDirectory, rememberAddonDirectory } from './local-addon-directory.mjs'
import { installOfficialAddon, installPreviewAddon } from './official-addons.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const execute = promisify(execFile)
let runtime
try { runtime = JSON.parse(readFileSync(join(app.getAppPath(), 'runtime.json'), 'utf8')) }
catch { runtime = { project: resolve(here, '../..'), node: process.env.QG_NODE_EXECUTABLE } }
const releaseVariant = runtime.variant === 'release'
if (releaseVariant && runtime.bundleProject) { runtime.project = join(app.getAppPath(), 'project'); runtime.node = process.execPath }
const addonVariant = runtime.variant === 'addon' || releaseVariant
const appName = releaseVariant ? 'Nexus' : addonVariant ? 'QG - AddOn' : 'QG Electron'
app.setName(appName)
app.setPath('userData', join(app.getPath('appData'), releaseVariant ? 'Nexus Release Preview' : addonVariant ? 'QG AddOn' : 'QG Electron Test'))
if (!app.requestSingleInstanceLock()) app.quit()
else {
  let win, server, origin, music, musicSession, rect, attached = false
  let mini, miniReady, miniTimer, miniPointerTimer, miniDispose, miniShowTimer, miniWanted = false
  let miniOrigin, miniAnchor, miniLayout = normalizeMiniLayout(), devRequest = 0, devSwitch = false
  let panelId = null, panelContent = null, panelRequest = 0
  let serviceBusy = null
  const serviceHealth = new Map(), memoryHistory = new Map()
  let appServices = Object.entries(APPS).map(([id, app]) => ({ id, name: app.name, description: 'Service de l’app', kind: 'app', status: 'stopped', pid: null }))
  let appRequest = 0
  const mergeAppServices = items => {
    appServices = items.map(item => {
      const prior = appServices.find(previous => previous.id === item.id)
      const history = memoryHistory.get(item.id)
      return { ...item, rssKiB: item.rssKiB ?? (prior?.pid === item.pid ? prior.rssKiB : null), memoryDeltaKiB: history?.pid === item.pid && history.samples.length > 1 ? history.samples.at(-1) - history.samples[0] : null }
    })
  }
  const requestAppService = (action, service) => new Promise((resolve, reject) => {
    const target = server
    if (!target?.connected) { reject(new Error('Le serveur du QG est indisponible.')); return }
    const id = ++appRequest
    const cleanup = () => { clearTimeout(timeout); target.removeListener('message', receive); target.removeListener('exit', exited) }
    const exited = () => { cleanup(); reject(new Error('Le serveur du QG s’est arrêté.')) }
    const receive = message => { if (message?.type !== 'app-services-result' || message.id !== id) return; cleanup(); message.error ? reject(new Error(message.error)) : resolve(message.value) }
    const timeout = setTimeout(() => { cleanup(); reject(new Error('Le service ne répond pas.')) }, 25000)
    target.on('message', receive); target.once('exit', exited)
    target.send({ type: 'app-services', id, action, service }, error => { if (error) { cleanup(); reject(error) } })
  })
  const miniUrl = () => `${origin}/hover-panel`
  const positionMini = () => {
    if (!mini || mini.isDestroyed() || !miniAnchor || !win || win.isDestroyed()) return
    const content = win.getContentBounds()
    const bounds = miniBounds(miniAnchor, content, win.webContents.getZoomFactor(), miniLayout)
    if (bounds) mini.setBounds({ ...bounds, x: content.x + bounds.x, y: content.y + bounds.y })
  }
  const requestMiniDev = enabled => new Promise((resolve, reject) => {
    const target = server
    if (!target?.connected) { reject(new Error('Le serveur du QG est arrêté. Relance-le depuis Services.')); return }
    const id = ++devRequest
    const cleanup = () => { clearTimeout(timeout); target.removeListener('message', receive); target.removeListener('exit', exited) }
    const exited = () => { cleanup(); reject(new Error('Le serveur du QG s’est arrêté.')) }
    const receive = message => {
      if (message?.type !== 'mini-dev' || message.id !== id) return
      cleanup()
      if (message.error) reject(new Error(message.error))
      else if (message.origin && !/^http:\/\/127\.0\.0\.1:\d+$/.test(message.origin)) reject(new Error('Adresse de développement invalide.'))
      else resolve(message.origin)
    }
    const timeout = setTimeout(() => { cleanup(); reject(new Error('Le serveur de développement ne répond pas.')) }, 20_000)
    target.on('message', receive)
    target.once('exit', exited)
    target.send({ type: 'mini-dev', id, enabled }, error => { if (error) { cleanup(); reject(error) } })
  })
  const settingsState = () => ({ miniDev: Boolean(miniOrigin), busy: devSwitch || Boolean(serviceBusy) })
  const sendSettings = () => {
    const item = Menu.getApplicationMenu()?.getMenuItemById('mini-dev')
    if (item) { item.checked = Boolean(miniOrigin); item.enabled = !devSwitch && !serviceBusy }
    if (win && !win.isDestroyed()) win.webContents.send('qg:settings:state', settingsState())
    notifyServices()
  }
  const setMiniDev = async enabled => {
    if (typeof enabled !== 'boolean') throw new Error('Réglage invalide.')
    if (devSwitch) throw new Error('Un changement est déjà en cours.')
    devSwitch = true
    sendSettings()
    try {
      if (enabled) miniOrigin = await requestMiniDev(true)
      else miniOrigin = null
      if (mini && !mini.isDestroyed()) {
        miniReady = mini.loadURL(miniUrl())
        await miniReady
      }
      if (!enabled) await requestMiniDev(false)
    } catch (error) {
      miniOrigin = null
      if (mini && !mini.isDestroyed()) miniReady = mini.loadURL(miniUrl()).catch(() => {})
      await requestMiniDev(false).catch(() => {})
      throw error
    } finally { devSwitch = false; sendSettings() }
  }
  const popups = new Set()
  const connectionWindows = new Map()
  const connectionChildren = new Map()
  let addonWebView = null, addonWebOwner = null, addonWebAttached = false
  let state = { opened: false, loading: false, canGoBack: false, title: 'YouTube Music', error: '' }
  const activeMusic = () => win && !win.isDestroyed() && new URL(win.webContents.getURL() || origin).hash === '#youtube-music'
  const sendState = patch => {
    state = { ...state, ...patch }
    if (win && !win.isDestroyed()) win.webContents.send('qg:music:state', state)
    if (mini && !mini.isDestroyed()) mini.webContents.send('qg:music:state', state)
    if (['opened', 'loading', 'error'].some(key => key in patch)) notifyServices()
  }
  const hideMini = () => {
    panelRequest++
    miniWanted = false
    clearTimeout(miniTimer); clearTimeout(miniPointerTimer); clearTimeout(miniShowTimer)
    mini?.hide()
    if (music && !music.webContents.isDestroyed()) music.webContents.send('qg:music:watch', false)
    clearTimeout(miniDispose)
    // Release the small controls renderer when it is no longer being used.
    miniDispose = setTimeout(() => { mini?.destroy(); mini = null; miniReady = null }, 30_000)
  }
  const pointerInside = (point, bounds) => bounds && point.x >= bounds.x && point.x < bounds.x + bounds.width && point.y >= bounds.y && point.y < bounds.y + bounds.height
  const pointerInMini = () => mini && !mini.isDestroyed() && mini.isVisible() && pointerInside(screen.getCursorScreenPoint(), mini.getBounds())
  const holdMini = () => {
    miniWanted = true; clearTimeout(miniTimer); clearTimeout(miniDispose); clearTimeout(miniPointerTimer)
    // A pointer leaving a nested iframe can miss the outer window's leave event.
    // Check only while the pointer is actually over the visible panel.
    if (pointerInMini()) miniPointerTimer = setTimeout(() => {
      if (pointerInMini()) holdMini()
      else deferHideMini()
    }, 200)
  }
  const deferHideMini = () => {
    miniWanted = false
    clearTimeout(miniShowTimer); clearTimeout(miniTimer)
    miniTimer = setTimeout(() => {
      // Mouse-leave and focus messages come from two renderer processes and
      // can arrive out of order. Check the actual pointer before hiding.
      if (mini && !mini.isDestroyed() && mini.isVisible()) {
        const pointer = screen.getCursorScreenPoint(), bounds = mini.getBounds()
        if (pointerInside(pointer, bounds)) {
          holdMini()
          return
        }
      }
      if (win && !win.isDestroyed() && miniAnchor) {
        const content = win.getContentBounds(), anchor = boundedRect(miniAnchor, content, win.webContents.getZoomFactor())
        if (anchor && pointerInside(screen.getCursorScreenPoint(), { ...anchor, x: anchor.x + content.x, y: anchor.y + content.y })) { holdMini(); return }
      }
      hideMini()
    }, 260)
  }
  const showMini = async (id, anchor, request) => {
    const addon = (await requestAppService('listAddons')).find(item => item.id === id && item.hoverPanel && !item.error)
    if (!addon || request !== panelRequest) return
    const addonOrigin = await requestAppService('start', id)
    if (request !== panelRequest || !miniWanted || !/^http:\/\/127\.0\.0\.1:\d+$/.test(addonOrigin)) return
    miniLayout = normalizeMiniLayout({ ...addon.hoverPanel, gap: 18, margin: 8 })
    const bounds = miniBounds(anchor, win.getContentBounds(), win.webContents.getZoomFactor(), miniLayout)
    if (!bounds) return
    miniAnchor = anchor
    if (!mini) {
      mini = new BrowserWindow({ parent: win, width: bounds.width, height: bounds.height, frame: false,
        show: false, resizable: false, movable: false, minimizable: false, maximizable: false, fullscreenable: false,
        skipTaskbar: true, transparent: true, backgroundColor: '#00000000', webPreferences: { preload: join(here, 'preload.cjs'),
          sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true, webviewTag: false } })
      mini.webContents.on('will-navigate', event => event.preventDefault())
      mini.webContents.on('will-redirect', event => event.preventDefault())
      mini.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
      mini.on('blur', deferHideMini)
      miniReady = mini.loadURL(miniUrl()).catch(() => { hideMini() })
    }
    const popup = mini
    await miniReady
    if (mini !== popup || request !== panelRequest || !miniWanted || win.isDestroyed() || !win.isVisible() || win.isMinimized()) return
    panelId = id
    panelContent = { id, origin: addonOrigin, entry: addon.hoverPanel.entry }
    popup.webContents.send('qg:hover-panel:content', panelContent)
    positionMini()
    popup.showInactive()
    if (music && !music.webContents.isDestroyed()) music.webContents.send('qg:music:watch', id === 'youtube-music')
  }
  const detach = () => {
    if (music && attached && win && !win.isDestroyed()) win.contentView.removeChildView(music)
    attached = false
  }
  const layout = () => {
    if (!music || !rect || !activeMusic() || state.error) { detach(); return }
    const bounds = boundedRect(rect, win.getContentBounds(), win.webContents.getZoomFactor())
    if (!bounds) { detach(); return }
    if (!attached) { win.contentView.addChildView(music); attached = true }
    music.setBounds(bounds)
  }
  const closeMusic = () => {
    detach()
    for (const popup of popups) { if (!popup.isDestroyed()) popup.destroy() }
    popups.clear()
    if (music && !music.webContents.isDestroyed()) music.webContents.close()
    music = null
    sendState({ opened: false, loading: false, canGoBack: false, title: 'YouTube Music', error: '', playback: null })
  }
  const openExternal = url => { if (isExternalUrl(url)) shell.openExternal(url).catch(() => {}) }
  const connectionPartition = id => id === 'google' ? 'persist:qg-youtube-music' : `persist:nexus-connection-${id}`
  const connectionSession = id => {
    const value = session.fromPartition(connectionPartition(id))
    if (id !== 'google') {
      value.setPermissionRequestHandler((_contents, _permission, callback) => callback(false))
      value.setPermissionCheckHandler(() => false)
    }
    return value
  }
  const declaredConnection = async (addonId, connectionId) => {
    const addon = (await requestAppService('listAddons')).find(item => item.id === addonId && !item.error)
    const connection = addon?.connections?.find(item => item.id === connectionId)
    if (!connection) throw new Error('Connexion non déclarée par cet add-on.')
    return connection
  }
  const connectionStatus = async (addonId, connectionId) => {
    await declaredConnection(addonId, connectionId)
    if (connectionId !== 'google') return { state: 'unknown' }
    const cookies = await connectionSession(connectionId).cookies.get({ domain: 'google.com' })
    const present = hasGoogleSessionCookie(cookies)
    return { state: present ? 'likely-connected' : 'signed-out' }
  }
  const connectionPreferences = id => ({ session: connectionSession(id), sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true, webviewTag: false })
  const protectConnectionContents = (contents, connection) => {
    const navigate = event => { if (!isConnectionNavigation(connection, event.url)) event.preventDefault() }
    contents.on('will-navigate', navigate); contents.on('will-redirect', navigate)
    contents.on('will-attach-webview', event => event.preventDefault())
    contents.setWindowOpenHandler(({ url }) => isConnectionNavigation(connection, url) ? { action: 'allow', overrideBrowserWindowOptions: { parent: win, width: 900, height: 740, webPreferences: connectionPreferences(connection.id) } } : { action: 'deny' })
    contents.on('did-create-window', child => {
      const children = connectionChildren.get(connection.id) || new Set()
      children.add(child); connectionChildren.set(connection.id, children)
      child.once('closed', () => { children.delete(child); if (!children.size) connectionChildren.delete(connection.id) })
      protectConnectionContents(child.webContents, connection)
    })
  }
  const detachAddonWebView = () => {
    if (addonWebAttached && win && !win.isDestroyed() && addonWebView) win.contentView.removeChildView(addonWebView)
    addonWebAttached = false
  }
  const closeAddonWebView = () => {
    detachAddonWebView()
    if (addonWebView && !addonWebView.webContents.isDestroyed()) addonWebView.webContents.close()
    addonWebView = null; addonWebOwner = null
  }
  const showAddonWebView = async value => {
    const { addonId, connectionId, url, rect: bounds } = value || {}
    const connection = await declaredConnection(addonId, connectionId)
    if (!win || win.isDestroyed() || new URL(win.webContents.getURL()).hash !== `#${addonId}` || !isConnectionNavigation(connection, url)) throw new Error('Vue web non autorisée.')
    const box = boundedRect(bounds, win.getContentBounds(), win.webContents.getZoomFactor())
    if (!box) throw new Error('Zone de la vue invalide.')
    const key = `${addonId}:${connectionId}:${url}`
    if (addonWebOwner !== key || !addonWebView || addonWebView.webContents.isDestroyed()) {
      closeAddonWebView()
      addonWebView = new WebContentsView({ webPreferences: connectionPreferences(connectionId) })
      addonWebOwner = key
      protectConnectionContents(addonWebView.webContents, connection)
      addonWebView.webContents.loadURL(url).catch(() => {})
    }
    if (!addonWebAttached) { win.contentView.addChildView(addonWebView); addonWebAttached = true }
    addonWebView.setBounds(box)
  }
  const openConnection = async (addonId, connectionId) => {
    const connection = await declaredConnection(addonId, connectionId)
    const current = connectionWindows.get(connectionId)
    if (current && !current.isDestroyed()) { current.focus(); return }
    const popup = new BrowserWindow({ parent: win, width: 900, height: 740, title: `Connexion ${connection.name}`, autoHideMenuBar: true, webPreferences: connectionPreferences(connectionId) })
    connectionWindows.set(connectionId, popup)
    popup.once('closed', () => { if (connectionWindows.get(connectionId) === popup) connectionWindows.delete(connectionId) })
    protectConnectionContents(popup.webContents, connection)
    await popup.loadURL(connection.loginUrl)
  }
  const clearConnection = async (addonId, connectionId) => {
    await declaredConnection(addonId, connectionId)
    connectionWindows.get(connectionId)?.close()
    for (const child of connectionChildren.get(connectionId) || []) if (!child.isDestroyed()) child.destroy()
    if (connectionId === 'google') closeMusic()
    if (addonWebOwner?.split(':')[1] === connectionId) closeAddonWebView()
    await connectionSession(connectionId).clearStorageData()
  }
  const preferences = () => ({ session: musicSession, sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true, webviewTag: false })
  const protectMusic = contents => {
    const navigation = details => {
      if (!isMusicNavigation(details.url)) { details.preventDefault(); if (details.isMainFrame !== false) openExternal(details.url) }
    }
    contents.on('will-navigate', navigation)
    contents.on('will-redirect', navigation)
    contents.on('will-attach-webview', event => event.preventDefault())
    contents.setWindowOpenHandler(({ url }) => {
      if (!isMusicNavigation(url)) { openExternal(url); return { action: 'deny' } }
      return { action: 'allow', overrideBrowserWindowOptions: { parent: win, width: 1000, height: 800, autoHideMenuBar: true, webPreferences: preferences() } }
    })
    contents.on('did-create-window', popup => {
      popups.add(popup)
      protectMusic(popup.webContents)
      popup.once('closed', () => popups.delete(popup))
    })
  }
  const ensureMusic = () => {
    if (music) return
    music = new WebContentsView({ webPreferences: { ...preferences(), preload: join(here, 'music-preload.cjs') } })
    const view = music, contents = view.webContents
    protectMusic(contents)
    sendState({ opened: true, loading: true, error: '' })
    const update = () => {
      if (music !== view) return
      sendState({ loading: contents.isLoading(), canGoBack: contents.navigationHistory.canGoBack(), title: contents.getTitle().slice(0, 180) || 'YouTube Music' })
    }
    contents.on('did-start-loading', update)
    contents.on('did-navigate', () => { if (music === view) sendState({ playback: null }) })
    contents.on('did-stop-loading', update)
    contents.on('did-stop-loading', () => { if (music === view) contents.send('qg:music:watch', Boolean(mini?.isVisible())) })
    contents.on('did-navigate-in-page', update)
    contents.on('page-title-updated', update)
    contents.on('did-fail-load', (_event, code, _description, _url, mainFrame) => {
      if (music === view && mainFrame && code !== -3) { sendState({ loading: false, error: 'YouTube Music n’a pas pu charger. Vérifie ta connexion puis réessaie.' }); detach() }
    })
    contents.on('render-process-gone', () => {
      if (music === view) { sendState({ loading: false, error: 'Le lecteur s’est arrêté. Tu peux le recharger.' }); detach() }
    })
    contents.loadURL('https://music.youtube.com/').catch(() => {})
  }
  const allowedSender = event => Boolean(win && !win.isDestroyed() && event.sender === win.webContents
    && event.senderFrame === win.webContents.mainFrame && new URL(event.senderFrame.url).origin === origin)
  const miniSender = event => Boolean(mini && !mini.isDestroyed() && event.sender === mini.webContents
    && event.senderFrame === mini.webContents.mainFrame && event.senderFrame.url === miniUrl())
  const handle = (name, callback) => ipcMain.handle(name, (event, value) => {
    if (!allowedSender(event) && !(miniSender(event) && (name === 'qg:hover-panel' || (panelId === 'youtube-music' && ['qg:music:state', 'qg:music:command'].includes(name))))) throw new Error('Appel réservé au QG local.')
    return callback(value, event)
  })
  ipcMain.on('qg:music:playback', (event, value) => {
    if (!music || event.sender !== music.webContents || event.senderFrame !== music.webContents.mainFrame
      || new URL(event.senderFrame.url).origin !== 'https://music.youtube.com') return
    sendState({ playback: playbackSnapshot(value) })
  })
  const spawnServer = port => {
    if (!runtime.node) throw new Error('Chemin Node manquant. Relance le script d’installation Electron.')
    const logDir = join(app.getPath('home'), 'Library/Logs/QG')
    mkdirSync(logDir, { recursive: true })
    const log = openSync(join(logDir, addonVariant ? 'electron-addon.log' : 'electron-test.log'), 'a', 0o600)
    try {
      server = fork(join(here, 'server.mjs'), [], { execPath: runtime.node, cwd: runtime.project,
        env: { ...process.env, QG_PROJECT_ROOT: runtime.project, QG_SETTINGS_ROOT: join(app.getPath('userData'), 'settings'), QG_SERVER_PORT: String(port), ...(addonVariant ? { QG_WORKSPACE_ROOT: runtime.workspaceRoot || join(app.getPath('home'), '.qg-workspace'), QG_ADDON_VARIANT: '1', QG_STATE_ROOT: app.getPath('userData'), ...(releaseVariant ? { ELECTRON_RUN_AS_NODE: '1' } : {}) } : {}) }, stdio: ['ignore', log, log, 'ipc'], execArgv: [] })
    } finally { closeSync(log) }
    const target = server
    target.on('message', message => {
      if (message?.type === 'app-services-changed') { mergeAppServices(message.services); notifyServices() }
      if (message?.type === 'http-service-restart') {
        const reply = value => { if (target.connected) target.send({ type: 'http-service-restart-result', id: message.id, ...value }, () => {}) }
        if (!appServices.some(item => item.id === message.service && item.addon)) { reply({ status: 404, error: 'Service inconnu.' }); return }
        if (serviceBusy || devSwitch) { reply({ status: 409, error: 'Une opération sur les services est déjà en cours.' }); return }
        restartService(message.service).then(result => {
          const service = result.services.find(item => item.id === message.service)
          reply({ value: { id: message.service, status: service?.status || 'running' } })
        }).catch(error => reply({ status: 502, error: error.message }))
      }
    })
    return server
  }
  const apiSupervisor = createServerSupervisor({ spawn: spawnServer, onChange: value => {
    if (value.status === 'stopped' || value.status === 'error') { miniOrigin = null; sendSettings() }
    notifyServices()
  } })
  const startServer = () => apiSupervisor.start()
  const serviceSnapshot = (includeHealth = true) => ({ at: new Date().toISOString(), busy: serviceBusy || (devSwitch ? 'mini-dev' : null), services: [
    ...appServices,
    { id: 'api', name: 'API du QG', description: 'Serveur commun à toutes les apps du QG.', ...apiSupervisor.state(), canRestart: false, protectedReason: 'Le QG reste protégé.' },
    { id: 'music', name: 'YouTube Music', description: 'Lecteur intégré et commandes musicales.', status: state.error ? 'error' : !state.opened ? 'stopped' : state.loading ? 'starting' : 'running',
      pid: music && !music.webContents.isDestroyed() ? music.webContents.getOSProcessId() || null : null, error: state.error },
    { id: 'mini-dev', name: 'Développement du mini lecteur', description: 'Rechargement à chaud du contenu, du style et de la position.', status: devSwitch ? 'starting' : miniOrigin ? 'running' : 'stopped',
      pid: miniOrigin ? server?.pid : null, port: miniOrigin ? Number(new URL(miniOrigin).port) : null, error: '' },
  ].map(item => {
    const health = includeHealth && serviceHealth.get(item.id)
    return item.status === 'running' && health && health.pid === item.pid && health.port === item.port ? {...item, status: health.status, error: health.error} : item
  }) })
  const notifyServices = () => { if (win && !win.isDestroyed()) win.webContents.send('qg:services:state', serviceSnapshot()) }
  const getServices = async () => {
    const items = await requestAppService('snapshot')
    const musicAddon = items.find(item => item.id === 'youtube-music')
    const musicPid = music && !music.webContents.isDestroyed() ? music.webContents.getOSProcessId() : 0
    if (musicAddon && musicPid) {
      try {
        const { stdout } = await execute('ps', ['-p', String(musicPid), '-o', 'rss='], { timeout:5000 })
        const rss = Number(stdout.trim())
        if (Number.isFinite(rss) && rss > 0) musicAddon.rssKiB = (musicAddon.rssKiB ?? 0) + rss
      } catch {}
    }
    for (const item of items) {
      if (!item.pid || item.rssKiB == null) { if (!item.pid) memoryHistory.delete(item.id); continue }
      let history = memoryHistory.get(item.id)
      if (!history || history.pid !== item.pid) { history = { pid: item.pid, samples: [] }; memoryHistory.set(item.id, history) }
      history.samples.push(item.rssKiB); if (history.samples.length > 24) history.samples.shift()
    }
    mergeAppServices(items)
    const result = serviceSnapshot(false)
    await Promise.all(result.services.map(async item => {
      if (item.status !== 'running' || !['api', 'mini-dev'].includes(item.id)) return
      try {
        const response = await fetch(item.id === 'api' ? `${origin}/health` : `${miniOrigin}/@vite/client`, { signal: AbortSignal.timeout(1500), redirect: 'error', cache: 'no-store' })
        if (item.id === 'api') {
          const data = await response.json()
          if (!response.ok || data.service !== 'qg-electron-api' || data.pid !== item.pid) throw new Error('Service inattendu')
        } else { await response.body?.cancel(); if (!response.ok) throw new Error('Service indisponible') }
      } catch { item.status = 'unresponsive'; item.error = 'Aucune réponse au contrôle manuel.' }
      serviceHealth.set(item.id, { pid: item.pid, port: item.port, status: item.status, error: item.error })
    }))
    return result
  }
  const restartService = async id => {
    if (!['music', 'mini-dev'].includes(id) && !appServices.some(item => item.id === id)) throw new Error('Ce service ne peut pas être relancé depuis le QG.')
    if (serviceBusy || devSwitch) throw new Error('Une opération sur les services est déjà en cours.')
    serviceBusy = id; serviceHealth.delete(id); sendSettings()
    try {
      if (appServices.some(item => item.id === id)) { if (id === 'youtube-music') closeMusic(); await requestAppService('restart', id) }
      else if (id === 'mini-dev') {
        if (miniOrigin) await setMiniDev(false)
        await setMiniDev(true)
      } else {
        ensureMusic(); sendState({error:'',loading:true}); music.webContents.reload(); layout()
      }
    } finally { serviceBusy = null; sendSettings() }
    return getServices()
  }
  const stopService = async id => {
    if (!appServices.some(item => item.id === id)) throw new Error('Ce service ne peut pas être arrêté depuis le QG.')
    if (serviceBusy || devSwitch) throw new Error('Une opération sur les services est déjà en cours.')
    serviceBusy = id; notifyServices()
    try { if (id === 'youtube-music') closeMusic(); await requestAppService('stop', id) } finally { serviceBusy = null; notifyServices() }
    return getServices()
  }
  const activateService = async module => {
    const id = appForModule(module) || (await requestAppService('listAddons')).find(item => item.id === module)?.id
    if (id) return requestAppService('start', id)
  }
  app.on('second-instance' , () => { if (win) { if (win.isMinimized()) win.restore(); win.show(); win.focus() } })
  app.on('before-quit', () => {
    clearTimeout(miniTimer); clearTimeout(miniPointerTimer); clearTimeout(miniDispose); clearTimeout(miniShowTimer)
    mini?.destroy(); mini = null
    closeAddonWebView()
    for (const popup of connectionWindows.values()) if (!popup.isDestroyed()) popup.destroy()
    for (const children of connectionChildren.values()) for (const child of children) if (!child.isDestroyed()) child.destroy()
    closeMusic(); server?.kill('SIGTERM')
  })
  app.on('window-all-closed', () => app.quit())
  app.whenReady().then(async () => {
    origin = await startServer()
    musicSession = session.fromPartition('persist:qg-youtube-music')
    musicSession.cookies.on('changed', (_event, cookie) => {
      if (['__Secure-1PSID', '__Secure-3PSID', 'SID'].includes(cookie.name) && cookie.domain?.replace(/^\./, '') === 'google.com' && win && !win.isDestroyed()) win.webContents.send('qg:connections:changed', 'google')
    })
    // Remote pages have no exposed privileged API, Node access, camera or microphone.
    musicSession.setPermissionRequestHandler((_contents, permission, callback, details) => callback(permission === 'mediaKeySystem' && isMusicNavigation(details.requestingUrl)))
    musicSession.setPermissionCheckHandler((_contents, permission, requestingOrigin) => permission === 'mediaKeySystem' && isMusicNavigation(requestingOrigin))
    win = new BrowserWindow({ width: 1440, height: 950, minWidth: 900, minHeight: 620, title: releaseVariant ? 'Nexus' : addonVariant ? 'QG - AddOn' : 'QG Electron — test', show: false,
      backgroundColor: '#101116', webPreferences: { preload: join(here, 'preload.cjs'), sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true, webviewTag: false } })
    win.webContents.session.setPermissionRequestHandler((_contents, _permission, callback) => callback(false))
    win.webContents.session.setPermissionCheckHandler(() => false)
    win.webContents.on('will-navigate', details => {
      if (new URL(details.url).origin !== origin) { details.preventDefault(); openExternal(details.url) }
    })
    win.webContents.on('will-redirect', details => { if (new URL(details.url).origin !== origin) details.preventDefault() })
    win.webContents.setWindowOpenHandler(({ url }) => { openExternal(url); return { action: 'deny' } })
    win.webContents.on('did-navigate-in-page', () => { if (!activeMusic()) { rect = null; detach() }; detachAddonWebView() })
    win.webContents.on('did-start-navigation', (_event, _url, inPlace, mainFrame) => { if (mainFrame && !inPlace) { rect = null; detach(); detachAddonWebView() } })
    win.webContents.on('page-title-updated', event => event.preventDefault())
    win.on('resize', () => { hideMini(); layout() })
    win.on('move', hideMini)
    win.on('hide', hideMini)
    win.on('minimize', hideMini)
    win.on('blur', () => {
      setTimeout(() => { if (!win.isDestroyed() && !win.isFocused() && !mini?.isFocused()) deferHideMini() }, 0)
    })
    win.on('close', closeMusic)
    handle('qg:music:state', () => state)
    handle('qg:settings:state', settingsState)
    handle('qg:settings:mini-dev', async enabled => { if (serviceBusy) throw new Error('Une opération sur les services est en cours.'); await setMiniDev(enabled); return settingsState() })
    handle('qg:services:state', getServices)
    handle('qg:services:restart', restartService)
    handle('qg:services:stop', stopService)
    handle('qg:services:activate', activateService)
    handle('qg:addons:list', () => requestAppService('listAddons'))
    handle('qg:connections:open', value => openConnection(value?.addonId, value?.connectionId))
    handle('qg:connections:clear', value => clearConnection(value?.addonId, value?.connectionId))
    handle('qg:connections:status', value => connectionStatus(value?.addonId, value?.connectionId))
    handle('qg:connections:view', value => {
      if (value?.action === 'hide') { if (addonWebOwner?.startsWith(`${value.addonId}:`)) detachAddonWebView(); return }
      if (value?.action === 'show') return showAddonWebView(value)
      throw new Error('Action de vue web invalide.')
    })
    handle('qg:addons:choose-directory', async () => {
      const result = await dialog.showOpenDialog(win, { title:'Choisir un dossier', defaultPath:app.getPath('home'), properties:['openDirectory'] })
      return result.canceled ? null : result.filePaths[0] || null
    })
    handle('qg:addons:install', async () => {
      const preferences = join(app.getPath('userData'), 'settings', 'addon-picker.json')
      const defaultPath = await initialAddonDirectory(preferences, app.getPath('home'))
      const result = await dialog.showOpenDialog(win, { title: 'Choisir un dossier d’add-on local', defaultPath, properties: ['openDirectory'] })
      if (result.canceled || !result.filePaths[0]) return null
      await rememberAddonDirectory(preferences, result.filePaths[0]).catch(() => {})
      const confirmation = await dialog.showMessageBox(win, { type: 'warning', buttons: ['Annuler', 'Ajouter'], defaultId: 0, cancelId: 0,
        message: 'Ajouter cet add-on ?', detail: 'Un add-on local peut exécuter du code avec les accès de ton compte. Ajoute uniquement un dossier de confiance.' })
      if (confirmation.response !== 1) return null
      return requestAppService('addAddon', result.filePaths[0])
    })
    handle('qg:addons:install-official', async id => {
      if (!['devdash', 'github', 'markdown', 'trello'].includes(id)) throw new Error('Add-on officiel inconnu.')
      const parent = join(app.getPath('userData'), 'addons', 'official', id)
      const destination = runtime.previewAddonsRoot
        ? await installPreviewAddon(id, runtime.previewAddonsRoot, parent)
        : await installOfficialAddon(id, parent)
      try { return await requestAppService('addAddon', destination) }
      catch (error) { rmSync(destination, { recursive: true, force: true }); throw error }
    })
    handle('qg:addons:remove', async id => {
      if (!appServices.some(item => item.id === id && item.addon)) throw new Error('Add-on inconnu.')
      if (id === 'youtube-music') closeMusic()
      return requestAppService('removeAddon', id)
    })
    handle('qg:hover-panel', (value, event) => {
      if (value?.action === 'content' && miniSender(event)) return panelContent
      if (value?.action === 'show') {
        if (!allowedSender(event) || typeof value.id !== 'string') throw new Error('Panneau invalide.')
        const request = ++panelRequest
        clearTimeout(miniShowTimer); holdMini()
        miniShowTimer = setTimeout(() => { showMini(value.id, value.anchor, request).catch(() => {}) }, 220)
      } else if (value?.action === 'hold') holdMini()
      else if (value?.action === 'hide') deferHideMini()
      else if (value?.action === 'dismiss') hideMini()
    })
    handle('qg:music:bounds', value => {
      if (value === null) { rect = null; detach(); return }
      if (!activeMusic()) return
      if (!boundedRect(value, win.getContentBounds())) throw new Error('Zone du lecteur invalide.')
      rect = value
      ensureMusic()
      layout()
    })
    handle('qg:music:command', async command => {
      if (['previous', 'toggle', 'next'].includes(command) || (command?.action === 'seek' && Number.isFinite(command.time))) {
        if (!music || music.webContents.isDestroyed() || !state.playback?.available || state.error
          || new URL(music.webContents.getURL()).origin !== 'https://music.youtube.com') throw new Error('Le lecteur n’est pas disponible.')
        music.webContents.send('qg:music:transport', command)
        return
      }
      if (!['home', 'library', 'back', 'reload', 'close'].includes(command)) throw new Error('Commande inconnue.')
      if (command === 'close') { closeMusic(); return }
      ensureMusic()
      sendState({ error: '' })
      layout()
      const contents = music.webContents
      if (command === 'home' || command === 'library') await contents.loadURL(`https://music.youtube.com/${command === 'library' ? 'library' : ''}`)
      else if (command === 'back' && contents.navigationHistory.canGoBack()) contents.navigationHistory.goBack()
      else if (command === 'reload') contents.reload()
    })
    Menu.setApplicationMenu(Menu.buildFromTemplate([
      { label: appName, submenu: [{ role: 'about' }, { type: 'separator' }, { role: 'hide' }, { role: 'hideOthers' }, { role: 'unhide' }, { type: 'separator' }, { role: 'quit' }] },
      { role: 'editMenu' },
      { label: 'Présentation', submenu: [{ label: 'Recharger', accelerator: 'CmdOrCtrl+R', click: () => { if (activeMusic() && music) music.webContents.reload(); else win.webContents.reload() } },
        { label: 'Fermer le lecteur musical', click: closeMusic }, { type: 'separator' }, { role: 'toggleDevTools' }] },
      { label: 'Développement', submenu: [
        { id: 'mini-dev', label: 'Mode dev du mini lecteur', type: 'checkbox', checked: false,
          click: item => { setMiniDev(item.checked).catch(error => { sendSettings(); dialog.showErrorBox('Mode dev du mini lecteur', error.message) }) } },
        { label: 'Recharger le mini lecteur', click: () => { if (mini && !mini.isDestroyed()) mini.webContents.reload() } },
        { label: 'Inspecter le mini lecteur', click: () => { if (mini && !mini.isDestroyed()) mini.webContents.openDevTools({ mode: 'detach' }) } },
      ] },
      { role: 'windowMenu' },
    ]))
    win.once('ready-to-show', () => win.show())
    await win.loadURL(`${origin}/#settings`)
  }).catch(error => { dialog.showErrorBox('QG Electron', error.message); app.quit() })
}
