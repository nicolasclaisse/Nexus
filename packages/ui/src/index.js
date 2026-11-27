export const TONES = ['ok', 'bad', 'warn', 'neutral']

export function chipOf(tone) {
  if (tone === 'ok') return 'chip-ok'
  if (tone === 'bad') return 'chip-bad'
  if (tone === 'warn') return 'chip-warn'
  return ''
}

export function shortDate(iso) {
  return new Date(iso).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })
}

export function duration(fromIso, toIso) {
  const ms = (toIso ? Date.parse(toIso) : Date.now()) - Date.parse(fromIso)
  const s = Math.max(0, Math.round(ms / 1000))
  if (s < 60) return `${s}s`
  const m = Math.floor(s / 60)
  return s % 60 ? `${m}m ${s % 60}s` : `${m}m`
}
