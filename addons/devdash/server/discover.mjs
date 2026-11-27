import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
const exec = promisify(execFile)
export const QG_ROOT = process.env.QG_WORKSPACE_ROOT ? resolve(process.env.QG_WORKSPACE_ROOT) : resolve(dirname(fileURLToPath(import.meta.url)), '../../..')

export function parseListeners(output) {
  const listeners = new Map()
  let pid, command
  for (const line of output.split('\n')) {
    if (line.startsWith('p')) { pid = Number(line.slice(1)); command = '' }
    else if (line.startsWith('c')) command = line.slice(1)
    else if (line.startsWith('n') && /node/i.test(command)) {
      const port = Number(line.match(/:(\d+)$/)?.[1])
      if (Number.isSafeInteger(pid) && pid > 0 && port > 0 && port <= 65535) {
        if (!listeners.has(pid)) listeners.set(pid, new Set())
        listeners.get(pid).add(port)
      }
    }
  }
  return listeners
}

export function devdashPids(output) {
  return new Set(output.split('\n').flatMap(line => {
    const match = line.match(/^\s*(\d+)\s+(.+)$/)
    if (!match) return []
    // Match the CLI/server path, not arbitrary apps containing the word DevDash.
    const command = match[2]
    return /(?:^|\s)(?:\S*\/)?devdash(?:\.js)?(?:\s|$)/.test(command)
      || /\/devdash\/dist\/server\.js(?:\s|$)/.test(command) ? [Number(match[1])] : []
  }))
}

export function isDevDashConfig(config) {
  return config && typeof config.name === 'string' && Array.isArray(config.groups)
    && typeof config.hasS3 === 'boolean' && config.serviceGroups && typeof config.serviceGroups === 'object'
}

async function readJson(url) {
  const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(1500) })
  if (!response.ok) throw new Error('Instance indisponible')
  // Do not consume unbounded responses from a port that has been reused.
  const reader = response.body.getReader()
  const chunks = []; let size = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.length
      if (size > 2_000_000) throw new Error('Réponse trop grande')
      chunks.push(value)
    }
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } finally { await reader.cancel().catch(() => {}) }
}

export function projectForCommand(command, projects) {
  // Compare known absolute paths; never infer project identity from a port or a label.
  return projects.find(project => command.trimEnd().endsWith(` ${project.root}`)
    || command.trimEnd().endsWith(` ${project.root}/`))?.id ?? null
}

export async function discoverInstances({ projects = [] } = {}) {
  let output
  try { ({ stdout: output } = await exec('lsof', ['-nP', '-iTCP', '-sTCP:LISTEN', '-Fpcn'], { timeout: 5000, maxBuffer: 1_000_000 })) }
  catch (error) {
    if (error.code === 1 && !error.stderr) return []
    throw new Error('Impossible de lire les ports locaux (lsof).')
  }
  const listeners = parseListeners(output)
  if (!listeners.size) return []
  let commands
  try { ({ stdout: commands } = await exec('ps', ['-ww', '-p', [...listeners.keys()].join(','), '-o', 'pid=,command='], { timeout: 5000, maxBuffer: 1_000_000 })) }
  catch { throw new Error('Impossible d’identifier les instances locales (ps).') }
  const pids = devdashPids(commands)
  const projectIds = new Map(commands.split('\n').flatMap(line => {
    const match = line.match(/^\s*(\d+)\s+(.+)$/)
    return match ? [[Number(match[1]), projectForCommand(match[2], projects)]] : []
  }))
  const excludedPids = new Set(commands.split('\n').flatMap(line => {
    const match = line.match(/^\s*(\d+)\s+(.+)$/)
    return match && projectForCommand(match[2], [{ id: 'qg', root: QG_ROOT }]) ? [Number(match[1])] : []
  }))
  const candidates = [...listeners].filter(([pid]) => pids.has(pid) && !excludedPids.has(pid)).flatMap(([pid, ports]) => [...ports].map(port => ({ pid, port }))).slice(0, 64)
  const instances = []
  // Only probe verified DevDash processes, on loopback; no supplied URL/proxy endpoint.
  for (let i = 0; i < candidates.length; i += 8) {
    const batch = await Promise.all(candidates.slice(i, i + 8).map(async ({ pid, port }) => {
      const url = `http://localhost:${port}`
      try {
        const config = await readJson(`${url}/api/config`)
        if (!isDevDashConfig(config) || config.name === 'QG') return null
        const processes = await readJson(`${url}/api/processes`)
        if (!Array.isArray(processes.data)) return null
        return { id: `${pid}:${port}`, pid, port, url, name: config.name.slice(0, 120), projectId: projectIds.get(pid) ?? null,
          running: processes.data.filter(process => process.is_running === true).length, total: processes.data.length }
      } catch { return null } // A closing instance must not break discovery of the others.
    }))
    instances.push(...batch.filter(Boolean))
  }
  return instances.sort((a, b) => a.name.localeCompare(b.name, 'fr') || a.port - b.port)
}
