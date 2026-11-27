import { useEffect, useState } from 'react'
import { miniPlayerLayout } from './music-mini-layout.js'

export default function MusicMiniPlayer() {
  const music = window.qgDesktop.music
  const [state, setState] = useState({})
  const [error, setError] = useState('')
  const [seeking, setSeeking] = useState(null)
  useEffect(() => {
    music.mini('layout', miniPlayerLayout).catch(() => {})
  }, [music, miniPlayerLayout])
  useEffect(() => {
    let active = true
    const update = value => { if (active) setState(value) }
    const unsubscribe = music.subscribe(update)
    music.getState().then(update).catch(() => {})
    return () => { active = false; unsubscribe() }
  }, [music])
  useEffect(() => {
    const escape = event => { if (event.key === 'Escape') music.mini('dismiss') }
    addEventListener('keydown', escape)
    return () => removeEventListener('keydown', escape)
  }, [music])
  const command = async action => {
    setError('')
    try { await music.command(action) } catch { setError('Commande indisponible') }
  }
  const playback = state.playback || {}
  const artist = (playback.artist || '').split(/\s*[•·]\s*/)[0]
  return <section className="music-mini" aria-label="Mini lecteur YouTube Music"
    onMouseEnter={() => music.mini('hold')} onMouseLeave={() => music.mini('hide')}
    onFocus={() => music.mini('hold')} onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) music.mini('hide') }}>
    <div className="music-mini-artwork">
      {playback.artwork ? <img key={playback.artwork} src={playback.artwork} alt="Pochette du morceau" referrerPolicy="no-referrer" onError={event => { event.currentTarget.style.visibility = 'hidden' }} /> : <span aria-hidden="true">♫</span>}
    </div>
    <div className="music-mini-details">
      <div className="music-mini-title" title={playback.track}>{playback.track || (state.opened ? 'Aucun morceau sélectionné' : 'Le lecteur est fermé')}</div>
      <div className="music-mini-artist" title={artist}>{error || artist || (state.opened ? 'Choisis un morceau dans Musique' : 'Ouvre Musique pour lancer la lecture')}</div>
      <div className="music-mini-controls">
        <button data-scope="music-mini" disabled={!playback.available || !!state.error} aria-label="Morceau précédent" onClick={() => command('previous')}><TransportIcon type="previous" /></button>
        <button data-scope="music-mini" className="music-mini-toggle" disabled={!playback.available || !!state.error} aria-label={playback.playing ? 'Mettre en pause' : 'Lire'} onClick={() => command('toggle')}><TransportIcon type={playback.playing ? 'pause' : 'play'} /></button>
        <button data-scope="music-mini" disabled={!playback.available || !!state.error} aria-label="Morceau suivant" onClick={() => command('next')}><TransportIcon type="next" /></button>
      </div>
      <div className="music-mini-progress">
        <input data-scope="music-mini" type="range" aria-label="Position dans le morceau" min="0" max={playback.duration || 1} step="1"
          disabled={!playback.available || !playback.duration || !!state.error}
          value={Math.min(seeking ?? playback.currentTime ?? 0, playback.duration || 1)}
          style={{ '--progress': `${Math.min(100, ((seeking ?? playback.currentTime ?? 0) / (playback.duration || 1)) * 100)}%` }}
          onChange={event => setSeeking(Number(event.target.value))}
          onPointerUp={event => { command({ action: 'seek', time: Number(event.currentTarget.value) }); setSeeking(null) }}
          onPointerCancel={() => setSeeking(null)}
          onKeyUp={event => { if (['ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown'].includes(event.key)) { command({ action: 'seek', time: Number(event.currentTarget.value) }); setSeeking(null) } }}
          onBlur={() => setSeeking(null)} />
        <div className="music-mini-times"><span>{formatTime(seeking ?? playback.currentTime)}</span><span>−{formatTime(Math.max(0, (playback.duration || 0) - (seeking ?? playback.currentTime ?? 0)))}</span></div>
      </div>
    </div>
  </section>
}

function formatTime(seconds) {
  if (!Number.isFinite(seconds)) return '0:00'
  const value = Math.max(0, Math.floor(seconds))
  return `${Math.floor(value / 60)}:${String(value % 60).padStart(2, '0')}`
}

function TransportIcon({ type }) {
  return <svg viewBox="0 0 32 32" width="32" height="32" fill="currentColor" aria-hidden="true">
    {type === 'pause' ? <><rect x="7" y="5" width="7" height="22" rx="1.5" /><rect x="18" y="5" width="7" height="22" rx="1.5" /></>
      : type === 'play' ? <path d="M9 5 Q7 4 7 7 V25 Q7 28 10 26 L27 17 Q29 16 27 15Z" />
        : <g transform={type === 'next' ? 'translate(32 0) scale(-1 1)' : undefined}><path d="M16 8 Q18 7 18 10 V14 L27 8 Q29 7 29 10 V24 Q29 26 27 25 L18 19 V23 Q18 26 16 25 L4 18 Q1 16 4 14Z" /></g>}
  </svg>
}
