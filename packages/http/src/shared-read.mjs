/** Coalesce a costly read; cancel its work only after its last reader leaves. */
export function createSharedRead() {
  const pending = new Map()
  return (key, produce, signal) => {
    if (signal?.aborted) return Promise.reject(signal.reason)
    let job = pending.get(key)
    if (!job) {
      const controller = new AbortController()
      job = { controller, readers: 0 }
      pending.set(key, job)
      job.promise = Promise.resolve().then(() => {
        controller.signal.throwIfAborted()
        return produce(controller.signal)
      }).finally(() => { if (pending.get(key) === job) pending.delete(key) })
    }
    job.readers += 1
    return new Promise((resolve, reject) => {
      let done = false
      const finish = (error, value) => {
        if (done) return
        done = true
        signal?.removeEventListener('abort', abort)
        job.readers -= 1
        if (error) reject(error)
        else resolve(value)
      }
      const abort = () => {
        finish(signal.reason)
        if (!job.readers) {
          if (pending.get(key) === job) pending.delete(key)
          job.controller.abort()
        }
      }
      signal?.addEventListener('abort', abort, { once: true })
      job.promise.then(value => finish(null, value), error => finish(error))
      if (signal?.aborted) abort()
    })
  }
}
