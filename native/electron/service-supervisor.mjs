import { randomUUID } from 'node:crypto'
// Own only the child created here; never discover or kill a process by port.
export function createServerSupervisor({ spawn, onChange = () => {}, startTimeout = 20_000, stopTimeout = 5000, reusePort = true } = {}) {
  let child = null, port = 0, pending = null, snapshot = { status: 'stopped', pid: null, port: null, startedAt: null, error: '' }
  const publish = patch => { snapshot = { ...snapshot, ...patch }; onChange({ ...snapshot }) }
  const running = proc => proc && Number.isInteger(proc.pid) && proc.exitCode === null && proc.signalCode === null
  const terminate = async proc => {
    if (!running(proc)) return
    await new Promise((resolve, reject) => {
      let forceTimer, failTimer
      const cleanup = () => { clearTimeout(forceTimer); clearTimeout(failTimer); proc.removeListener('exit', exited) }
      const exited = () => { cleanup(); resolve() }
      proc.once('exit', exited)
      forceTimer = setTimeout(() => { if (running(proc)) proc.kill('SIGKILL') }, stopTimeout)
      failTimer = setTimeout(() => { cleanup(); reject(new Error('Le serveur du QG ne s’est pas arrêté.')) }, stopTimeout + 2000)
      try { proc.kill('SIGTERM') } catch (error) { cleanup(); reject(error) }
    })
  }
  async function launch() {
    publish({ status: 'starting', error: '' })
    let proc
    try { proc = spawn(port) } catch (error) { publish({status:'error',error:error.message}); throw error }
    child = proc
    publish({ pid: proc.pid || null })
    return new Promise((resolve, reject) => {
      let ready = false, settled = false
      const cleanup = () => { clearTimeout(timer); proc.removeListener('message', message) }
      const fail = error => {
        if (settled) return
        settled = true; cleanup()
        publish({ status: 'error', error: error.message })
        terminate(proc).then(() => reject(error), () => reject(error))
      }
      const message = value => {
        if (!value || !Number.isInteger(value.port)) return
        if (value.port < 1 || value.port > 65535 || (reusePort && port && value.port !== port)) { fail(new Error('Port du serveur QG invalide.')); return }
        if (settled) return
        settled = true; ready = true; cleanup(); port = value.port
        publish({ status: 'running', pid: proc.pid, port, startedAt: new Date().toISOString(), error: '' })
        resolve(`http://127.0.0.1:${port}`)
      }
      const timer = setTimeout(() => fail(new Error('Le serveur du QG ne répond pas au démarrage.')), startTimeout)
      proc.on('message', message)
      proc.on('error', error => {
        if (!ready) fail(error)
        else if (child === proc) publish({status:'error',error:error.message})
      })
      proc.once('exit', () => {
        cleanup()
        if (child === proc) publish({ status: 'stopped', pid: null, error: ready ? '' : snapshot.error || 'Le serveur s’est arrêté avant son démarrage.' })
        if (!settled) { settled = true; reject(new Error(snapshot.error || 'Le serveur du QG s’est arrêté.')) }
      })
    })
  }
  function operation(action) {
    if (!pending) pending = action().finally(() => { pending = null })
    return pending
  }
  return {
    state: () => ({...snapshot}),
    idle: () => pending ? pending.catch(() => {}) : Promise.resolve(),
    lifecycle: (action, value) => {
      const proc = child
      if (!running(proc) || !proc.connected) return Promise.resolve(null)
      return new Promise((resolve, reject) => {
        const id = randomUUID()
        const cleanup = () => { clearTimeout(timer); proc.removeListener('message', receive); proc.removeListener('exit', exited) }
        const receive = message => { if (message?.type !== 'addon-lifecycle-result' || message.id !== id) return; cleanup(); message.error ? reject(new Error(message.error)) : resolve(message.value) }
        const exited = () => { cleanup(); reject(new Error('Le service s’est arrêté pendant sa relance.')) }
        const timer = setTimeout(() => { cleanup(); reject(new Error('La préparation de la relance a expiré.')) }, 120_000)
        proc.on('message', receive); proc.once('exit', exited)
        proc.send({ type: 'addon-lifecycle', id, action, value }, error => { if (error) { cleanup(); reject(error) } })
      })
    },
    start: () => operation(async () => running(child) && snapshot.status === 'running' ? `http://127.0.0.1:${port}` : (await terminate(child), launch())),
    restart: () => operation(async () => { publish({status:'restarting',error:''}); await terminate(child); return launch() }),
    stop: () => operation(async () => { await terminate(child) }),
  }
}
