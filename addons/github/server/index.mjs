import { BoundedCache } from '@qg/http/cache'
import { readJsonBody } from '@qg/http/server'
import { execFile, spawn } from 'node:child_process'
import { promisify } from 'node:util'
import { parse as parseYaml } from 'yaml'
import { updateBranches, validateUpdates } from './update-branch.mjs'
import { readSettings, saveSettings } from './settings.mjs'

const execute = promisify(execFile)
const commandEnv = { ...process.env, PATH: [process.env.PATH || '', '/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin'].join(':') }
const CACHE_MS = 60_000

let REPOS = []
let MY_ACCOUNTS = []
const isMine = (author) => MY_ACCOUNTS.some((account) => account.toLowerCase() === (author ?? '').toLowerCase())

const cache = new BoundedCache({ ttl: CACHE_MS })
let updatingBranches = false

async function serveCached(key, produce, force = false) {
  const found = cache.get(key)
  if (!force && found && Date.now() - found.at < CACHE_MS) return found.value
  const value = await produce()
  cache.set(key, { at: Date.now(), value })
  return value
}

async function gh(args) {
  const { stdout } = await execute('gh', args, { timeout: 45_000, maxBuffer: 16 * 1024 * 1024, env: commandEnv })
  return JSON.parse(stdout)
}

const FIELDS = 'number,title,author,isDraft,headRefName,baseRefName,updatedAt,url,statusCheckRollup'

function summarizeJobs(rollup) {
  const latest = new Map()
  for (const check of rollup ?? []) {
    const name = 'context' in check ? check.context : check.name
    const at = Date.parse(check.completedAt ?? check.startedAt ?? 0) || 0
    const kept = latest.get(name)
    if (!kept || at >= kept.at) latest.set(name, { at, check })
  }

  const jobs = [...latest.values()].map(({ check }) => ({
    name: 'context' in check ? check.context : check.name,
    state: (check.conclusion != null && check.conclusion !== '' ? check.conclusion : check.state != null ? check.state : check.status).toUpperCase(),
  }))
  const byState = (states) => jobs.filter((job) => states.includes(job.state))
  return {
    total: jobs.length,
    passed: byState(['SUCCESS', 'NEUTRAL', 'SKIPPED']).length,
    failed: byState(['FAILURE', 'TIMED_OUT', 'STARTUP_FAILURE', 'STALE', 'ERROR']),
    skipped: byState(['SKIPPED']),
    running: byState(['PENDING', 'IN_PROGRESS', 'QUEUED', 'WAITING', 'REQUESTED', 'ACTION_REQUIRED', 'CANCELLED']).length,
  }
}

async function prsOf(repo) {
  const raw = await gh(['pr', 'list', '--repo', repo.repo, '--state', 'open', '--limit', '200', '--json', FIELDS])
  const prs = raw.map((pr) => {
    const jobs = summarizeJobs(pr.statusCheckRollup)
    return {
      mine: isMine(pr.author?.login),
      number: pr.number,
      title: pr.title,
      author: pr.author?.login ?? null,
      draft: pr.isDraft,
      branch: pr.headRefName,
      target: pr.baseRefName,
      updatedAt: pr.updatedAt,
      url: pr.url,
      jobs,
      blindSpot: pr.isDraft ? 'brouillon' : jobs.skipped.length ? 'tâches sautées' : null,
    }
  })

  return prs.sort((a, b) => {
    if (a.mine !== b.mine) return a.mine ? -1 : 1
    return new Date(b.updatedAt) - new Date(a.updatedAt)
  })
}

export async function listPullRequests({ force = false } = {}) {
  return serveCached('prs', async () => {
    const results = await Promise.all(
      REPOS.map(async (repo) => {
        try {
          return { repo: repo.id, repoName: repo.repo, base: repo.base, prs: await prsOf(repo) }
        } catch (err) {
          return { repo: repo.id, repoName: repo.repo, base: repo.base, prs: [], error: err.message }
        }
      }),
    )
    return { at: new Date().toISOString(), repos: results }
  }, force)
}

