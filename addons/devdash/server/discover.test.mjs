import test from 'node:test'
import assert from 'node:assert/strict'
import { parseListeners, devdashPids, isDevDashConfig, projectForCommand } from './discover.mjs'
import { handleApi } from './index.mjs'

test('listener parsing keeps Node listeners, deduplicates IPv4/IPv6 and validates ports', () => {
  const parsed = parseListeners('p101\ncnode\nf4\nn*:52810\nf5\nn[::1]:52810\np102\ncredis-server\nn*:6379\np103\ncnode\nnlocalhost:65536\nnlocalhost:7789\n')
  assert.deepEqual([...parsed].map(([pid, ports]) => [pid, [...ports]]), [[101, [52810]], [103, [7789]]])
})
test('only DevDash CLI/server commands are candidates', () => {
  const pids = devdashPids(' 101 /node /opt/homebrew/bin/devdash /project/dev-b\n102 /node /project/devdash/bin/devdash.js /project/dev-c\n103 /node /project/devdash/dist/server.js\n104 /node /project/qg/node_modules/vite/bin/vite.js\n105 /node /project/devdash-helper/index.js\n')
  assert.deepEqual([...pids], [101, 102, 103])
})
test('requires the public DevDash config shape rather than accepting any local server', () => {
  assert.ok(isDevDashConfig({ name: 'Dev B', groups: [], hasS3: false, serviceGroups: {} }))
  for (const config of [null, {}, { name: 'Other app', groups: [] }]) assert.ok(!isDevDashConfig(config))
})
test('project identity comes from the command path, not a name or port', () => {
  const projects = [{ id: 'dev-b', root: '/project with spaces/dev-b' }]
  assert.equal(projectForCommand('/node /bin/devdash /project with spaces/dev-b', projects), 'dev-b')
  assert.equal(projectForCommand('/node /bin/devdash /project with spaces/dev-b/', projects), 'dev-b')
  assert.equal(projectForCommand('/node /bin/devdash /project with spaces/dev-b-other', projects), null)
})
test('discovery rejects remote/cross-site callers and exposes no arbitrary proxy route', async () => {
  const request = async (url, method, headers) => {
    let status, body
    const res = { setHeader() {}, writeHead(code) { status = code }, end(text) { body = JSON.parse(text) } }
    assert.equal(await handleApi({ url, method, headers }, res), true)
    return { status, body }
  }
  assert.equal((await request('/api/devdash/instances', 'GET', { host: 'evil.example' })).status, 403)
  assert.equal((await request('/api/devdash/instances', 'GET', { host: 'localhost:7777', origin: 'https://evil.example' })).status, 403)
  assert.equal((await request('/api/devdash/instances', 'GET', { host: 'localhost:7777', 'sec-fetch-site': 'cross-site' })).status, 403)
  assert.equal((await request('/api/devdash/instances', 'POST', { host: 'localhost:7777' })).status, 405)
  assert.equal((await request('/api/devdash/proxy?url=https://evil.example', 'GET', { host: 'localhost:7777' })).status, 404)
})
