import test from 'node:test'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'
import { createCredentialsStore } from './credentials.mjs'

const execute = promisify(execFile)
test('stores, replaces and removes long credentials in an isolated macOS keychain', { skip: process.platform !== 'darwin' }, async t => {
  const directory = await mkdtemp(join(tmpdir(), 'nexus-trello-keychain-'))
  const keychain = join(directory, 'test.keychain-db')
  await execute('/usr/bin/security', ['create-keychain', '-p', 'temporary-test-password', keychain])
  t.after(async () => { await execute('/usr/bin/security', ['delete-keychain', keychain]).catch(() => {}); await rm(directory, { recursive: true, force: true }) })
  await execute('/usr/bin/security', ['unlock-keychain', '-p', 'temporary-test-password', keychain])
  const store = createCredentialsStore({ keychain, username: 'test', service: 'nexus.trello.test' })
  assert.equal(await store.read(), null)
  const original = { token: randomBytes(4500).toString('base64url'), refreshToken: randomBytes(4500).toString('base64url') }
  await store.save(original)
  assert.deepEqual(await store.read(), original)
  const replacement = { token: randomBytes(2000).toString('base64url') }
  await store.save(replacement)
  assert.deepEqual(await store.read(), replacement)
  await store.remove()
  assert.equal(await store.read(), null)
})
