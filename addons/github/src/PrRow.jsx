import { Button, StatusBadge } from '@qg/ui/chakra'
import { useState } from 'react'
import { api } from './api.js'
import { githubPrUrl } from './github-pr-url.js'

export default function PrRow({ pr, repo, signal, meta, onOpen, onDraftChange }) {
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState(null)
  const [draft, setDraft] = useState(pr.draft)

  const act = async (event) => {
    event.stopPropagation()
    setBusy(true)
    setNote(null)
    try {
      if (draft) {
        await api.toggleDraft(repo, pr.number, false)
        setDraft(false)
        onDraftChange?.(false)
        setNote('passée en prêt')
      } else {
        await api.relaunchChecks(repo, pr.number)
        setNote('CI relancée')
      }
    } catch (err) {
      setNote(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className={`pr-row signal-${signal.tone}`}>
      <Button unstyled className="pr-item" onClick={onOpen}>
        <div className="request-top">
          <span className="num">#{pr.number}</span>
          <span className="pr-title">{pr.title}</span>
        </div>
        <div className="pr-meta">{meta}</div>
      </Button>

      <div className="pr-row-actions">
        <Button
          unstyled
          className="pr-launch"
          disabled={busy}
          aria-busy={busy}
          aria-label={busy ? `Relance en cours pour la PR #${pr.number}` : draft ? `Passer la PR #${pr.number} en ready et lancer la CI` : `Relancer la CI de la PR #${pr.number}`}
          onClick={act}
          title={busy ? 'Relance en cours…' : draft
            ? 'Passer en ready et lancer la CI — notifie les relecteurs'
            : 'Relancer la CI — passe brièvement en brouillon puis remet en ready'}
        >
          {busy ? (
            <svg className="pr-launch-spinner" viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="12" cy="12" r="8" opacity=".25" />
              <path d="M12 4a8 8 0 0 1 8 8" />
            </svg>
          ) : (
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M12 15 9 12c2-5 6-8 12-9 0 6-3 10-8 12Z" />
              <path d="m9 12-5 1v-3l5-3m4 8-1 5h3l3-5M7 16c-2 0-3 1-3 4 3 0 4-1 4-3" />
              <circle cx="16" cy="8" r="1.5" />
            </svg>
          )}
        </Button>

        <a
          className="pr-open"
          href={githubPrUrl(pr.url)}
          target="_blank"
          rel="noreferrer"
          onClick={(event) => event.stopPropagation()}
          title="Ouvrir cette PR sur GitHub"
          aria-label="Ouvrir cette PR sur GitHub"
        >
          <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true">
            <path
              d="M6 3h-2.5A1.5 1.5 0 0 0 2 4.5v8A1.5 1.5 0 0 0 3.5 14h8a1.5 1.5 0 0 0 1.5-1.5V10"
              fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round"
            />
            <path d="M9.5 2.5H14V7" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
            <path d="M14 2.5 7.5 9" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
          </svg>
        </a>
      </div>
      {note && <div className="pr-action-note" role="status"><StatusBadge className="chip chip-ok">{note}</StatusBadge></div>}
    </div>
  )
}
