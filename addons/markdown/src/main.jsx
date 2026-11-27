import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { marked } from 'marked'
import DOMPurify from 'dompurify'
import { QgProvider, AppMain, AppShell, AppSidebar, Button, NavigationItem, NavigationList, Notice, SidebarControls } from '@qg/ui/chakra'
import '@qg/ui/tokens.css'
import '@qg/ui/shell.css'
import '@qg/ui/settings.css'
import './style.css'

async function request(path, options) {
  const response = await fetch(path, options), data = await response.json()
  if (!response.ok) throw Error(data.error || 'Erreur de lecture.')
  return data
}
function FolderTree({ entries, root, folder = '', selected, onFile }) {
  return <div className="markdown-tree">{entries.map(item => {
    const path = folder ? `${folder}/${item.name}` : item.name
    return item.directory
      ? <Folder key={path} root={root} name={item.name} path={path} selected={selected} onFile={onFile} />
      : <NavigationItem key={path} label={item.name} aria-current={selected?.root === root && selected?.path === path} onClick={() => onFile(root, path, item.name)} />
  })}</div>
}
function Folder({ root, name, path, selected, onFile, onRemove, busy = false }) {
  const [expanded, setExpanded] = useState(false), [entries, setEntries] = useState(null), [loading, setLoading] = useState(false), [error, setError] = useState('')
  const toggle = async () => {
    if (expanded) { setExpanded(false); return }
    setExpanded(true)
    if (entries || loading) return
    setLoading(true); setError('')
    try { setEntries((await request(`/api/markdown/list?root=${encodeURIComponent(root)}&path=${encodeURIComponent(path)}`)).entries) }
    catch (e) { setError(e.message) } finally { setLoading(false) }
  }
  useEffect(() => { if (!path) toggle() }, [root, path])
  return <div>
    <div className="markdown-tree-row"><NavigationItem label={`${expanded ? '▾' : '▸'} ${name}`} title={path ? undefined : root} aria-expanded={expanded} onClick={toggle} />
      {onRemove && <button type="button" className="markdown-root-remove" aria-label={`Retirer ${root}`} title="Retirer ce dossier" disabled={busy} onClick={() => onRemove(root)}>−</button>}</div>
    {expanded && <div className="markdown-tree-children">
      {loading && <span className="markdown-tree-note">Chargement…</span>}
      {error && <span className="markdown-tree-note" role="status">{error} — referme et rouvre pour réessayer.</span>}
      {entries?.length === 0 && <span className="markdown-tree-note">Dossier vide</span>}
      {entries && <FolderTree entries={entries} root={root} folder={path} selected={selected} onFile={onFile} />}
    </div>}
  </div>
}
function Markdown() {
  const [roots, setRoots] = useState([]), [busy, setBusy] = useState(true)
  const [file, setFile] = useState(null), [error, setError] = useState('')
  const rootsRef = useRef([]), operation = useRef(false)
  const run = async action => { setError(''); try { await action() } catch (e) { setError(e.message) } }
  useEffect(() => { run(async () => { const data = await request('/api/markdown/settings'); rootsRef.current = data.roots; setRoots(data.roots) }).finally(() => setBusy(false)) }, [])
  const changeRoots = async update => {
    if (operation.current) return
    operation.current = true; setBusy(true); setError('')
    try {
      const next = update(rootsRef.current)
      const value = await request('/api/markdown/settings', { method:'PUT', headers:{ 'content-type':'application/json' }, body:JSON.stringify({ roots:next }) })
      rootsRef.current = value.roots; setRoots(value.roots)
      setFile(current => current && value.roots.includes(current.root) ? current : null)
    } catch (e) { setError(e.message) } finally { operation.current = false; setBusy(false) }
  }
  useEffect(() => {
    const receive = event => {
      if (event.source !== window.parent || event.data?.channel !== 'nexus-directory-result') return
      if (event.data.error) setError(event.data.error)
      else if (typeof event.data.path === 'string') changeRoots(current => [...current, event.data.path])
    }
    window.addEventListener('message', receive); return () => window.removeEventListener('message', receive)
  }, [])
  const open = (root, path, name) => run(async () => {
    const data = await request(`/api/markdown/file?root=${encodeURIComponent(root)}&path=${encodeURIComponent(path)}`)
    setFile({ root, path, name, content:data.content })
  })
  const html = file ? DOMPurify.sanitize(marked.parse(file.content), { FORBID_TAGS:['style', 'iframe'], FORBID_ATTR:['style'] }) : ''
  return <div className="markdown-app"><AppShell>
    <AppSidebar><SidebarControls><h2>Markdown</h2></SidebarControls>
      <NavigationList>
      <nav aria-label="Fichiers Markdown">{roots.map(root => <Folder key={root} root={root} name={root.split('/').filter(Boolean).at(-1) || '/'} path="" selected={file} onFile={open} onRemove={value => changeRoots(current => current.filter(item => item !== value))} busy={busy} />)}</nav>
      <Button className="markdown-add-root" type="button" aria-label="Ajouter un dossier" title="Ajouter un dossier" disabled={busy} onClick={() => window.parent.postMessage({ channel:'nexus-directory-picker' }, '*')}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg></Button>
      {error && <Notice>{error}</Notice>}
      </NavigationList>
    </AppSidebar>
    <AppMain className="markdown-main">{file ? <article className="markdown-content" dangerouslySetInnerHTML={{ __html:html }} /> : <p>{roots.length ? 'Choisis un fichier Markdown.' : 'Ajoute un dossier pour commencer.'}</p>}</AppMain>
  </AppShell></div>
}
createRoot(document.getElementById('root')).render(<QgProvider><Markdown /></QgProvider>)
