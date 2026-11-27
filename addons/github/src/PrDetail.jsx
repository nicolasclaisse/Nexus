import { useReadRequests } from '@qg/ui/read-requests'
import { Button, Heading, Notice, SelectionButton, StatusBadge } from '@qg/ui/chakra'
import { useEffect, useRef, useState } from 'react'
import { api } from './api.js'
import { githubPrUrl } from './github-pr-url.js'
import PipelineGraph from './PipelineGraph.jsx'
import { chipOf } from './tones.js'

const graphKey = (runId, attempt) => `${runId}:${attempt ?? 'latest'}`
const stateOf = (run) => run.conclusion == null || run.conclusion === ''
  ? run.status
  : run.conclusion

export default function PrDetail({ pr, repo, onBack, onToggle, listRuns }) {
  const reads = useReadRequests()
  const [workflows, setWorkflows] = useState(null)
  const [open, setOpen] = useState(null)
  const [previous, setPrevious] = useState(null)
  const [graphs, setGraphs] = useState({})
  const [failure, setFailure] = useState(null)
  const [draft, setDraft] = useState(pr.draft)
  const [relaunching, setRelaunching] = useState(false)
  const [relaunched, setRelaunched] = useState(null)
  const [confirmed, setConfirmed] = useState(false)
  const [toggling, setToggling] = useState(false)
  const context = useRef(0)
  const [refreshing, setRefreshing] = useState(false)
  const refreshLock = useRef(false)

  useEffect(() => {
    const version = ++context.current
    const read = reads.start('runs')
    refreshLock.current = false
    setRefreshing(false)
    setDraft(pr.draft)
    setConfirmed(false)
    setWorkflows(null)
    setOpen(null)
    setPrevious(null)
    setGraphs({})
    setFailure(null)
    listRuns(repo, pr.branch, false, { signal: read.signal })
      .then((data) => {
        if (context.current === version && read.current()) setWorkflows(data.workflows)
      })
      .catch((error) => {
        if (context.current === version && read.current()) setFailure(error.message)
      })
    return () => { context.current += 1; reads.clear() }
  }, [repo, pr.branch, pr.number, listRuns, reads])

  const running = workflows !== null && workflows.some((group) => group.current.status.toLowerCase() !== 'completed')

  const refresh = async () => {
    if (refreshLock.current) return
    refreshLock.current = true
    setRefreshing(true)
    setFailure(null)
    const version = context.current
    const read = reads.start('runs')
    try {
      const data = await listRuns(repo, pr.branch, true, { signal: read.signal })
      const newGraphs = {}
      for (const selection of [open, previous]) {
        if (selection === null) continue
        const { runId, attempt } = selection
        newGraphs[graphKey(runId, attempt)] = await api.readGraph(repo, runId, attempt, true, { signal: read.signal })
      }
      if (context.current !== version || !read.current()) return
      setWorkflows(data.workflows)
      setGraphs(all => ({ ...all, ...newGraphs }))
    } catch (error) {
      if (context.current === version && read.current()) setFailure(error.message)
    } finally {
      if (context.current === version) {
        refreshLock.current = false
        setRefreshing(false)
      }
      read.finish()
    }
  }

  const loadGraph = async (runId, attempt) => {
    const key = graphKey(runId, attempt)
    if (graphs[key]) return
    const version = context.current
    const read = reads.start(`graph:${key}`)
    setFailure(null)
    try {
      const graph = await api.readGraph(repo, runId, attempt, false, { signal: read.signal })
      if (context.current === version && read.current()) setGraphs((all) => ({ ...all, [key]: graph }))
    } catch (error) {
      if (context.current === version && read.current()) setFailure(error.message)
    } finally { read.finish() }
  }

  const toggleExpand = (run) => {
    setPrevious(null)
    if (open?.runId === run.id) return setOpen(null)
    setOpen({ runId: run.id, attempt: null })
    loadGraph(run.id, null)
  }

  const toggleExpandPrevious = (run) => {
    if (previous?.runId === run.id) return setPrevious(null)
    setPrevious({ runId: run.id, attempt: null })
    loadGraph(run.id, null)
  }

  const renderGraph = (selection, select) => {
    const { runId, attempt } = selection
    const key = graphKey(runId, attempt)
    const graph = graphs[key]
    if (!graph) return <p className="soft">Reconstruction du graphe…</p>
    return (
      <>
        {graph.run.totalAttempts > 1 && (
          <div className="run-attempts" aria-label="Tentatives de l'exécution">
            {Array.from({ length: graph.run.totalAttempts }, (_, index) => {
              const attemptNumber = index + 1
              return (
                <SelectionButton
                  key={attemptNumber}
                  aria-pressed={graph.run.attempt === attemptNumber}
                  onClick={() => {
                    select({ runId, attempt: attemptNumber })
                    loadGraph(runId, attemptNumber)
                  }}
                >
                  Tentative {attemptNumber}
                </SelectionButton>
              )
            })}
          </div>
        )}
        <PipelineGraph key={`${key}:${graph.run.attempt}`} graph={graph} repo={repo} />
      </>
    )
  }

  const toggle = async () => {
    setToggling(true)
    setFailure(null)
    try {
      const target = !draft
      await api.toggleDraft(repo, pr.number, target)
      setDraft(target)
      setConfirmed(false)
      onToggle?.()
    } catch (error) {
      setFailure(error.message)
    } finally {
      setToggling(false)
    }
  }

  return (
    <div className="pr-detail">
      <div className="pane-head">
        <Button onClick={onBack}>← toutes les PR</Button>
        <Button onClick={refresh} disabled={refreshing}>{refreshing ? 'Actualisation…' : 'Actualiser'}</Button>
        <a className="doc-link" href={githubPrUrl(pr.url)} target="_blank" rel="noreferrer">ouvrir sur GitHub</a>

        {!draft && (
          <Button
            className="toggle"
            disabled={relaunching}
            title="Repasse la PR en brouillon, laisse GitHub digérer, puis la remet en prêt à relire"
            onClick={async () => {
              setRelaunching(true)
              setRelaunched(null)
              try {
                await api.relaunchChecks(repo, pr.number)
                setRelaunched('CI relancée')
              } catch (err) {
                setRelaunched(err.message)
              } finally {
                setRelaunching(false)
              }
            }}
          >
            {relaunching ? 'relance…' : 'Relancer la CI'}
          </Button>
        )}
        {relaunched && <StatusBadge className="chip chip-ok">{relaunched}</StatusBadge>}

        {confirmed ? (
          <span className="toggle-confirm">
            {draft
              ? 'Passer en prêt à relire notifie les relecteurs et déclenche la CI.'
              : 'Repasser en brouillon retire la PR de la file de relecture.'}
            <Button variant="qgPrimary" onClick={toggle} disabled={toggling}>
              {toggling ? 'en cours…' : 'confirmer'}
            </Button>
            <Button onClick={() => setConfirmed(false)}>annuler</Button>
          </span>
        ) : (
          <Button onClick={() => setConfirmed(true)}>
            {draft ? 'Passer en prêt à relire' : 'Repasser en brouillon'}
          </Button>
        )}
      </div>

      <Heading as="h2" className="pr-title-detail">
        <span className="num">#{pr.number}</span> {pr.title}
      </Heading>
      <div className="pr-meta">
        <span className="mono">{pr.branch}</span>
        <span>→ {pr.target}</span>
        {pr.author && <span>· {pr.author}</span>}
      </div>

      {draft && (
        <Notice status="warning">
          PR en brouillon : les tâches lourdes ne se déclenchent pas. L'absence de rouge n'y vaut pas du vert.
        </Notice>
      )}
      {pr.jobs.skipped.length > 0 && (
        <p className="soft">
          Tâches sautées : {pr.jobs.skipped.map((job) => job.name).join(', ')}
        </p>
      )}
      {failure && <Notice>{failure}</Notice>}

      {!workflows && <p className="soft">Lecture des exécutions…</p>}
      {running && <p className="soft">Exécution en cours · actualise pour voir son avancement.</p>}
      {workflows?.length === 0 && <p className="soft">Aucune exécution sur cette branche.</p>}

      <div className="runs">
        {workflows?.map((group) => (
          <div className="run" key={group.current.id}>
            <Button className="run-head" onClick={() => toggleExpand(group.current)} aria-expanded={open?.runId === group.current.id}>
              <span className="run-name">{group.name}</span>
              <StatusBadge className={`chip ${chipOf(stateOf(group.current))}`}>{stateOf(group.current)}</StatusBadge>
              <span className="soft">{group.current.event}</span>
              {group.previous.length > 0 && <span className="run-count">×{group.previous.length + 1}</span>}
            </Button>

            {open?.runId === group.current.id && (
              <div className="run-body">
                {renderGraph(open, setOpen)}
                {group.previous.length > 0 && (
                  <div className="run-previous-list">
                    {group.previous.map((run) => (
                      <div key={run.id}>
                        <Button
                          className="run-previous"
                          onClick={() => toggleExpandPrevious(run)}
                          aria-expanded={previous?.runId === run.id}
                        >
                          <StatusBadge className={`chip ${chipOf(stateOf(run))}`}>{stateOf(run)}</StatusBadge>
                          <span className="soft">{run.event}</span>
                          <time className="soft" dateTime={run.createdAt}>
                            {new Date(run.createdAt).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })}
                          </time>
                        </Button>
                        {previous?.runId === run.id && (
                          <div className="run-body">{renderGraph(previous, setPrevious)}</div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  )
}