export async function runsOf(repo, branch, { force = false } = {}) {
  return serveCached(`runs:${repo}:${branch}`, async () => {
    const runs = await gh([
      'run', 'list', '--repo', repo, '--branch', branch, '--limit', '100',
      '--json', 'databaseId,workflowName,status,conclusion,createdAt,event,attempt',
    ])

    const byWorkflow = new Map()
    for (const run of runs) {
      if (!byWorkflow.has(run.workflowName)) byWorkflow.set(run.workflowName, [])
      byWorkflow.get(run.workflowName).push({
        id: run.databaseId,
        workflow: run.workflowName,
        status: run.status,
        conclusion: run.conclusion,
        event: run.event,
        createdAt: run.createdAt,
        attempt: run.attempt,
      })
    }

    return {
      at: new Date().toISOString(),
      workflows: [...byWorkflow].map(([name, workflowRuns]) => {
        const [current, ...previous] = workflowRuns.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
        return { name, current, previous }
      }).sort((a, b) => new Date(b.current.createdAt) - new Date(a.current.createdAt)),
    }
  }, force)
}

function normalizeJob(job, restFormat = false) {
  const id = restFormat ? job.id : job.databaseId
  const start = restFormat ? job.started_at : job.startedAt
  const end = restFormat ? job.completed_at : job.completedAt
  return {
    id,
    name: job.name,
    conclusion: job.conclusion,
    status: job.status,
    // Une tâche encore en cours n'a pas de fin : on mesure jusqu'à maintenant.
    durationS:
      start == null
        ? null
        : Math.max(0, Math.round(((end ? Date.parse(end) : Date.now()) - Date.parse(start)) / 1000)),
    steps: (job.steps ?? []).map((step) => ({ number: step.number, name: step.name, conclusion: step.conclusion })),
  }
}

export async function jobsOf(repo, runId, { force = false } = {}) {
  return serveCached(`jobs:${repo}:${runId}`, async () => {
    const detail = await gh(['run', 'view', String(runId), '--repo', repo, '--json', 'jobs'])
    return { jobs: (detail.jobs ?? []).map((job) => normalizeJob(job)) }
  }, force)
}

const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * Le YAML porte le nom non résolu - `E2E (${{ matrix.app }})` - là où l'exécution rend
 * `E2E (frontend)`. On compare donc sur un gabarit, pas sur une égalité.
 */
function matches(declaredName, runName) {
  if (!declaredName.includes('${{')) return false
  const pattern = declaredName
    .split(/\$\{\{.*?\}\}/g)
    .map(escapeRegex)
    .join('.+')
  return new RegExp(`^${pattern}$`).test(runName)
}

function depths(nodes) {
  const byId = new Map(nodes.map((node) => [node.id, node]))
  const calculated = new Map()

  const depthOf = (id, seen = new Set()) => {
    if (calculated.has(id)) return calculated.get(id)
    if (seen.has(id)) return 0
    seen.add(id)

    const node = byId.get(id)
    const parents = (node?.needs ?? []).filter((nodeId) => byId.has(nodeId))
    const depth = parents.length ? Math.max(...parents.map((nodeId) => depthOf(nodeId, seen))) + 1 : 0
    calculated.set(id, depth)
    return depth
  }

  for (const node of nodes) node.column = depthOf(node.id)
  return nodes
}

