import { useEffect, useRef, useState } from 'react'

export default function HoverPanel() {
  const [panel, setPanel] = useState(null)
  const frame = useRef(null)
  useEffect(() => {
    document.documentElement.style.background = 'transparent'
    document.body.style.background = 'transparent'
    const unsubscribe = window.qgDesktop.hoverPanel.subscribe(setPanel)
    window.qgDesktop.hoverPanel.action('content').then(value => { if (value) setPanel(value) }).catch(() => {})
    return unsubscribe
  }, [])
  useEffect(() => {
    if (!panel) return
    const send = data => frame.current?.contentWindow?.postMessage({ channel: 'nexus-hover-panel', ...data }, panel.origin)
    const receive = async event => {
      if (event.origin !== panel.origin || event.source !== frame.current?.contentWindow || event.data?.channel !== 'nexus-hover-panel') return
      const { action, request, value } = event.data
      if (action === 'hold' || action === 'hide' || action === 'dismiss') {
        await window.qgDesktop.hoverPanel.action(action).catch(() => {})
      } else if (panel.id === 'youtube-music' && (action === 'music-state' || action === 'music-command')) {
        try {
          const result = action === 'music-state' ? await window.qgDesktop.music.getState() : await window.qgDesktop.music.command(value)
          send({ action: 'result', request, value: result })
        } catch (error) { send({ action: 'result', request, error: error.message }) }
      }
    }
    addEventListener('message', receive)
    const unsubscribe = panel.id === 'youtube-music' ? window.qgDesktop.music.subscribe(value => send({ action: 'music-update', value })) : () => {}
    return () => { removeEventListener('message', receive); unsubscribe() }
  }, [panel])
  const action = value => window.qgDesktop.hoverPanel.action(value).catch(() => {})
  return <div style={{ width: '100%', height: '100%' }} onMouseEnter={() => action('hold')} onMouseLeave={() => action('hide')} onFocus={() => action('hold')} onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) action('hide') }} onKeyDown={event => { if (event.key === 'Escape') action('dismiss') }}>
    {panel && <iframe ref={frame} title={`Panneau ${panel.id}`} src={`${panel.origin}/${panel.entry}`} sandbox="allow-scripts allow-same-origin" style={{ display: 'block', width: '100%', height: '100%', border: 0 }} />}
  </div>
}
