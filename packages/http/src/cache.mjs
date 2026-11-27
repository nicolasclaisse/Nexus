/** Cache LRU borné en nombre d'entrées et en octets JSON, sans timer de maintenance. */
export class BoundedCache {
  #entries = new Map()
  #bytes = 0

  constructor({ maxEntries = 100, maxBytes = 32 * 1024 * 1024, ttl = 60_000, now = Date.now } = {}) {
    Object.assign(this, { maxEntries, maxBytes, ttl, now })
  }

  get size() { return this.#entries.size }
  get bytes() { return this.#bytes }
  keys() { return this.#entries.keys() }

  delete(key) {
    const entry = this.#entries.get(key)
    if (!entry) return false
    this.#bytes -= entry.bytes
    return this.#entries.delete(key)
  }

  has(key) { return this.get(key) !== undefined }

  get(key) {
    const entry = this.#entries.get(key)
    if (!entry) return undefined
    if (entry.expires <= this.now()) { this.delete(key); return undefined }
    this.#entries.delete(key)
    this.#entries.set(key, entry)
    return entry.value
  }

  set(key, value) {
    this.delete(key)
    const now = this.now()
    for (const [id, entry] of this.#entries) {
      if (entry.expires <= now) this.delete(id)
    }
    const bytes = Buffer.byteLength(JSON.stringify(value) ?? '') + Buffer.byteLength(String(key))
    if (bytes > this.maxBytes || this.maxEntries < 1) return this
    while (this.size && (this.size >= this.maxEntries || this.#bytes + bytes > this.maxBytes)) {
      this.delete(this.#entries.keys().next().value)
    }
    this.#entries.set(key, { value, bytes, expires: now + this.ttl })
    this.#bytes += bytes
    return this
  }
}
