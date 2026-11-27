import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { spawn } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createAppManager } from './app-manager.mjs'

test('Nexus restart restores an add-on DevDash instance and its active service', async t => {
  const root = await mkdtemp(join(tmpdir(), 'nexus-dd-restart-'))
  const original = { ...process.env }
  process.env.QG_SETTINGS_ROOT = join(root, 'settings')
  process.env.QG_PROJECT_ROOT = process.cwd()
  process.env.QG_WORKSPACE_ROOT = join(root, 'hub')
  const reserve = createServer()
  await new Promise(resolve => reserve.listen(0, '127.0.0.1', resolve))
  const port = reserve.address().port
  await new Promise(resolve => reserve.close(resolve))
  const project = join(root, 'projects', 'alpha'), data = join(root, 'settings/addons-data/devdash')
  await mkdir(project, { recursive:true }); await mkdir(data, { recursive:true })
  const command = join(root, 'devdash.js')
  await writeFile(command, `#!${process.execPath}\nconst http=require('node:http');let running=false;const s=http.createServer((req,res)=>{res.setHeader('content-type','application/json');if(req.url==='/shell/start/fixture'){running=true;res.end('{}');return}res.end(JSON.stringify(req.url==='/api/config'?{name:'Fixture',groups:[],hasS3:false,serviceGroups:{}}:{data:[{name:'fixture',is_running:running}]}))}).listen(Number(process.env.SERVER_PORT),'127.0.0.1');process.on('SIGTERM',()=>s.close(()=>process.exit(0)))`, { mode:0o755 })
  await writeFile(join(project, 'devdash.config.json'), JSON.stringify({ name:'Fixture', serverPort:port }))
  await writeFile(join(project, 'processes.json'), '[]')
  await writeFile(join(data, 'devdash.json'), JSON.stringify({ projectsRoot:join(root, 'projects'), command }))
  const manager = createAppManager()
  let instance
  t.after(async () => {
    if (instance) { try { process.kill(instance.pid, 'SIGTERM') } catch {} }
    await manager.shutdown(); for (const key of Object.keys(process.env)) if (!(key in original)) delete process.env[key]
    Object.assign(process.env, original); await rm(root, { recursive:true, force:true })
  })
  manager.addAddon(resolve('.build/addons/devdash'))
  const address = await manager.start('devdash')
  const started = await fetch(`${address}/api/devdash/start`, { method:'POST', headers:{'content-type':'application/json'}, body:JSON.stringify({ projectId:'alpha' }) })
  assert.equal(started.status, 200); instance = (await started.json()).instance
  const originalPid = instance.pid
  await fetch(`http://127.0.0.1:${port}/shell/start/fixture`, { method:'POST' })
  await manager.restart('devdash')
  assert.equal((await (await fetch(`http://127.0.0.1:${port}/api/processes`)).json()).data[0].is_running, true)
  const address2 = await manager.start('devdash')
  const found = await (await fetch(`${address2}/api/devdash/instances`)).json()
  instance = found.find(value => value.projectId === 'alpha')
  assert.ok(instance)
  assert.notEqual(instance.pid, originalPid)
  await manager.stop('devdash')
  await assert.rejects(fetch(`http://127.0.0.1:${port}/api/processes`))
  const address3 = await manager.start('devdash')
  const restarted = await fetch(`${address3}/api/devdash/start`, { method:'POST', headers:{'content-type':'application/json'}, body:JSON.stringify({ projectId:'alpha' }) })
  assert.equal(restarted.status, 200)
  instance = (await restarted.json()).instance
  await manager.shutdown()
  await assert.rejects(fetch(`http://127.0.0.1:${port}/api/processes`))
  instance = null
  // An instance started outside Nexus is discovered and reused, then stopped on shutdown.
  const external = spawn(command, [project], { env:{ ...process.env, SERVER_PORT:String(port) }, stdio:'ignore' })
  t.after(() => { if (external.exitCode === null && external.signalCode === null) external.kill('SIGTERM') })
  for (let attempt = 0; ; attempt++) {
    try { await fetch(`http://127.0.0.1:${port}/api/config`); break }
    catch (error) { if (attempt === 50) throw error; await new Promise(resolve => setTimeout(resolve, 100)) }
  }
  const address4 = await manager.start('devdash')
  const reused = await fetch(`${address4}/api/devdash/start`, { method:'POST', headers:{'content-type':'application/json'}, body:JSON.stringify({ projectId:'alpha' }) })
  assert.equal((await reused.json()).reused, true)
  await manager.shutdown()
  await assert.rejects(fetch(`http://127.0.0.1:${port}/api/processes`))
})
