export const ORDER_KEY = 'qg.apps.order.v1'

// Unknown/duplicate IDs are discarded; newly added apps remain available.
export function normalizeOrder(saved, ids) {
  const known = new Set(ids)
  const ordered = Array.isArray(saved) ? saved.filter(id => known.has(id)) : []
  return [...new Set([...ordered, ...ids])]
}

export function moveApp(order, source, target, after = false) {
  if (source === target || !order.includes(source) || !order.includes(target)) return order
  const next = order.filter(id => id !== source)
  next.splice(next.indexOf(target) + Number(after), 0, source)
  return next
}
