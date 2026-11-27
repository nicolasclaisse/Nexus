import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { setTimeout as wait } from 'node:timers/promises'
import { discoverInstances } from './discover.mjs'

const exec = promisify(execFile)
const failure = (status, message) => Object.assign(new Error(message), { status })

export function parseInstanceId(id) {
  if (typeof id !== 'string' || !/^[1-9]\d*:[1-9]\d*$/.test(id)) throw failure(400, 'Instance DevDash invalide.')
  const [pid, port] = id.split(':').map(Number)
  if (!Number.isSafeInteger(pid) || pid > 2147483647 || port > 65535) throw failure(400, 'Instance DevDash invalide.')
  return { pid, port }
}

async function processIdentity(pid) {
  try {
    const { stdout } = await exec('ps', ['-ww', '-p', String(pid), '-o', 'lstart=,command='], { timeout: 5000, maxBuffer: 100_000 })
    return stdout.trim() || null
  } catch (error) {
    if (error.code === 1 && !error.stdout?.trim()) return null
    throw failure(503, 'Impossible de vérifier le processus DevDash.')
  }
}

export function createStopper({ discover = discoverInstances, identity = processIdentity, signal = (pid, kind) => process.kill(pid, kind), timeout = 15_000 } = {}) {
  return async (instanceId, { projects = [] } = {}) => {
    const { pid, port } = parseInstanceId(instanceId)
    if (pid === process.pid) throw failure(409, 'Le QG ne peut pas s’arrêter lui-même.')
    const original = await identity(pid)
    const instance = (await discover({ projects })).find(instance => instance.id === instanceId && instance.pid === pid && instance.port === port)
    if (!original || !instance || instance.name === 'QG' || instance.projectId === 'qg') {
      throw failure(409, 'Cette instance DevDash n’est plus disponible. Actualise la liste.')
    }
    if (await identity(pid) !== original) throw failure(409, 'Le processus a changé. Aucun arrêt n’a été envoyé.')
    try { signal(pid, 'SIGTERM') }
    catch (error) {
      if (error.code !== 'ESRCH') throw failure(503, 'Impossible d’arrêter DevDash.')
    }
    // DevDash handles TERM by stopping its services, then exiting (8 s fallback).
    // Never force-kill an unrelated replacement process or report success before exit.
    const deadline = Date.now() + timeout
    while (Date.now() < deadline) {
      if (await identity(pid) !== original) return { stopped: instanceId, pid, port }
      await wait(250)
    }
    throw failure(504, 'DevDash met du temps à s’arrêter. Actualise pour vérifier son état.')
  }
}
