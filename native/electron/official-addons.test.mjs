import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { findRelease, installOfficialAddon, installPreviewAddon } from './official-addons.mjs'

test('official releases select the latest stable DevDash independently of app releases', async () => {
  const entries = [
    { tag_name: 'app/v9.0.0' },
    { tag_name: 'addon/devdash/v2.0.0', prerelease: true },
    { tag_name: 'addon/devdash/v1.10.0', assets: [{ name: 'devdash-1.10.0.zip', browser_download_url: 'https://github.com/nicolasclaisse/Nexus/releases/download/addon/devdash/v1.10.0/devdash-1.10.0.zip', digest: `sha256:${'a'.repeat(64)}` }] },
    { tag_name: 'addon/devdash/v1.2.0' },
  ]
  const found = await findRelease('devdash', async () => Response.json(entries))
  assert.equal(found.version, '1.10.0')
  await assert.rejects(findRelease('devdash', async () => Response.json([])), /Aucune release/)
  await assert.rejects(findRelease('other', async () => Response.json(entries)), /inconnu/)
})

test('preview installs an independent copy of a locally built add-on', async t => {
  const root = await mkdtemp(join(tmpdir(), 'nexus-preview-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const source = join(root, 'build', 'github')
  await mkdir(join(source, 'web'), { recursive: true })
  await writeFile(join(source, 'qg-addon.json'), JSON.stringify({ id:'github', name:'GitHub', version:'1.0.0', apiVersion:1, frontend:'web' }))
  await writeFile(join(source, 'web', 'index.html'), 'version initiale')
  const installed = await installPreviewAddon('github', join(root, 'build'), join(root, 'installed'))
  await writeFile(join(source, 'web', 'index.html'), 'version modifiée')
  assert.equal(await readFile(join(installed, 'web', 'index.html'), 'utf8'), 'version initiale')
  await assert.rejects(installPreviewAddon('../github', join(root, 'build'), join(root, 'installed')), /inconnu/)
})

test('Trello is available in the official catalogue and local preview', async t => {
  const root = await mkdtemp(join(tmpdir(), 'nexus-trello-preview-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const source = join(root, 'build', 'trello')
  await mkdir(join(source, 'web'), { recursive: true })
  await writeFile(join(source, 'qg-addon.json'), JSON.stringify({ id:'trello', name:'Trello', version:'1.0.0', apiVersion:1, frontend:'web' }))
  await writeFile(join(source, 'web', 'index.html'), 'Trello')
  const asset = { name:'trello-1.0.0.zip', browser_download_url:'https://github.com/nicolasclaisse/Nexus/releases/download/addon/trello/v1.0.0/trello-1.0.0.zip', digest:`sha256:${'a'.repeat(64)}` }
  const found = await findRelease('trello', async () => Response.json([{ tag_name:'addon/trello/v1.0.0', assets:[asset] }]))
  assert.equal(found.version, '1.0.0')
  const installed = await installPreviewAddon('trello', join(root, 'build'), join(root, 'installed'))
  assert.equal(await readFile(join(installed, 'web', 'index.html'), 'utf8'), 'Trello')
})

test('official installation validates the release and keeps its files independently', async t => {
  const root = await mkdtemp(join(tmpdir(), 'nexus-official-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const source = join(root, 'devdash'); await mkdir(join(source, 'web'), { recursive: true })
  await writeFile(join(source, 'qg-addon.json'), JSON.stringify({ id:'devdash', name:'DevDash', version:'1.0.0', apiVersion:1, frontend:'web' }))
  await writeFile(join(source, 'web', 'index.html'), '<h1>DevDash</h1>')
  const file = join(root, 'devdash.zip')
  execFileSync('ditto', ['-c', '-k', '--keepParent', source, file])
  const archive = await readFile(file), digest = createHash('sha256').update(archive).digest('hex')
  const asset = { name:'devdash-1.0.0.zip', browser_download_url:'https://github.com/nicolasclaisse/Nexus/releases/download/addon/devdash/v1.0.0/devdash-1.0.0.zip', digest:`sha256:${digest}` }
  const fetcher = async url => url.startsWith('https://api.github.com/') ? Response.json([{ tag_name:'addon/devdash/v1.0.0', assets:[asset] }]) : new Response(archive)
  const installed = await installOfficialAddon('devdash', join(root, 'official'), fetcher)
  assert.equal(await readFile(join(installed, 'web', 'index.html'), 'utf8'), '<h1>DevDash</h1>')
  asset.digest = `sha256:${'0'.repeat(64)}`
  await assert.rejects(installOfficialAddon('devdash', join(root, 'official'), fetcher), /empreinte/)
})
