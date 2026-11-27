import { useEffect, useRef, useState } from 'react'
import { ORDER_KEY, normalizeOrder, moveApp } from './rail-order.js'

export default function useAppOrder(ids) {
  const [order, setOrder] = useState(() => {
    try { return normalizeOrder(JSON.parse(localStorage.getItem(ORDER_KEY)), ids) }
    catch { return ids }
  })
  const current = useRef(order)
  const version = useRef(0)
  const pending = useRef(false)
  const wake = useRef(() => {})

  useEffect(() => {
    let stopped = false, running = false, controller
    const apply = next => {
      current.current = next
      setOrder(previous => previous.join(',') === next.join(',') ? previous : next)
      try { localStorage.setItem(ORDER_KEY, JSON.stringify(next)) }
      catch { /* The server still persists the shared order when local storage is unavailable. */ }
    }
    if (!ids.length) { current.current = []; setOrder([]); return () => { stopped = true } }
    apply(normalizeOrder(current.current, ids))
    const sync = async () => {
      if (stopped || running) return
      running = true
      const sentVersion = version.current
      const method = pending.current ? 'PUT' : 'POST'
      controller = new AbortController()
      const timeout = setTimeout(() => controller.abort(), 5000)
      try {
        const response = await fetch('/api/app-order', {
          method, signal: controller.signal, cache: 'no-store',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ order: current.current }),
        })
        if (!response.ok) throw new Error('synchronisation indisponible')
        const data = await response.json()
        if (!Array.isArray(data.order)) throw new Error('ordre invalide')
        if (stopped) return
        // An in-flight read/write must not undo a move made while it was running.
        if (sentVersion === version.current) {
          pending.current = false
          apply(normalizeOrder(data.order, ids))
        }
      } catch { /* Keep local moves; the next move or page opening will synchronize again. */ }
      finally {
        clearTimeout(timeout)
        running = false
        // Only send again if a new move occurred during the request.
        if (!stopped && sentVersion !== version.current) sync()
      }
    }
    wake.current = sync
    sync()
    return () => {
      stopped = true
      controller?.abort()
    }
  }, [ids])

  const reorder = (source, target, after) => {
    const next = moveApp(current.current, source, target, after)
    if (next === current.current) return
    current.current = next
    version.current += 1
    pending.current = true
    setOrder(next)
    try { localStorage.setItem(ORDER_KEY, JSON.stringify(next)) }
    catch { /* Reordering still works for this session. */ }
    wake.current()
  }
  return [order, reorder]
}
