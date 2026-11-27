/** Independent read lanes: replacing a selection cancels its obsolete response. */
export class ReadRequests {
  #controllers = new Map()
  #closed = false
  open() { this.#closed = false }
  start(key = 'view') {
    this.cancel(key)
    const controller = new AbortController()
    if (this.#closed) controller.abort()
    else this.#controllers.set(key, controller)
    return {
      signal: controller.signal,
      current: () => !controller.signal.aborted && this.#controllers.get(key) === controller,
      finish: () => { if (this.#controllers.get(key) === controller) this.#controllers.delete(key) },
    }
  }
  cancel(key = 'view') {
    this.#controllers.get(key)?.abort()
    this.#controllers.delete(key)
  }
  clear() {
    for (const controller of this.#controllers.values()) controller.abort()
    this.#controllers.clear()
  }
  close() { this.#closed = true; this.clear() }
}
