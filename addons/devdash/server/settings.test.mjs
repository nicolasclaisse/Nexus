import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { readSettings, saveSettings } from './settings.mjs'

test('DevDash settings persist outside the code and reject unusable paths', async t => {
  const root = await mkdtemp(join(tmpdir(), 'qg-devdash-settings-'))
  const previous = process.env.QG_SETTINGS_ROOT
  process.env.QG_SETTINGS_ROOT = join(root, 'settings')
  t.after(async () => { if (previous === undefined) delete process.env.QG_SETTINGS_ROOT; else process.env.QG_SETTINGS_ROOT = previous; await rm(root, { recursive: true, force: true }) })
  const projects = join(root, 'projects'), command = join(root, 'devdash')
  await mkdir(projects); await writeFile(command, '#!/bin/sh\n', { mode: 0o755 })
  assert.equal((await readSettings()).command, '')
  const settings = await saveSettings({ projectsRoot: projects, command })
  assert.deepEqual(await readSettings(), settings)
  await assert.rejects(saveSettings({ projectsRoot: 'relative', command: '' }))
  await assert.rejects(saveSettings({ projectsRoot: projects, command: join(root, 'absent') }))
  assert.deepEqual(JSON.parse(await readFile(join(root, 'settings/devdash.json'), 'utf8')), settings)
})
