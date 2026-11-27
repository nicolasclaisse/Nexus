import test from 'node:test'
import assert from 'node:assert/strict'
import { cp, mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { createAppManager } from '../../../native/electron/app-manager.mjs'

test('Nexus loads the local Trello add-on and its built interface', async t => {
  const temporary = await mkdtemp(join(tmpdir(), 'nexus-trello-test-')), settings = join(temporary, 'settings'), addon = join(temporary, 'addon')
  const projectRoot = fileURLToPath(new URL('../../../', import.meta.url)), source = fileURLToPath(new URL('../', import.meta.url))
  await mkdir(join(addon, 'node_modules', '@qg'), { recursive: true })
  await cp(join(source, 'qg-addon.json'), join(addon, 'qg-addon.json'))
  await cp(join(source, 'server'), join(addon, 'server'), { recursive: true })
  await cp(join(projectRoot, 'packages/http'), join(addon, 'node_modules/@qg/http'), { recursive: true })
  await promisify(execFile)(join(projectRoot, 'node_modules/.bin/vite'), ['build', source, '--outDir', join(addon, 'web'), '--emptyOutDir'], { cwd: projectRoot })
  const oldRoot = process.env.QG_PROJECT_ROOT, oldSettings = process.env.QG_SETTINGS_ROOT
  process.env.QG_PROJECT_ROOT = projectRoot
  process.env.QG_SETTINGS_ROOT = settings
  const manager = createAppManager()
  t.after(async () => {
    await manager.shutdown()
    if (oldRoot === undefined) delete process.env.QG_PROJECT_ROOT; else process.env.QG_PROJECT_ROOT = oldRoot
    if (oldSettings === undefined) delete process.env.QG_SETTINGS_ROOT; else process.env.QG_SETTINGS_ROOT = oldSettings
    await rm(temporary, { recursive: true, force: true })
  })
  assert.equal(manager.addAddon(addon)[0].id, 'trello')
  const origin = await manager.start('trello')
  assert.match(await (await fetch(origin)).text(), /Trello/)
  assert.equal((await fetch(`${origin}/api/addons/trello/unknown`)).status, 404)
})
