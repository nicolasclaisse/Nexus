import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

test('GitHub settings isolate repositories and use the authenticated account for personal PRs', async t => {
  const root = await mkdtemp(join(tmpdir(), 'nexus-github-test-')), bin = join(root, 'bin')
  await mkdir(bin)
  await writeFile(join(bin, 'gh'), `#!/bin/sh\nif [ "$1" = api ] && [ "$2" = user ]; then if [ -f "$QG_ADDON_DATA/logged-out" ]; then exit 1; fi; echo '{"login":"alice"}';\nelif [ "$1" = api ] && [ "$2" = --paginate ]; then printf 'feature/z\\nstaging\\ndevelop\\nmain\\ndev\\nfeature/a\\n';\nelif [ "$1" = auth ] && [ "$2" = logout ]; then [ "$3" = --hostname ] && [ "$4" = github.com ] && [ "$5" = --user ] && [ "$6" = alice ] || exit 1; touch "$QG_ADDON_DATA/logged-out";\nelif [ "$1" = pr ] && [ "$2" = list ]; then echo '[{"number":1,"title":"My PR","author":{"login":"alice"},"isDraft":false,"headRefName":"feature","baseRefName":"develop","updatedAt":"2026-01-01T00:00:00Z","url":"https://github.com/example/app/pull/1","statusCheckRollup":[]}]';\nelse echo '[]'; fi\n`, { mode:0o755 })
  const oldPath = process.env.PATH, oldData = process.env.QG_ADDON_DATA
  process.env.PATH = `${bin}:${oldPath}`; process.env.QG_ADDON_DATA = root
  const { handleApi } = await import('./index.mjs')
  const server = createServer((req, res) => handleApi(req, res))
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(async () => { await new Promise(resolve => server.close(resolve)); process.env.PATH = oldPath; if (oldData === undefined) delete process.env.QG_ADDON_DATA; else process.env.QG_ADDON_DATA = oldData; await rm(root, { recursive:true, force:true }) })
  const url = `http://127.0.0.1:${server.address().port}`
  const save = repositories => fetch(`${url}/api/veille/settings`, { method:'PUT', headers:{'content-type':'application/json'}, body:JSON.stringify({ repositories }) })
  assert.equal((await save([{ repo:'example/app', base:'develop' }])).status, 200)
  const result = await (await fetch(`${url}/api/veille/prs`)).json()
  assert.equal(result.repos[0].base, 'develop')
  assert.equal(result.repos[0].prs[0].mine, true)
  assert.equal((await save([{ repo:'-bad/app', base:'main' }])).status, 400)
  const branches = await (await fetch(`${url}/api/veille/branches?repo=example%2Fapp`)).json()
  assert.deepEqual(branches.branches, ['main', 'dev', 'develop', 'staging', 'feature/a', 'feature/z'])
  assert.equal((await fetch(`${url}/api/veille/branches?repo=-invalid%2Fapp`)).status, 400)
  assert.equal((await fetch(`${url}/api/veille/pr-draft`, { method:'POST', headers:{'content-type':'application/json'}, body:JSON.stringify({ repo:'other/app', number:1, draft:true }) })).status, 400)
  assert.equal((await fetch(`${url}/api/veille/logout`, { method:'POST' })).status, 200)
  const afterLogout = await (await fetch(`${url}/api/veille/settings`)).json()
  assert.equal(afterLogout.account, null)
  assert.deepEqual(afterLogout.repositories, [{ repo:'example/app', base:'develop' }])
})
