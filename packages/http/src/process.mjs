import { spawn } from 'node:child_process'

/** Own an isolated process group so cancellation also stops npx/tsx descendants. */
export function runProcess(command, args, { cwd, env, input, signal, timeout = 60_000, maxBytes = 8 * 1024 * 1024 } = {}) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) { reject(signal.reason ?? new DOMException('Opération annulée', 'AbortError')); return }
    const grouped = process.platform !== 'win32'
    const child = spawn(command, args, { cwd, env, detached: grouped, stdio: ['pipe', 'pipe', 'pipe'] })
    const output = [], errors = []
    let bytes = 0, settled = false, timer
    const kill = kind => {
      try { if (grouped && child.pid) process.kill(-child.pid, kind); else child.kill(kind) }
      catch (error) { if (error.code !== 'ESRCH') child.kill(kind) }
    }
    const finish = (error, value) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      signal?.removeEventListener('abort', abort)
      child.stdout.destroy()
      child.stderr.destroy()
      child.stdin.destroy()
      output.length = errors.length = 0
      if (error) reject(error)
      else resolve(value)
    }
    const stop = error => {
      if (settled) return
      kill('SIGTERM')
      // Do not cancel escalation when the wrapper exits: descendants may still be alive.
      const escalation = setTimeout(() => kill('SIGKILL'), 250)
      escalation.unref()
      finish(error)
    }
    const abort = () => stop(signal.reason ?? new DOMException('Opération annulée', 'AbortError'))
    const collect = chunks => buffer => {
      if (settled) return
      bytes += buffer.length
      if (bytes > maxBytes) { stop(new Error('Sortie du rendu trop volumineuse')); return }
      chunks.push(buffer)
    }
    child.stdout.on('data', collect(output))
    child.stderr.on('data', collect(errors))
    child.once('error', error => stop(error))
    child.stdin.on('error', error => { if (error.code !== 'EPIPE') stop(error) })
    child.once('close', (code, terminationSignal) => {
      if (settled) return
      const stdout = Buffer.concat(output).toString('utf8')
      const stderr = Buffer.concat(errors).toString('utf8')
      if (code !== 0) {
        const error = new Error(`Sonde arrêtée (${terminationSignal ?? code})`)
        error.stderr = stderr
        stop(error)
      } else finish(null, { stdout, stderr })
    })
    timer = setTimeout(() => stop(new Error(`Rendu interrompu au bout de ${timeout / 1000} s`)), timeout)
    signal?.addEventListener('abort', abort, { once: true })
    if (signal?.aborted) abort()
    else child.stdin.end(input)
  })
}
