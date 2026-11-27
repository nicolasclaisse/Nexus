/** Shared display formatting; business-specific statuses/currencies stay in their apps. */
export const shortDate = value => new Date(value).toLocaleString('fr-FR', {
  day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit',
})

export function timeAgo(ms, now = Date.now()) {
  const days = Math.floor((now - ms) / 86_400_000)
  if (days === 0) return "aujourd'hui"
  if (days === 1) return 'hier'
  if (days < 30) return `${days} j`
  if (days < 365) return `${Math.floor(days / 30)} mois`
  const years = Math.floor(days / 365)
  return `${years} an${years > 1 ? 's' : ''}`
}
