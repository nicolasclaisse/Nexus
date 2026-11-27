import { useReadRequests } from '@qg/ui/read-requests'
import { Button, Notice, StatusBadge } from '@qg/ui/chakra'
import { useState } from 'react'
import { api } from './api.js'
import { chipOf } from './tones.js'

export default function JobSteps({ repo, instance }) {
  const reads = useReadRequests()
  const [logs, setLogs] = useState(null)
  const [open, setOpen] = useState(null)
  const [loading, setLoading] = useState(false)
  const [failure, setFailure] = useState(null)

  const toggle = async (number) => {
    if (open === number) return setOpen(null)
    setOpen(number)
    if (logs || loading) return

    const read = reads.start()
    setLoading(true)
    setFailure(null)
    try {
      const logs = await api.readLogs(repo, instance.id, { signal: read.signal })
      if (read.current()) setLogs(logs)
    } catch (error) {
      if (read.current()) setFailure(error.message)
    } finally {
      if (read.current()) setLoading(false)
      read.finish()
    }
  }

  const logOf = (number) => logs?.steps.find((step) => step.number === number)

  const jobState = instance.conclusion == null || instance.conclusion === '' ? instance.status : instance.conclusion

  return (
    <div className="job">
      <div className="job-head">
        <span>{instance.name}</span>
        <StatusBadge className={`chip ${chipOf(jobState)}`}>
          {jobState}
        </StatusBadge>
      </div>

      {failure && <Notice>Journaux illisibles : {failure}</Notice>}

      <ol className="steps steps-collapsible">
        {instance.steps.map((step) => {
          const state = step.conclusion == null || step.conclusion === '' ? step.status : step.conclusion
          const log = logOf(step.number)
          const isOpen = open === step.number
          return (
            <li key={step.number}>
              <Button className="step-head" onClick={() => toggle(step.number)} aria-expanded={isOpen}>
                <span className={`chevron ${isOpen ? 'chevron-open' : ''}`} aria-hidden="true">›</span>
                <span className="soft">{step.number}.</span>
                <span className="step-name">{step.name}</span>
                {state.toLowerCase() !== 'success' && state.toLowerCase() !== 'skipped' && (
                  <StatusBadge className={`chip ${chipOf(state)}`}>{state}</StatusBadge>
                )}
              </Button>

              {isOpen && (
                <div className="step-log">
                  {loading && <p className="soft">Lecture du journal…</p>}
                  {logs?.running && (
                    <p className="soft">
                      Tâche en cours : GitHub ne publie ses journaux qu'une fois la tâche terminée.
                    </p>
                  )}
                  {log && log.lines.length === 0 && <p className="soft">Aucune sortie pour cette étape.</p>}
                  {log && log.lines.length > 0 && (
                    <>
                      <pre>{log.lines.join('\n')}</pre>
                      {log.truncated && (
                        <p className="soft">
                          {log.total} lignes au total, {log.lines.length} affichées.
                        </p>
                      )}
                    </>
                  )}
                </div>
              )}
            </li>
          )
        })}
      </ol>
    </div>
  )
}
