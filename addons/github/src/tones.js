const STATES = {
  failure: 'bad',
  timed_out: 'bad',
  startup_failure: 'bad',
  stale: 'bad',
  error: 'bad',
  action_required: 'waiting',
  waiting: 'waiting',
  pending: 'waiting',
  queued: 'waiting',
  requested: 'waiting',
  in_progress: 'waiting',
  cancelled: 'waiting',
  success: 'ok',
  neutral: 'ok',
  skipped: 'skipped',
}

export function toneOf(state) {
  if (state == null) return 'neutral'
  const name = state.toLowerCase()
  if (Object.hasOwn(STATES, name)) return STATES[name]
  return 'neutral'
}

export function chipOf(state) {
  const tone = toneOf(state)
  if (tone === 'ok' || tone === 'skipped') return 'chip-ok'
  if (tone === 'bad') return 'chip-bad'
  if (tone === 'waiting') return 'chip-warn'
  return ''
}
