import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { basename, dirname, join, relative } from 'node:path'
import { readdir, readFile, stat, realpath } from 'node:fs/promises'
import { QG_ROOT } from '../server/discover.mjs'
const exec = promisify(execFile)
const options = { timeout: 8000, maxBuffer: 4_000_000 }
const portNumber = value => Number.isInteger(value) && value > 0 && value < 65536
export const within = (root, path) => typeof path === 'string' && (path === root || (!relative(root, path).startsWith('..') && !relative(root, path).startsWith('/')))

export function parseListeners(output) {
  const rows = new Map(); let pid
  for (const line of output.split('\n')) {
    if (line.startsWith('p')) pid = Number(line.slice(1))
    else if (line.startsWith('n') && Number.isSafeInteger(pid) && pid > 1) {
      const port = Number(line.match(/:(\d+)$/)?.[1])
      if (portNumber(port)) rows.set(`${port}:${pid}`, { port, pid })
    }
  }
  return [...rows.values()]
}
export function parseProcesses(output) {
  const rows = new Map()
  for (const line of output.split('\n')) {
    const match = line.match(/^\s*(\d+)\s+(\d+)\s+(\d+)\s+([\d.]+)\s+(\w{3}\s+\w{3}\s+\d+\s+\d\d:\d\d:\d\d\s+\d{4})\s+(.+)$/)
    if (!match) continue
    const [, pid, ppid, rss, cpu, started, command] = match
    rows.set(Number(pid), { pid: Number(pid), ppid: Number(ppid), rssKiB: Number(rss), cpu: Number(cpu), started,
      command: basename(command), identity: `${started}:${command}` })
  }
  return rows
}
export function descendants(pid, processes) {
  const result = new Set([pid])
  for (let size = 0; size !== result.size;) {
    size = result.size
    for (const proc of processes.values()) if (result.has(proc.ppid)) result.add(proc.pid)
  }
  return result
}
export function ancestors(pid, processes) {
  const result = new Set()
  while (pid > 1 && !result.has(pid)) { result.add(pid); pid = processes.get(pid)?.ppid ?? 0 }
  return result
}
export async function readProjects(root = dirname(QG_ROOT)) {
  const entries = await readdir(root, { withFileTypes: true })
  const projects = []
  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    const path = join(root, entry.name), file = join(path, 'devdash.config.json')
    try {
      if ((await stat(file)).size > 1_000_000) continue
      const config = JSON.parse(await readFile(file, 'utf8'))
      if (typeof config.name !== 'string' || !Array.isArray(config.ports)) continue
      const ports = config.ports.slice(0, 512).filter(item => portNumber(item.port)).map(item => ({ port: item.port, label: String(item.label || item.port).slice(0, 120) }))
      if (portNumber(config.serverPort)) ports.push({ port: config.serverPort, label: 'DevDash', dashboard: true })
      projects.push({ id: entry.name, name: config.name.slice(0, 120), root: await realpath(path), ports })
    } catch { /* Not a readable DevDash project. */ }
  }
  return projects.sort((a,b) => Number(b.id === 'dev-launcher') - Number(a.id === 'dev-launcher') || a.id.localeCompare(b.id, 'fr', { numeric: true }))
}
export async function readSystem() {
  const [listenersResult, processesResult] = await Promise.all([
    exec('lsof', ['-nP', '-iTCP', '-sTCP:LISTEN', '-Fpn'], options).catch(error => {
      if (error.code === 1 && !error.stderr) return { stdout: '' }
      throw new Error('Impossible de lire les ports en écoute (lsof).')
    }),
    exec('ps', ['-axo', 'pid=,ppid=,rss=,%cpu=,lstart=,comm='], { ...options, env: { ...process.env, LC_ALL: 'C' } }),
  ])
  const listeners = parseListeners(listenersResult.stdout), processes = parseProcesses(processesResult.stdout), cwd = new Map()
  if (listeners.length) {
    const pids = [...new Set(listeners.map(row => row.pid))]
    const result = await exec('lsof', ['-a', '-p', pids.join(','), '-d', 'cwd', '-Fpn'], options).catch(error => {
      if (error.code === 1 && !error.stderr) return { stdout: '' }
      throw new Error('Impossible de rattacher les processus à leurs projets (lsof).')
    })
    let pid
    for (const line of result.stdout.split('\n')) {
      if (line.startsWith('p')) pid = Number(line.slice(1))
      else if (line.startsWith('n')) cwd.set(pid, line.slice(1))
    }
  }
  return { listeners, processes, cwd }
}
