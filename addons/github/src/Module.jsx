import { useReadRequests } from '@qg/ui/read-requests'
import { api } from './api.js'
export { api } from './api.js'
import { AppMain, AppShell, AppSidebar, Button, Document, Input, NavigationItem, NavigationList, Notice, SettingsButton, SettingsDialog, SidebarControls } from '@qg/ui/chakra'
import { useEffect, useState } from 'react'
import { timeAgo } from './format.js'
import PrDetail from './PrDetail.jsx'
import PrRow from './PrRow.jsx'
import GithubSettings from './GithubSettings.jsx'



function signalOf(pr) {
  const jobs = pr.jobs
  if (pr.draft) return { tone: 'neutral', text: 'brouillon', chip: 'chip-warn' }
  if (jobs.failed.length) return { tone: 'bad', text: 'en échec', chip: 'chip-bad' }
  if (jobs.running) return { tone: 'waiting', text: 'en cours', chip: 'chip-warn' }
  if (!jobs.total) return { tone: 'neutral', text: 'aucune tâche', chip: 'chip-warn' }
  return { tone: 'ok', text: 'prêt', chip: 'chip-ok' }
}

function Section({ title, prs, open, onToggle, render }) {
  if (!prs.length) return null
  return (
    <section className="pr-section">
      <Button unstyled className="pr-section-head" onClick={onToggle} aria-expanded={open}>
        <span className={`chevron ${open ? 'chevron-open' : ''}`} aria-hidden="true">›</span>
        <span className="pr-section-title">{title}</span>
        <span className="pane-count">{prs.length}</span>
      </Button>
      {open && <div className="pr-list">{prs.map(render)}</div>}
    </section>
  )
}

function PrStatusSections({ prs, query, render }) {
  const [expanded, setExpanded] = useState({ ready: true, draft: false })
  const groups = [
    { key: 'ready', title: 'Prêtes à relire', prs: prs.filter(pr => !pr.draft) },
    { key: 'draft', title: 'Brouillons', prs: prs.filter(pr => pr.draft) },
  ]
  return <div className="pr-status-sections">
    {groups.map(group => <Section key={group.key} title={group.title} prs={group.prs}
      open={Boolean(query) || expanded[group.key]}
      onToggle={() => setExpanded(current => ({ ...current, [group.key]: !current[group.key] }))}
      render={render} />)}
  </div>
}

