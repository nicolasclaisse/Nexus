import { useEffect, useState } from 'react'
import { Button, Input, Notice, SettingsActions, SettingsField, SettingsLayout, SettingsToolbar } from '@qg/ui/chakra'
import { api } from './api.js'

function BranchField({ repo, selected, onChange }) {
  const [branches, setBranches] = useState(null), [loading, setLoading] = useState(false), [error, setError] = useState(''), [open, setOpen] = useState(false)
  const load = async () => {
    if (!selected || branches || loading) return
    setLoading(true); setError('')
    try { setBranches((await api.branches(repo)).branches) }
    catch { setError('Branches indisponibles.') }
    finally { setLoading(false) }
  }
  return <div className="github-branch-field" onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false) }} onKeyDown={event => { if (event.key === 'Escape') setOpen(false) }}>
    <Input aria-label={`Branche cible de ${repo}`} value={selected?.base ?? 'main'} disabled={!selected} onFocus={() => { setOpen(true); load() }} onClick={() => { setOpen(true); load() }} onChange={event => onChange(event.target.value)} aria-expanded={open} aria-haspopup="listbox" />
    {open && selected && <div className="github-branch-options" role="listbox" aria-label={`Branches de ${repo}`}>
      {loading && <span>Chargement…</span>}
      {error && <button type="button" onClick={load}>{error} Réessayer</button>}
      {branches?.map(branch => <button type="button" role="option" aria-selected={branch === selected.base} key={branch} onClick={() => { onChange(branch); setOpen(false) }}>{branch}</button>)}
      {branches?.length === 0 && <span>Aucune branche trouvée.</span>}
    </div>}
  </div>
}

export default function GithubSettings({ onSaved, onAccountChanged }) {
  const [settings, setSettings] = useState(null), [available, setAvailable] = useState([]), [token, setToken] = useState('')
  const [search, setSearch] = useState('')
  const [confirmLogout, setConfirmLogout] = useState(false)
  const [error, setError] = useState(''), [busy, setBusy] = useState(false)
  const refresh = async () => {
    const value = await api.settings(); setSettings(value)
    setAvailable(value.account ? (await api.repositories()).repositories : [])
  }
  useEffect(() => { refresh().catch(error => setError(error.message)) }, [])
  const act = async fn => { setBusy(true); setError(''); try { await fn() } catch (error) { setError(error.message) } finally { setBusy(false) } }
  const toggle = repo => setSettings(value => ({ ...value, repositories: value.repositories.some(item => item.repo === repo) ? value.repositories.filter(item => item.repo !== repo) : [...value.repositories, { repo, base: 'main' }] }))
  const filtered = available.filter(repo => repo.toLowerCase().includes(search.trim().toLowerCase()))
  return <SettingsLayout className="github-settings">
    {error && <Notice>{error}</Notice>}
    {!settings ? <p>Chargement…</p> : <>
      {settings.account ? <div className="github-account"><span>Connecté en tant que <strong>{settings.account}</strong></span><Button disabled={busy} onClick={() => setConfirmLogout(true)}>Se déconnecter</Button></div> : <p>Connecte un compte GitHub avec un jeton personnel.</p>}
      {confirmLogout && settings.account && <div className="github-logout-confirm" role="alert">
        <p>Cette action déconnecte aussi ce compte de GitHub CLI sur ton Mac. Les dépôts enregistrés sont conservés.</p>
        <SettingsActions><Button disabled={busy} onClick={() => setConfirmLogout(false)}>Annuler</Button><Button variant="qgDanger" color="qg.warn" borderColor="qg.warn" disabled={busy} onClick={() => act(async () => { await api.logout(); onAccountChanged(); setConfirmLogout(false); setSearch(''); await refresh() })}>Se déconnecter</Button></SettingsActions>
      </div>}
      {!settings.account && <form onSubmit={event => { event.preventDefault(); act(async () => { await api.login(token); onAccountChanged(); setToken(''); await refresh() }) }}>
        <SettingsField label="Jeton GitHub" htmlFor="github-token"><Input id="github-token" type="password" autoComplete="off" value={token} onChange={event => setToken(event.target.value)} /></SettingsField>
        <Button disabled={busy || !token} type="submit">Se connecter</Button>
        <p>GitHub CLI doit être installé. Utilise un jeton classique avec les droits repo, read:org et gist ; il sera transmis à GitHub CLI et utilisera son compte sur ce Mac.</p>
      </form>}
      {settings.account && <>
        <div className="github-repository-heading"><h3>Dépôts suivis</h3><span>{settings.repositories.length} sélectionné{settings.repositories.length > 1 ? 's' : ''}</span></div>
        <SettingsToolbar>
          <Input type="search" aria-label="Rechercher un dépôt" placeholder="Rechercher un dépôt…" value={search} onChange={event => setSearch(event.target.value)} />
          <Button variant="qgPrimary" disabled={busy} onClick={() => act(async () => { await api.saveSettings({ repositories: settings.repositories }); onSaved() })}>Enregistrer</Button>
        </SettingsToolbar>
        {filtered.length === 0 && search.trim() && <p>Aucun dépôt trouvé.</p>}
        <div className="github-repositories">{filtered.map(repo => {
          const selected = settings.repositories.find(item => item.repo === repo)
          return <div className="github-repository" key={repo}>
            <label><input type="checkbox" checked={Boolean(selected)} onChange={() => toggle(repo)} /> {repo}</label>
            <BranchField repo={repo} selected={selected} onChange={base => setSettings(value => ({ ...value, repositories: value.repositories.map(item => item.repo === repo ? { ...item, base } : item) }))} />
          </div>
        })}</div>
      </>}
    </>}
  </SettingsLayout>
}
