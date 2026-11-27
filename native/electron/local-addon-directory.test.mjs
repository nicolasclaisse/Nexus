import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, rm, writeFile, realpath } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { initialAddonDirectory, rememberAddonDirectory } from './local-addon-directory.mjs'

test('local add-on picker remembers the last selected folder and falls back to home', async t => {
  const root = await mkdtemp(join(tmpdir(), 'qg-picker-')), file = join(root, 'settings/picker.json'), home = join(root, 'home'), chosen = join(root, 'other')
  t.after(() => rm(root, { recursive: true, force: true }))
  await mkdir(home); await mkdir(chosen)
  assert.equal(await initialAddonDirectory(file, home), home)
  await rememberAddonDirectory(file, chosen)
  assert.equal(await initialAddonDirectory(file, home), await realpath(chosen))
  await rm(chosen, { recursive: true })
  assert.equal(await initialAddonDirectory(file, home), home)
  await writeFile(file, '{invalid')
  assert.equal(await initialAddonDirectory(file, home), home)
  await assert.rejects(rememberAddonDirectory(file, 'relative'))
})