export default function VeilleModule() {
  const reads = useReadRequests()
  const [choice, setChoice] = useState({ type: 'mine', id: 'mine' })
  const [search, setSearch] = useState('')
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [prs, setPrs] = useState(null)
  const [openPr, setOpenPr] = useState(null)
  const [loading, setLoading] = useState(false)
  const [failure, setFailure] = useState(null)
  const [replies, setReplies] = useState({})
  const [updatingBranches, setUpdatingBranches] = useState(false)
  const [branchResults, setBranchResults] = useState(null)
  const REPOS_BY_ID = Object.fromEntries((prs?.repos ?? []).map(repo => [repo.repo, repo.repoName]))

  const selectCategory = (selection) => {
    if (selection.type !== choice.type || selection.id !== choice.id) reads.cancel('view')
    setOpenPr(null)
    setSearch('')
    setChoice(selection)
  }

  const load = async (selection, force = false) => {
    const read = reads.start('view')
    setLoading(true)
    setFailure(null)
    setOpenPr(null)
    try {
      if (!prs || force) {
        const data = await api.listPrs(force, { signal: read.signal })
        if (read.current()) setPrs(data)
      }
    } catch (err) {
      if (read.current()) setFailure(err.message)
    } finally {
      if (read.current()) setLoading(false)
      read.finish()
    }
  }

  useEffect(() => {
    if (choice.type === 'settings') return
    load(choice)
    return () => reads.cancel('view')
  }, [choice.type, choice.id])

  const currentRepo = choice.type === 'remote' && prs
    ? prs.repos.find((d) => d.repo === choice.id)
    : null

  const allMine = (prs?.repos ?? []).flatMap((d) => d.prs.filter((pr) => pr.mine).map((pr) => ({ ...pr, repoId: d.repo })))
    .sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt))
  const normalize = (value) => value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
  const query = normalize(search.trim())
  const matchesSearch = (pr) => !query || normalize(pr.title).includes(query) || `#${pr.number}`.includes(query)
  const visibleMine = allMine.filter(matchesSearch)
  const mineByRepo = Object.keys(REPOS_BY_ID).map(repoId => ({
    repoId, prs: visibleMine.filter(pr => pr.repoId === repoId),
  }))
  const visibleOthers = currentRepo?.prs.filter((pr) => !pr.mine && matchesSearch(pr)) ?? []
  const visibleCount = choice.type === 'mine' ? visibleMine.length : visibleOthers.length
  const updatablePrs = allMine.filter(pr => pr.target === prs?.repos.find(repo => repo.repo === pr.repoId)?.base)
  const updatePrDraft = (repoId, number, draft) => setPrs(current => current && ({
    ...current,
    repos: current.repos.map(repo => repo.repo === repoId
      ? { ...repo, prs: repo.prs.map(pr => pr.number === number ? { ...pr, draft } : pr) }
      : repo),
  }))
  const updateBranches = async () => {
    if (!updatablePrs.length || updatingBranches) return
    const batch = updatablePrs.slice(0, 50)
    if (!window.confirm(`Demander à GitHub de mettre à jour ${batch.length} de tes PR avec leur branche cible ?\n\n${batch.map(pr => `${pr.repoId} #${pr.number} — ${pr.title}`).join('\n')}\n\nLes PR avec conflits seront laissées à traiter manuellement.`)) return
    setUpdatingBranches(true); setBranchResults(null)
    try {
      const result = await api.updateBranches(batch.map(pr => ({ repo: REPOS_BY_ID[pr.repoId], number: pr.number })))
      setBranchResults(result.results)
      try { setPrs(await api.listPrs(true)) } catch (error) { setFailure(error.message) }
    } catch (error) { setBranchResults([{ status: 'failed', message: error.message }]) }
    finally { setUpdatingBranches(false) }
  }

  return (
    <AppShell>
      <AppSidebar>
        <SidebarControls>
          <div className="brand nexus-title-row"><b>GitHub</b><SettingsButton label="Réglages GitHub" onClick={() => setSettingsOpen(true)} /></div>
        </SidebarControls>

        <NavigationList>
            <NavigationItem
              label="Mes PR"
              description={prs ? `${prs.repos.reduce((t, d) => t + d.prs.filter((pr) => pr.mine).length, 0)} ouvertes` : '-'}
              aria-current={choice.type === 'mine'}
              onClick={() => selectCategory({ type: 'mine', id: 'mine' })}
            />
            {Object.keys(REPOS_BY_ID).map((id) => (
              <NavigationItem
                key={id}
                label={id}
                description={`${prs?.repos.find((d) => d.repo === id)?.prs.filter(pr => !pr.mine).length ?? '-'} autres PR`}
                aria-current={choice.type === 'remote' && choice.id === id}
                onClick={() => selectCategory({ type: 'remote', id })}
              />
            ))}

        </NavigationList>
      </AppSidebar>

      <AppMain>
        <Document>
          <SettingsDialog open={settingsOpen} onOpenChange={setSettingsOpen} title="Réglages">{settingsOpen && <GithubSettings onAccountChanged={() => setPrs(null)} onSaved={() => { setPrs(null); setSettingsOpen(false); if (choice.type === 'mine') load(choice, true); else selectCategory({ type:'mine', id:'mine' }) }} />}</SettingsDialog>
          {choice.type !== 'settings' && <>
          <div className="breadcrumb">
            <span>{choice.type === 'mine' ? 'Mes PR' : choice.id}</span>
            {(() => {
              const source = prs
              const at = source?.at ? Date.parse(source.at) : NaN
              return Number.isNaN(at)
                ? null
                : <span>· relevé à {new Date(at).toLocaleTimeString('fr-FR')}</span>
            })()}
            <Button className="reload" disabled={loading} onClick={() => load(choice, true)} title="Recharger">
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M20 11a8 8 0 10-2.3 5.7M20 5v6h-6" />
              </svg>
            </Button>
          </div>

          {failure && <Notice>Lecture impossible : {failure}</Notice>}
          {prs && prs.repos.length === 0 && <p>Choisis les dépôts à suivre dans les réglages GitHub.</p>}
          {loading && <p className="soft">Relevé en cours…</p>}
          {choice.type === 'mine' && !openPr && (
            <div className="branch-updates">
              <Button disabled={updatingBranches || loading || !updatablePrs.length} onClick={updateBranches}>
                {updatingBranches ? 'Demande en cours…' : `Mettre mes PR à jour (${Math.min(updatablePrs.length, 50)})`}
              </Button>
              <p className="soft">Mise à jour native GitHub · branches cibles configurées{updatablePrs.length > 50 ? ' · 50 PR maximum par lot' : ''}.</p>
            </div>
          )}
          {(choice.type === 'mine' || choice.type === 'remote') && !openPr && (
            <div className="pr-search">
              <label htmlFor="pr-search">Rechercher une PR</label>
              <Input
                id="pr-search"
                type="search"
                placeholder="Numéro (#123) ou titre…"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
              {prs && <p className="soft" role="status">
                {query
                  ? visibleCount ? `${visibleCount} PR trouvée${visibleCount > 1 ? 's' : ''}` : 'Aucune PR ne correspond à cette recherche.'
                  : visibleCount === 0 ? 'Aucune PR ouverte dans cette catégorie.' : null}
              </p>}
            </div>
          )}

          {branchResults && <div className="branch-update-results" role="status">
            {branchResults.map((result, index) => <p key={`${result.repo}:${result.number}:${index}`}>
              {result.repo && <b>{result.repo} #{result.number} · </b>}{result.message}
            </p>)}
            <p className="soft">Une demande acceptée peut prendre quelques instants. Actualise ensuite pour relire les checks.</p>
          </div>}

          {choice.type === 'remote' && currentRepo && !openPr && (
            <>
              {currentRepo.error && <Notice>{currentRepo.error}</Notice>}

              <PrStatusSections key={choice.id} prs={visibleOthers} query={query}
                render={(pr) => (
                  <PrRow
                    key={pr.number}
                    pr={pr}
                    repo={REPOS_BY_ID[choice.id]}
                    signal={signalOf(pr)}
                    onOpen={() => setOpenPr(pr)}
                    onDraftChange={draft => updatePrDraft(choice.id, pr.number, draft)}
                    meta={(
                      <>
                        <span className="mono">{pr.branch}</span>
                        <span>→ {pr.target}</span>
                        {pr.author && <span>· {pr.author}</span>}
                        <span>· {timeAgo(Date.parse(pr.updatedAt))}</span>
                      </>
                    )}
                  />
                )}
              />
            </>
          )}

          {(choice.type === 'remote' || choice.type === 'mine') && openPr && (
            <PrDetail
              pr={openPr}
              repo={REPOS_BY_ID[openPr.repoId ?? choice.id]}
              onBack={() => setOpenPr(null)}
              onToggle={() => load(choice, true)}
              listRuns={api.listRuns}
            />
          )}

          {choice.type === 'mine' && prs && !openPr && mineByRepo.map(({ repoId, prs: projectPrs }) => (
            <Section
              key={repoId}
              title={repoId}
              prs={projectPrs}
              open={Boolean(query) || (replies[`project:${repoId}`] ?? true)}
              onToggle={() => setReplies(current => ({ ...current, [`project:${repoId}`]: !(current[`project:${repoId}`] ?? true) }))}
              render={(pr) => (
                <PrRow
                  key={`${pr.repoId}#${pr.number}`}
                  pr={pr}
                  repo={REPOS_BY_ID[pr.repoId]}
                  signal={signalOf(pr)}
                  onOpen={() => setOpenPr(pr)}
                  onDraftChange={draft => updatePrDraft(repoId, pr.number, draft)}
                  meta={(
                    <>
                      <span className="mono">{pr.branch}</span>
                      <span>→ {pr.target}</span>
                      <span>· {timeAgo(Date.parse(pr.updatedAt))}</span>
                    </>
                  )}
                />
              )}
            />
          ))}

          </>}
        </Document>
      </AppMain>
    </AppShell>
  )
}
