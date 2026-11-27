const { contextBridge, ipcRenderer } = require('electron')

if (process.isMainFrame) contextBridge.exposeInMainWorld('qgDesktop', {
  platform: 'electron',
  services: {
    getState: () => ipcRenderer.invoke('qg:services:state'),
    stop: id => ipcRenderer.invoke('qg:services:stop', id),
    activate: id => ipcRenderer.invoke('qg:services:activate', id),
    restart: id => ipcRenderer.invoke('qg:services:restart', id),
    subscribe: callback => {
      const listener = (_event, state) => callback(state)
      ipcRenderer.on('qg:services:state', listener)
      return () => ipcRenderer.removeListener('qg:services:state', listener)
    },
  },
  addons: {
    list: () => ipcRenderer.invoke('qg:addons:list'),
    install: () => ipcRenderer.invoke('qg:addons:install'),
    installOfficial: id => ipcRenderer.invoke('qg:addons:install-official', id),
    chooseDirectory: () => ipcRenderer.invoke('qg:addons:choose-directory'),
    remove: id => ipcRenderer.invoke('qg:addons:remove', id),
    subscribe: callback => {
      const listener = () => callback()
      ipcRenderer.on('qg:services:state', listener)
      return () => ipcRenderer.removeListener('qg:services:state', listener)
    },
  },
  settings: {
    getState: () => ipcRenderer.invoke('qg:settings:state'),
    setMiniDev: enabled => ipcRenderer.invoke('qg:settings:mini-dev', enabled),
    subscribe: callback => {
      const listener = (_event, state) => callback(state)
      ipcRenderer.on('qg:settings:state', listener)
      return () => ipcRenderer.removeListener('qg:settings:state', listener)
    },
  },
  connections: {
    open: (addonId, connectionId) => ipcRenderer.invoke('qg:connections:open', { addonId, connectionId }),
    clear: (addonId, connectionId) => ipcRenderer.invoke('qg:connections:clear', { addonId, connectionId }),
    status: (addonId, connectionId) => ipcRenderer.invoke('qg:connections:status', { addonId, connectionId }),
    subscribe: callback => {
      const listener = (_event, id) => callback(id)
      ipcRenderer.on('qg:connections:changed', listener)
      return () => ipcRenderer.removeListener('qg:connections:changed', listener)
    },
    view: value => ipcRenderer.invoke('qg:connections:view', value),
  },
  hoverPanel: {
    action: (action, value) => ipcRenderer.invoke('qg:hover-panel', { action, ...value }),
    subscribe: callback => {
      const listener = (_event, value) => callback(value)
      ipcRenderer.on('qg:hover-panel:content', listener)
      return () => ipcRenderer.removeListener('qg:hover-panel:content', listener)
    },
  },
  music: {
    getState: () => ipcRenderer.invoke('qg:music:state'),
    show: rect => ipcRenderer.invoke('qg:music:bounds', rect),
    hide: () => ipcRenderer.invoke('qg:music:bounds', null),
    command: command => ipcRenderer.invoke('qg:music:command', command),
    mini: (action, anchor) => ipcRenderer.invoke('qg:music:mini', { action, anchor }),
    subscribe: callback => {
      const listener = (_event, state) => callback(state)
      ipcRenderer.on('qg:music:state', listener)
      return () => ipcRenderer.removeListener('qg:music:state', listener)
    },
  },
})
