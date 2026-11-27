import { createStopper, parseInstanceId } from './stop.mjs'
import { spawn } from 'node:child_process'
import { access, mkdir, open, readFile, readdir, stat } from 'node:fs/promises'
import { constants } from 'node:fs'
import { connect } from 'node:net'
import { dirname, join, resolve } from 'node:path'
import { discoverInstances, QG_ROOT } from './discover.mjs'

const qgRoot = QG_ROOT
const wait = (ms) => new Promise(resolve => setTimeout(resolve, ms))
const failure = (status, message) => Object.assign(new Error(message), { status })
const pendingStarts = new Set()
let shuttingDown = false

export async function prepareShutdown() {
  shuttingDown = true
  await Promise.allSettled([...pendingStarts])
}

async function isFile(path) {
  try { return (await stat(path)).isFile() } catch { return false }
}

async function findCommand() {
  for (const directory of [...(process.env.PATH ?? '').split(':'), '/opt/homebrew/bin', '/usr/local/bin']) {
    if (!directory) continue
    const command = join(directory, 'devdash')
    try { await access(command, constants.X_OK); return command } catch {}
  }
  throw failure(503, 'La commande devdash est introuvable. Installe DevDash avant de lancer un projet.')
}

function canConnect(port, host) {
  return new Promise(resolve => {
    const socket = connect({ port, host })
    const finish = (inUse) => { socket.destroy(); resolve(inUse) }
    socket.once('connect', () => finish(true))
    socket.once('error', () => finish(false))
    socket.setTimeout(500, () => finish(true))
  })
}

export function createLauncher({ projectsRoot = dirname(qgRoot), logsDir = join(process.env.QG_STATE_ROOT || qgRoot, 'logs/devdash'), command, timeout = 30_000 } = {}) {
  const pending = new Map()
  const stopInstance = createStopper()

  async function listProjects() {
    const entries = await readdir(projectsRoot, { withFileTypes: true })
    const projects = await Promise.all(entries.filter(entry => entry.isDirectory() && /^[a-zA-Z0-9][\w.-]*$/.test(entry.name)).map(async entry => {
      const root = join(projectsRoot, entry.name)
      if (resolve(root) === qgRoot) return null
      try {
        const configPath = join(root, 'devdash.config.json')
        if ((await stat(configPath)).size > 1_000_000) return null
        const config = JSON.parse(await readFile(configPath, 'utf8'))
        if (typeof config.name !== 'string' || config.name === 'QG' || !Number.isInteger(config.serverPort) || config.serverPort < 1 || config.serverPort > 65535
          || !(await isFile(join(root, 'processes.nix')) || await isFile(join(root, 'processes.json')))) return null
        return { id: entry.name, name: config.name.slice(0, 120), port: config.serverPort, root }
      } catch { return null }
    }))
    return projects.filter(Boolean).sort((a, b) =>
      Number(b.id === 'dev-launcher') - Number(a.id === 'dev-launcher')
      || a.name.localeCompare(b.name, 'fr', { numeric: true }) || a.id.localeCompare(b.id, 'fr'))
  }

  async function launch(project, projects) {
    const instances = await discoverInstances({ projects })
    const existing = instances.find(instance => instance.projectId === project.id)
    if (existing) return { instance: existing, reused: true }
    if ((await Promise.all([canConnect(project.port, '127.0.0.1'), canConnect(project.port, '::1')])).some(Boolean)) {
      throw failure(409, `Le port ${project.port} est déjà occupé. Aucun processus n’a été arrêté.`)
    }
    const executable = command ?? await findCommand()
    await mkdir(logsDir, { recursive: true })
    const logPath = join(logsDir, `${project.id}.log`)
    const log = await open(logPath, 'a', 0o600)
    let child, spawnError
    try {
      child = spawn(executable, [project.root], {
        cwd: project.root,
        detached: true,
        stdio: ['ignore', log.fd, log.fd],
        env: { ...process.env, PATH: [...new Set([...(process.env.PATH || '').split(':').filter(Boolean), '/opt/homebrew/bin', '/opt/homebrew/sbin', '/usr/local/bin', '/usr/local/sbin'])].join(':'), DEVDASH_PROJECT: project.root, SERVER_PORT: String(project.port) },
      })
      child.on('error', error => { spawnError = error })
      child.unref()
    } finally { await log.close() }
    try {
      const deadline = Date.now() + timeout
      while (Date.now() < deadline) {
        if (spawnError || child.exitCode !== null || child.signalCode !== null) {
          throw failure(503, `DevDash n’a pas pu démarrer pour ${project.id}. Consulte ${logPath}.`)
        }
        const found = (await discoverInstances({ projects })).find(instance => instance.pid === child.pid && instance.projectId === project.id && instance.port === project.port)
        if (found) return { instance: found, reused: false }
        await wait(750)
      }
      throw failure(504, `DevDash ne répond pas après ${Math.round(timeout / 1000)} s. Consulte ${logPath}.`)
    } catch (error) {
      // Only terminate the child created by this request, never an existing instance.
      if (child.pid && child.exitCode === null && child.signalCode === null) child.kill('SIGTERM')
      throw error
    }
  }

  async function start(projectId) {
    if (shuttingDown) throw failure(503, 'DevDash est en cours de fermeture.')
    const projects = await listProjects()
    if (shuttingDown) throw failure(503, 'DevDash est en cours de fermeture.')
    const project = projects.find(project => project.id === projectId)
    if (!project) throw failure(404, 'Projet DevDash inconnu.')
    // Coalesce double-clicks and requests from different QG tabs.
    if (!pending.has(project.port)) {
      const task = launch(project, projects).finally(() => { pending.delete(project.port); pendingStarts.delete(task) })
      pendingStarts.add(task)
      pending.set(project.port, { kind: 'start', projectId, task })
    }
    const running = pending.get(project.port)
    if (running.kind !== 'start' || running.projectId !== projectId) throw failure(409, 'Un autre projet utilise déjà ce port pour son démarrage.')
    return running.task
  }

  async function stop(instanceId) {
    const { port } = parseInstanceId(instanceId)
    const running = pending.get(port)
    if (running) {
      if (running.kind === 'stop' && running.instanceId === instanceId) return running.task
      throw failure(409, 'Une autre opération DevDash est en cours sur ce port.')
    }
    const task = Promise.resolve().then(async () => stopInstance(instanceId, { projects: await listProjects() }))
      .finally(() => pending.delete(port))
    pending.set(port, { kind: 'stop', instanceId, task })
    return task
  }

  return { listProjects, start, stop }
}
