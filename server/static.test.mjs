import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, rm, symlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { serveStatic } from './static.mjs'

test('static server serves the build only and handles missing files/HEAD correctly', async t => {
  const fixture = await mkdtemp(join(tmpdir(), 'qg-static-'))
  t.after(() => rm(fixture, { recursive: true, force: true }))
  const root = join(fixture, 'dist')
  await mkdir(root)
  await writeFile(join(root, 'index.html'), '<html>QG</html>')
  await writeFile(join(root, 'app.js'), 'export default 1')
  await writeFile(join(fixture, 'private.txt'), 'outside')
  await symlink(join(fixture, 'private.txt'), join(root, 'linked.txt'))
  const request = async (url, method = 'GET') => {
    const response = { headers: {}, setHeader(name, value) { this.headers[name] = value },
      writeHead(status, headers) { this.status = status; Object.assign(this.headers, headers) }, end(body) { this.body = body } }
    await serveStatic({ url, method }, response, root)
    return response
  }
  await t.test('index and JS are served with correct content types', async () => {
    const index = await request('/')
    assert.equal(index.status, 200)
    assert.equal(index.body.toString(), '<html>QG</html>')
    assert.match((await request('/app.js')).headers['content-type'], /^text\/javascript/)
  })
  await t.test('HEAD returns headers without a body', async () => {
    const response = await request('/', 'HEAD')
    assert.equal(response.status, 200)
    assert.equal(response.body, undefined)
    assert.equal(response.headers['content-length'], 15)
  })
  await t.test('missing assets are 404, not HTML disguised as JS', async () => {
    assert.equal((await request('/missing.js')).status, 404)
  })
  await t.test('encoded traversal and escaped symlinks are blocked', async () => {
    assert.equal((await request('/..%2fprivate.txt')).status, 403)
    assert.equal((await request('/linked.txt')).status, 403)
  })
  await t.test('invalid encoding and unsupported methods are rejected', async () => {
    assert.equal((await request('/%zz')).status, 400)
    const response = await request('/', 'POST')
    assert.equal(response.status, 405)
    assert.equal(response.headers.Allow, 'GET, HEAD')
  })
})
