import { get, post } from '@qg/http/client'

// ---------- module Veille ----------
export const api = {
  settings: () => get('/api/veille/settings'),
  repositories: () => get('/api/veille/repositories'),
  branches: repo => get(`/api/veille/branches?repo=${encodeURIComponent(repo)}`),
  saveSettings: value => post('/api/veille/settings', value, 'PUT'),
  login: token => post('/api/veille/login', { token }),
  logout: () => post('/api/veille/logout', {}),
  listPrs: (force, options) => get(`/api/veille/prs${force ? '?force=1' : ''}`, options),
  updateBranches: (prs) => post('/api/veille/pr-update-branches', { prs }),
  toggleDraft: (repo, number, draft) => post('/api/veille/pr-draft', { repo, number, draft }),
  relaunchChecks: (repo, number) => post('/api/veille/pr-relaunch', { repo, number }),
  listRuns: (repo, branch, force, options) => get(`/api/veille/runs?repo=${encodeURIComponent(repo)}&branch=${encodeURIComponent(branch)}${force ? '&force=1' : ''}`, options),
  readGraph: (repo, run, attempt, force, options) => get(`/api/veille/graph?repo=${encodeURIComponent(repo)}&run=${encodeURIComponent(run)}${attempt != null ? `&attempt=${encodeURIComponent(attempt)}` : ''}${force ? '&force=1' : ''}`, options),
  readLogs: (repo, job, options) => get(`/api/veille/logs?repo=${encodeURIComponent(repo)}&job=${encodeURIComponent(job)}`, options),
  listJobs: (repo, run, force, options) => get(`/api/veille/jobs?repo=${encodeURIComponent(repo)}&run=${encodeURIComponent(run)}${force ? '&force=1' : ''}`, options),
}