export async function graphOf(repo, runId, { force = false, attempt = null } = {}) {
  return serveCached(`graph:${repo}:${runId}:${attempt ?? 'latest'}`, async () => {
    const path = `repos/${repo}/actions/runs/${runId}`
    const latest = await gh(['api', path])
    const info = attempt === null ? latest : await gh(['api', `${path}/attempts/${attempt}`])
    const content = await gh(['api', `repos/${repo}/contents/${info.path}?ref=${info.head_sha}`])
    const yaml = parseYaml(Buffer.from(content.content, 'base64').toString('utf8'))

    const declared = Object.entries(yaml?.jobs ?? {}).map(([id, definition]) => ({
      id,
      name: definition?.name ?? id,
      needs: definition?.needs ? (Array.isArray(definition.needs) ? definition.needs : [definition.needs]) : [],
      condition: definition?.if ? String(definition.if) : null,
      matrix: Boolean(definition?.strategy?.matrix),
    }))

    const { jobs: executed } = attempt === null
      ? await jobsOf(repo, runId, { force })
      : await serveCached(`jobs:${repo}:${runId}:${attempt}`, async () => {
        const detail = await gh(['api', `${path}/attempts/${attempt}/jobs`])
        return { jobs: (detail.jobs ?? []).map((job) => normalizeJob(job, true)) }
      }, force)
    const remaining = new Set(executed.map((job) => job.name))

    const nodes = declared.map((declaration) => {
      const matching = executed.filter((job) => job.name === declaration.name || matches(declaration.name, job.name))
      matching.forEach((job) => remaining.delete(job.name))
      return {
        ...declaration,
        instances: matching.map((job) => ({ id: job.id, name: job.name, conclusion: job.conclusion, status: job.status, durationS: job.durationS, steps: job.steps })),
        missing: matching.length === 0 && info.status === 'completed',
        pending: matching.length === 0 && info.status !== 'completed',
      }
    })

    return {
      run: {
        id: runId,
        workflow: info.name,
        file: info.path,
        sha: info.head_sha,
        conclusion: info.conclusion,
        status: info.status,
        attempt: info.run_attempt,
        totalAttempts: latest.run_attempt,
      },
      nodes: depths(nodes),
      orphans: [...remaining],
    }
  }, force)
}

async function ghText(args) {
  const { stdout } = await execute('gh', args, { timeout: 90_000, maxBuffer: 64 * 1024 * 1024, env: commandEnv })
  return stdout
}

const MAX_LINES = 1500

export async function logsOf(repo, jobId) {
  return serveCached(`logs:${repo}:${jobId}`, async () => {
    const job = await gh(['api', `repos/${repo}/actions/jobs/${jobId}`])
    if (job.status !== 'completed') {
      return { running: true, steps: [] }
    }

    const raw = await ghText(['api', `repos/${repo}/actions/jobs/${jobId}/logs`])

    const lines = raw.split('\n').map((line) => {
      const separator = line.indexOf(' ')
      const timestamp = Date.parse(line.slice(0, separator).replace(/^\uFEFF/, ''))
      return Number.isNaN(timestamp) ? { at: null, text: line } : { at: timestamp, text: line.slice(separator + 1) }
    })

    const steps = (job.steps ?? []).map((step) => {
      const start = Date.parse(step.started_at)
      const end = Date.parse(step.completed_at)
      const ownLines = lines.filter((line) => line.at !== null && line.at >= start && line.at <= end)
      return {
        number: step.number,
        name: step.name,
        conclusion: step.conclusion,
        truncated: ownLines.length > MAX_LINES,
        total: ownLines.length,
        lines: ownLines.slice(0, MAX_LINES).map((line) => line.text),
      }
    })

    return { running: false, steps }
  })
}

const DRAFT_SETTLE_MS = 6_000

export async function relaunchChecks(repo, number) {
  await execute('gh', ['pr', 'ready', String(number), '--repo', repo, '--undo'], { timeout: 45_000, env: commandEnv })
  await new Promise((resolve) => setTimeout(resolve, DRAFT_SETTLE_MS))
  await execute('gh', ['pr', 'ready', String(number), '--repo', repo], { timeout: 45_000, env: commandEnv })

  for (const key of [...cache.keys()]) {
    if (key === 'prs' || key.startsWith(`runs:${repo}:`)) cache.delete(key)
  }
  return { number, relaunched: true, settleMs: DRAFT_SETTLE_MS }
}

export async function toggleDraft(repo, number, toDraft) {
  const args = ['pr', 'ready', String(number), '--repo', repo]
  if (toDraft) args.push('--undo')
  await execute('gh', args, { timeout: 45_000, env: commandEnv })

  for (const key of [...cache.keys()]) {
    if (key === 'prs' || key.startsWith(`runs:${repo}:`)) cache.delete(key)
  }
  return { number, draft: toDraft }
}

