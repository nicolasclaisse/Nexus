const { ipcRenderer } = require('electron')

// No API is exposed to the remote page. Only this isolated, main-frame script
// can report playback and receive the three fixed transport commands.
if (process.isMainFrame && location.origin === 'https://music.youtube.com') {
  let pending, last = '', observer, watching = false, lastProgress = 0
  const report = () => {
    clearTimeout(pending)
    pending = setTimeout(() => {
      const bar = document.querySelector('ytmusic-player-bar')
      const media = document.querySelector('video, audio')
      const metadata = navigator.mediaSession?.metadata
      const snapshot = {
        track: (bar?.querySelector('.title')?.textContent?.trim() || metadata?.title || '').slice(0, 240),
        artist: (bar?.querySelector('.byline')?.textContent?.trim() || metadata?.artist || '').slice(0, 240),
        playing: Boolean(media && !media.paused && !media.ended),
        available: Boolean(media && bar?.querySelector('#play-pause-button')),
        artwork: (bar?.querySelector('img')?.src || metadata?.artwork?.at(-1)?.src || '').slice(0, 2048),
        currentTime: Number.isFinite(media?.currentTime) ? media.currentTime : 0,
        duration: Number.isFinite(media?.duration) ? media.duration : 0,
      }
      const serialized = JSON.stringify(snapshot)
      if (serialized !== last) { last = serialized; ipcRenderer.send('qg:music:playback', snapshot) }
    }, 100)
  }
  const observe = () => {
    const bar = document.querySelector('ytmusic-player-bar')
    if (!bar) return
    observer.disconnect()
    observer.observe(bar, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['title', 'aria-label', 'play-button-state'] })
    report()
  }
  addEventListener('DOMContentLoaded', () => {
    observer = new MutationObserver(() => { observe(); report() })
    observer.observe(document.documentElement, { subtree: true, childList: true })
    observe()
    report()
  }, { once: true })
  for (const event of ['play', 'pause', 'ended', 'loadedmetadata', 'emptied']) document.addEventListener(event, report, true)
  document.addEventListener('timeupdate', () => {
    if (watching && Date.now() - lastProgress >= 1000) { lastProgress = Date.now(); report() }
  }, true)
  ipcRenderer.on('qg:music:watch', (_event, enabled) => { watching = enabled === true; if (watching) report() })
  ipcRenderer.on('qg:music:transport', (_event, action) => {
    if (action?.action === 'seek' && Number.isFinite(action.time)) {
      const media = document.querySelector('video, audio')
      if (media && Number.isFinite(media.duration) && media.duration > 0) media.currentTime = Math.max(0, Math.min(media.duration, action.time))
      report()
      return
    }
    const selector = { previous: '.previous-button', toggle: '#play-pause-button', next: '.next-button' }[action]
    if (selector) document.querySelector('ytmusic-player-bar')?.querySelector(selector)?.click()
    report()
  })
  addEventListener('pagehide', () => { clearTimeout(pending); observer?.disconnect() }, { once: true })
}
