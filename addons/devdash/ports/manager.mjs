import { randomUUID } from 'node:crypto'
import { setTimeout as wait } from 'node:timers/promises'
import { QG_ROOT } from '../server/discover.mjs'
import { ancestors, descendants, readProjects, readSystem, within } from './system.mjs'
const failure = (status, message) => Object.assign(new Error(message), { status })

export function createPortsManager({ projects = readProjects, system = readSystem, signal = (pid, kind) => process.kill(pid, kind), ownPid = process.pid, timeout = 2000, pause = wait } = {}) {
  const tickets = new Map(), stopping = new Set()
  let pending
  function protection(pid, snapshot, known) {
    const parents = ancestors(ownPid, snapshot.processes)
    const qgMain = [...parents].find(id => snapshot.processes.get(id)?.command === 'Electron')
    if (pid <= 1 || parents.has(pid) || descendants(qgMain ?? ownPid, snapshot.processes).has(pid)
      || within(QG_ROOT, snapshot.cwd.get(pid))) return 'Processus du QG protégé'
    if (known.some(item => item.dashboard)) return 'Arrêter ce tableau de bord depuis l’app DevDash'
    return null
  }
  function eligible(snapshot, configured) {
    const roots = new Map()
    for (const [pid, cwd] of snapshot.cwd) {
      const project = configured.find(project => within(project.root, cwd))
      if (project) roots.set(pid, project.id)
    }
    return { projectOf: pid => [...ancestors(pid, snapshot.processes)].map(id => roots.get(id)).find(Boolean) }
  }
  async function collect() {
    const [configured, snapshot] = await Promise.all([projects(), system()])
    const known = new Map()
    for (const project of configured) for (const item of project.ports) {
      if (!known.has(item.port)) known.set(item.port, [])
      known.get(item.port).push({ ...item, project: project.id })
    }
    const { projectOf } = eligible(snapshot, configured), rows = [], occupied = new Set(), now = Date.now()
    for (const [ticket, value] of tickets) if (now - value.at > 600_000) tickets.delete(ticket)
    for (const listener of snapshot.listeners) {
      const proc = snapshot.processes.get(listener.pid)
      if (!proc || (!known.has(listener.port) && !projectOf(listener.pid))) continue
      occupied.add(listener.port)
      const declarations = known.get(listener.port) || []
      const projectIds = [...new Set(declarations.map(item => item.project))]
      const actualProject = projectOf(proc.pid)
      if (actualProject && !projectIds.includes(actualProject)) projectIds.push(actualProject)
      const protectedReason = protection(proc.pid, snapshot, declarations)
      const token = protectedReason ? null : randomUUID()
      if (token) tickets.set(token, { at: now, port: listener.port, pid: proc.pid, identity: proc.identity })
      const tree = descendants(proc.pid, snapshot.processes)
      const treeProcs = [...tree].map(pid => snapshot.processes.get(pid)).filter(Boolean)
      rows.push({ id: `${listener.port}:${proc.pid}`, port: listener.port, active: true, pid: proc.pid, command: proc.command,
        labels: [...new Set(declarations.map(item => item.label))], projects: projectIds, actualProject: actualProject || null,
        rssKiB: proc.rssKiB, cpu: proc.cpu, treeRssKiB: treeProcs.reduce((sum, p) => sum + p.rssKiB, 0), childCount: tree.size - 1,
        otherPorts: [...new Set(snapshot.listeners.filter(item => tree.has(item.pid)).map(item => item.port))].sort((a,b) => a-b),
        protectedReason, token })
    }
    for (const [port, declarations] of known) if (!occupied.has(port)) rows.push({ id: `${port}:free`, port, active: false,
      labels: [...new Set(declarations.map(item => item.label))], projects: [...new Set(declarations.map(item => item.project))] })
    while (tickets.size > 2000) tickets.delete(tickets.keys().next().value)
    return { at: new Date(now).toISOString(), projects: configured.map(({id,name}) => ({id,name})), rows: rows.sort((a,b) => a.port-b.port || (a.pid||0)-(b.pid||0)) }
  }
  const list = () => {
    if (!pending) pending = collect().finally(() => { pending = null })
    return pending
  }
  async function stop(token, force = false) {
    const ticket = tickets.get(token)
    if (!ticket || Date.now() - ticket.at > 600_000) throw failure(409, 'La sélection a expiré. Actualise les ports.')
    if (stopping.has(ticket.pid)) throw failure(409, 'Un arrêt est déjà en cours pour ce processus.')
    stopping.add(ticket.pid)
    try {
      const [configured, snapshot] = await Promise.all([projects(), system()])
      const current = snapshot.processes.get(ticket.pid)
      if (!current || current.identity !== ticket.identity || !snapshot.listeners.some(row => row.pid === ticket.pid && row.port === ticket.port)) {
        tickets.delete(token)
        throw failure(409, 'Le processus ou le port a changé. Actualise avant de réessayer.')
      }
      const declarations = configured.flatMap(p => p.ports.filter(row => row.port === ticket.port))
      if (!declarations.length && !eligible(snapshot, configured).projectOf(ticket.pid)) throw failure(409, 'Ce processus ne fait plus partie des projets DevDash.')
      const tree = [...descendants(ticket.pid, snapshot.processes)].map(pid => snapshot.processes.get(pid)).filter(Boolean)
      if (tree.some(proc => protection(proc.pid, snapshot, proc.pid === ticket.pid ? declarations : []))) throw failure(409, 'Ce processus contient un service protégé du QG ou un tableau de bord DevDash.')
      // Recheck start identities immediately before signaling, never trust a browser PID.
      const fresh = await system()
      if (fresh.processes.get(ticket.pid)?.identity !== ticket.identity || !fresh.listeners.some(row => row.pid === ticket.pid && row.port === ticket.port)) throw failure(409, 'Le processus a changé. Aucun arrêt envoyé.')
      for (const proc of tree) {
        if (fresh.processes.get(proc.pid)?.identity !== proc.identity) continue
        try { signal(proc.pid, force ? 'SIGKILL' : 'SIGTERM') }
        catch (error) { if (error.code !== 'ESRCH') throw failure(503, 'Arrêt refusé par macOS. Aucun privilège supplémentaire n’a été demandé.') }
      }
      const deadline = Date.now() + timeout
      do {
        await pause(200)
        const after = await system()
        const alive = tree.filter(proc => after.processes.get(proc.pid)?.identity === proc.identity)
        if (!alive.length) { tickets.delete(token); return { stopped: true, pid: ticket.pid } }
      } while (Date.now() < deadline)
      return { stopped: false, pid: ticket.pid, message: 'Le processus tourne encore. Tu peux actualiser ou confirmer un arrêt forcé.' }
    } finally { stopping.delete(ticket.pid) }
  }
  return { list, stop }
}