export async function handleApi(req, res) {
  const url = new URL(req.url, 'http://localhost')
  if (!url.pathname.startsWith('/api/veille/')) return false

  const json = (code, body) => {
    res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
    res.end(JSON.stringify(body))
  }
  const text = (code, message) => {
    res.writeHead(code, { 'content-type': 'text/plain; charset=utf-8' })
    res.end(message)
  }

  try {
    if (url.pathname === '/api/veille/settings' && req.method === 'GET') {
      const settings = await readSettings()
      let account = null
      try { account = (await gh(['api', 'user'])).login } catch {}
      json(200, { ...settings, account }); return true
    }
    if (url.pathname === '/api/veille/repositories' && req.method === 'GET') {
      const { stdout } = await execute('gh', ['api', '--paginate', '-X', 'GET', 'user/repos', '-f', 'per_page=100', '-f', 'sort=updated', '-f', 'affiliation=owner,collaborator,organization_member', '--jq', '.[].full_name'], { timeout: 45000, maxBuffer: 2 * 1024 * 1024, env: commandEnv })
      json(200, { repositories: stdout.split('\n').filter(Boolean) }); return true
    }
    if (url.pathname === '/api/veille/branches' && req.method === 'GET') {
      const repo = url.searchParams.get('repo') || ''
      if (!/^[A-Za-z0-9][A-Za-z0-9_.-]*\/[A-Za-z0-9_][A-Za-z0-9_.-]*$/.test(repo)) { json(400, { error: 'Dépôt invalide.' }); return true }
      const { stdout } = await execute('gh', ['api', '--paginate', `repos/${repo}/branches?per_page=100`, '--jq', '.[].name'], { timeout: 45000, maxBuffer: 2 * 1024 * 1024, env: commandEnv })
      const priority = ['main', 'dev', 'develop', 'staging']
      const branches = [...new Set(stdout.split('\n').filter(Boolean))].sort((a, b) => {
        const left = priority.indexOf(a), right = priority.indexOf(b)
        return (left < 0 ? priority.length : left) - (right < 0 ? priority.length : right) || a.localeCompare(b)
      })
      json(200, { branches }); return true
    }
    if (url.pathname === '/api/veille/settings' && req.method === 'PUT') {
      let settings
      try { settings = await saveSettings(await readJsonBody(req, { limit: 30000 })) }
      catch (error) { json(400, { error: error.message }); return true }
      for (const key of cache.keys()) cache.delete(key)
      json(200, settings); return true
    }
    if (url.pathname === '/api/veille/login' && req.method === 'POST') {
      const { token } = await readJsonBody(req, { limit: 4096 })
      if (typeof token !== 'string' || token.length < 10 || token.length > 512 || /\s/.test(token)) { json(400, { error: 'Jeton GitHub invalide.' }); return true }
      await new Promise((resolve, reject) => {
        const child = spawn('gh', ['auth', 'login', '--hostname', 'github.com', '--with-token'], { stdio: ['pipe', 'ignore', 'ignore'], env: commandEnv })
        const timer = setTimeout(() => { child.kill(); reject(Error('Connexion GitHub expirée.')) }, 30000)
        child.once('error', () => { clearTimeout(timer); reject(Error('GitHub CLI est introuvable.')) })
        child.once('close', code => { clearTimeout(timer); code === 0 ? resolve() : reject(Error('Connexion GitHub refusée.')) })
        child.stdin.on('error', () => {}); child.stdin.end(token + '\n')
      })
      for (const key of cache.keys()) cache.delete(key)
      json(200, { connected: true }); return true
    }
    if (url.pathname === '/api/veille/logout' && req.method === 'POST') {
      if (commandEnv.GH_TOKEN || commandEnv.GITHUB_TOKEN) { json(400, { error: 'La connexion provient d’une variable d’environnement. Retire GH_TOKEN ou GITHUB_TOKEN pour changer de compte.' }); return true }
      const account = (await gh(['api', 'user'])).login
      if (typeof account !== 'string' || !/^[A-Za-z0-9-]+$/.test(account)) throw Error('Compte GitHub invalide.')
      await execute('gh', ['auth', 'logout', '--hostname', 'github.com', '--user', account], { timeout: 30_000, env: commandEnv })
      for (const key of cache.keys()) cache.delete(key)
      MY_ACCOUNTS = []
      json(200, { disconnected: true }); return true
    }
    const settings = await readSettings()
    REPOS = settings.repositories.map(item => ({ id: item.repo, ...item }))
    if (REPOS.length) {
      const account = await serveCached('account', () => gh(['api', 'user']))
      MY_ACCOUNTS = typeof account.login === 'string' ? [account.login] : []
    } else MY_ACCOUNTS = []
    // ---------- module Veille ----------
    if (url.pathname === '/api/veille/pr-update-branches' && req.method === 'POST') {
      let selections
      try { selections = validateUpdates((await readJsonBody(req, { limit: 20_000 })).prs, REPOS) }
      catch (error) { json(400, { error: error.message }); return true }
      if (updatingBranches) { json(409, { error: 'Une mise à jour des PR est déjà en cours.' }); return true }
      updatingBranches = true
      try {
        json(200, await updateBranches(selections, { request: gh, repos: REPOS, accounts: MY_ACCOUNTS }))
      } finally {
        updatingBranches = false
        cache.delete('prs')
      }
      return true
    }
    if (url.pathname === '/api/veille/prs') {
      json(200, await listPullRequests({ force: url.searchParams.get('force') === '1' }))
      return true
    }
    if (url.pathname === '/api/veille/pr-relaunch' && req.method === 'POST') {
      const { repo, number } = await readJsonBody(req)
      if (!REPOS.some(item => item.repo === repo) || !Number.isSafeInteger(number) || number < 1) { text(400, 'PR ou dépôt invalide'); return true }
      json(200, await relaunchChecks(repo, number))
      return true
    }
    if (url.pathname === '/api/veille/pr-draft' && req.method === 'POST') {
      const { repo, number, draft } = await readJsonBody(req)
      if (!REPOS.some(item => item.repo === repo) || !Number.isSafeInteger(number) || number < 1 || typeof draft !== 'boolean') { text(400, 'PR ou dépôt invalide'); return true }
      json(200, await toggleDraft(repo, number, Boolean(draft)))
      return true
    }
    if (url.pathname === '/api/veille/runs') {
      const repo = url.searchParams.get('repo')
      const branch = url.searchParams.get('branch')
      if (!REPOS.some(item => item.repo === repo) || !branch || branch.startsWith('-')) { text(400, 'dépôt ou branche invalide'); return true }
      json(200, await runsOf(repo, branch, { force: url.searchParams.get('force') === '1' }))
      return true
    }
    if (url.pathname === '/api/veille/graph') {
      const repo = url.searchParams.get('repo')
      const runId = url.searchParams.get('run')
      if (!REPOS.some(item => item.repo === repo) || !/^\d+$/.test(runId ?? '')) { text(400, 'dépôt ou run invalide'); return true }
      const opts = { force: url.searchParams.get('force') === '1' }
      if (url.searchParams.has('attempt')) {
        const attempt = Number(url.searchParams.get('attempt'))
        if (!Number.isSafeInteger(attempt) || attempt < 1) { text(400, 'paramètre `attempt` invalide : entier supérieur ou égal à 1 requis'); return true }
        opts.attempt = attempt
      }
      json(200, await graphOf(repo, runId, opts))
      return true
    }
    if (url.pathname === '/api/veille/logs') {
      const repo = url.searchParams.get('repo')
      const jobId = url.searchParams.get('job')
      if (!REPOS.some(item => item.repo === repo) || !/^\d+$/.test(jobId ?? '')) { text(400, 'dépôt ou tâche invalide'); return true }
      json(200, await logsOf(repo, jobId))
      return true
    }
    if (url.pathname === '/api/veille/jobs') {
      const repo = url.searchParams.get('repo')
      const runId = url.searchParams.get('run')
      if (!REPOS.some(item => item.repo === repo) || !/^\d+$/.test(runId ?? '')) { text(400, 'dépôt ou run invalide'); return true }
      json(200, await jobsOf(repo, runId, { force: url.searchParams.get('force') === '1' }))
      return true
    }
    text(404, 'route inconnue')
    return true
  } catch (err) {
    if (err.status === 409) text(409, err.message)
    else if (err.code === 'ENOENT') text(404, 'introuvable')
    else {
      console.error('[backoffice]', err)
      text(500, err.message)
    }
    return true
  }
}
