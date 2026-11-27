import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtemp, mkdir, realpath, writeFile, symlink, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { handleApi } from './index.mjs'

test('Markdown reads only files in the selected folder and never follows escaping links', async t => {
  const root = await mkdtemp(join(tmpdir(), 'nexus-markdown-')), docs = join(root, 'docs'), data = join(root, 'data')
  await mkdir(docs); await mkdir(data); await writeFile(join(docs, 'note.md'), '# Hello')
  await writeFile(join(root, 'outside.md'), 'secret'); await symlink(join(root, 'outside.md'), join(docs, 'escape.md'))
  const previous = process.env.QG_ADDON_DATA; process.env.QG_ADDON_DATA = data
  const server = createServer((req, res) => handleApi(req, res)); await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(async () => { await new Promise(resolve => server.close(resolve)); if (previous === undefined) delete process.env.QG_ADDON_DATA; else process.env.QG_ADDON_DATA = previous; await rm(root, { recursive:true, force:true }) })
  const base = `http://127.0.0.1:${server.address().port}/api/markdown`
  const canonicalDocs = await realpath(docs)
  await writeFile(join(data, 'markdown.json'), JSON.stringify({ root:canonicalDocs }))
  assert.deepEqual((await (await fetch(`${base}/settings`)).json()).roots, [canonicalDocs])
  assert.equal((await fetch(`${base}/settings`, { method:'PUT', headers:{'content-type':'application/json'}, body:JSON.stringify({root:docs}) })).status, 200)
  const entries = await (await fetch(`${base}/list`)).json()
  assert.deepEqual(entries.entries.map(item => item.name), ['note.md'])
  assert.equal((await (await fetch(`${base}/file?path=note.md`)).json()).content, '# Hello')
  assert.equal((await fetch(`${base}/file?path=escape.md`)).status, 400)
  assert.equal((await fetch(`${base}/file?path=..%2Foutside.md`)).status, 400)
  const other = join(root, 'other'), child = join(docs, 'child'), alias = join(root, 'alias')
  await mkdir(other); await mkdir(child); await symlink(docs, alias)
  await writeFile(join(other, 'note.md'), '# Other')
  const save = roots => fetch(`${base}/settings`, { method:'PUT', headers:{'content-type':'application/json'}, body:JSON.stringify({roots}) })
  assert.equal((await save([docs, alias])).status, 400)
  assert.equal((await save([docs, child])).status, 400)
  assert.equal((await save([child, docs])).status, 400)
  assert.equal((await save([docs, other])).status, 200)
  const canonicalOther = await realpath(other)
  assert.deepEqual((await (await fetch(`${base}/settings`)).json()).roots, [canonicalDocs, canonicalOther])
  assert.equal((await fetch(`${base}/file?path=note.md`)).status, 400)
  assert.equal((await (await fetch(`${base}/file?root=${encodeURIComponent(canonicalOther)}&path=note.md`)).json()).content, '# Other')
  assert.equal((await fetch(`${base}/file?root=${encodeURIComponent(root)}&path=outside.md`)).status, 400)
  assert.equal((await save([other])).status, 200)
  assert.equal((await fetch(`${base}/file?root=${encodeURIComponent(canonicalDocs)}&path=note.md`)).status, 400)
})
