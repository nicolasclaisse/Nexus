import test from 'node:test'
import assert from 'node:assert/strict'
import { createPortsManager } from './manager.mjs'
import { parseListeners, parseProcesses } from './system.mjs'
import { createPortsHandler } from './index.mjs'
import { Readable } from 'node:stream'

function fixture({ survives = false, listenerPort = 4514, command = 'next-server', projectRoot = '/projects/dev-a' } = {}) {
  const proc = (pid, ppid, identity, rssKiB = 1024) => ({pid, ppid, identity, rssKiB, command, cpu:0})
  const snapshot = { listeners: [{pid:100,port:listenerPort},{pid:100,port:5000}], processes: new Map([[100,proc(100,1,'old',2048)],[101,proc(101,100,'child')],[999,proc(999,1,'qg')]]), cwd: new Map([[100,projectRoot]]) }
  const signals = []
  const manager = createPortsManager({ ownPid:999, projects:async()=>[{id:'dev-a',name:'Dev A',root:projectRoot,ports:[{port:4514,label:'example-service'}]}],
    system:async()=>snapshot, timeout:0, pause:async()=>{}, signal:(pid,kind)=>{signals.push([pid,kind]); if(!survives || kind==='SIGKILL') {snapshot.processes.delete(pid);snapshot.listeners=snapshot.listeners.filter(row=>row.pid!==pid)} } })
  return { manager,snapshot,signals,proc }
}

test('lsof parsing retains multiple listener owners and deduplicates IPv4/IPv6',()=>{
  assert.deepEqual(parseListeners('p100\nn*:4514\nn[::1]:4514\np101\nn127.0.0.1:4514\nn*:70000\n'),[{pid:100,port:4514},{pid:101,port:4514}])
  const ps=parseProcesses(' 100 1 2048 1.2 Fri Oct 30 10:10:10 2026 /usr/local/bin/node\n')
  assert.equal(ps.get(100).rssKiB,2048); assert.equal(ps.get(100).command,'node')
})
test('all configured ports, dynamic descendant ports, free ports and process tree RAM are represented',async()=>{
  const {manager}=fixture();const rows=(await manager.list()).rows
  assert.equal(rows.length,2)
  assert.equal(rows.find(row=>row.port===4514).treeRssKiB,3072)
  assert.deepEqual(rows.find(row=>row.port===5000).projects,['dev-a'])
  const f=fixture({listenerPort:4000});assert.equal((await f.manager.list()).rows.find(row=>row.port===4514).active,false)
})
test('normal stop signals the verified listener and its children, not unrelated processes',async()=>{
  const {manager,signals,snapshot}=fixture();const row=(await manager.list()).rows.find(row=>row.port===4514)
  assert.deepEqual(await manager.stop(row.token,false),{stopped:true,pid:100})
  assert.deepEqual(signals,[[100,'SIGTERM'],[101,'SIGTERM']]);assert.ok(snapshot.processes.has(999))
})
test('force is a separate explicit action, never an automatic escalation',async()=>{
  const {manager,signals}=fixture({survives:true});const row=(await manager.list()).rows[0]
  assert.equal((await manager.stop(row.token,false)).stopped,false)
  assert.ok(signals.every(([,kind])=>kind==='SIGTERM'))
  assert.equal((await manager.stop(row.token,true)).stopped,true)
  assert.ok(signals.some(([,kind])=>kind==='SIGKILL'))
})
test('reused PID, changed listener and unknown tickets never receive a signal',async()=>{
  for (const change of [f=>f.snapshot.processes.get(100).identity='replacement',f=>f.snapshot.listeners=[]]) {
    const f=fixture();const row=(await f.manager.list()).rows[0];change(f)
    await assert.rejects(f.manager.stop(row.token,false),{status:409});assert.deepEqual(f.signals,[])
  }
  const f=fixture();await assert.rejects(f.manager.stop('not-a-ticket'),{status:409});assert.deepEqual(f.signals,[])
})
test('identity is verified again immediately before signaling',async()=>{
  const f=fixture();let reads=0
  const manager=createPortsManager({ownPid:999,projects:async()=>[{id:'a',root:'/projects/dev-a',ports:[{port:4514,label:'service'}]}],system:async()=>{
    if(++reads===3)f.snapshot.processes.get(100).identity='replacement'
    return f.snapshot
  },signal:(...args)=>f.signals.push(args)})
  const row=(await manager.list()).rows[0]
  await assert.rejects(manager.stop(row.token),{status:409});assert.deepEqual(f.signals,[])
})
test('QG descendants and DevDash dashboard processes are protected',async()=>{
  const f=fixture();f.snapshot.processes.get(100).ppid=999
  assert.equal((await f.manager.list()).rows.find(row=>row.port===4514).token,null)
  const g=fixture();let dashboard=false
  const manager=createPortsManager({ownPid:999,system:async()=>g.snapshot,signal:(...args)=>g.signals.push(args),projects:async()=>[{id:'a',root:'/projects/dev-a',ports:[{port:4514,label:'DevDash',dashboard}]}]})
  const row=(await manager.list()).rows[0];dashboard=true
  await assert.rejects(manager.stop(row.token),{status:409});assert.deepEqual(g.signals,[])
})
test('unrelated Mac listeners outside the configured scope are omitted',async()=>{
  const f=fixture({listenerPort:4000,projectRoot:'/unrelated'})
  const manager=createPortsManager({ownPid:999,system:async()=>f.snapshot,projects:async()=>[{id:'a',root:'/projects/a',ports:[]}]})
  assert.deepEqual((await manager.list()).rows,[])
})
async function call(handler,{path='/api/ports/stop',method='POST',origin,body={token:'a'.repeat(36),force:false}}={}) {
  const req=Readable.from([JSON.stringify(body)]);req.url=path;req.method=method;req.headers={host:'localhost:7777',...(origin?{origin}: {})}
  let status, text
  const res={setHeader(){},writeHead(code){status=code},end(value){text=value}}
  await handler(req,res);return {status,body:JSON.parse(text)}
}
test('HTTP stop endpoint rejects cross-origin, wrong method and caller-supplied PID',async()=>{
  let calls=0;const handler=createPortsHandler({list:async()=>({rows:[]}),stop:async()=>{calls++;return {stopped:true}}})
  assert.equal((await call(handler,{origin:'https://evil.example'})).status,403)
  assert.equal((await call(handler,{method:'GET'})).status,405)
  assert.equal((await call(handler,{body:{token:'a'.repeat(36),force:false,pid:123}})).status,400)
  assert.equal(calls,0)
  assert.equal((await call(handler)).status,200);assert.equal(calls,1)
})

test('real listener discovery and normal stop on a disposable test server', {timeout:45000}, async t => {
  const {spawn}=await import('node:child_process')
  const {once}=await import('node:events')
  const {mkdtemp,rm}=await import('node:fs/promises')
  const {tmpdir}=await import('node:os')
  const {join}=await import('node:path')
  const cwd=await mkdtemp(join(tmpdir(),'qg-ports-test-'))
  const child=spawn(process.execPath,['-e',"const server=require('node:net').createServer();server.listen(0,'127.0.0.1',()=>console.log(server.address().port));"],{cwd,stdio:['ignore','pipe','pipe']})
  t.after(async()=>{if(child.exitCode===null && child.signalCode===null)child.kill('SIGKILL');await rm(cwd,{recursive:true,force:true})})
  const [output]=await once(child.stdout,'data',{signal:AbortSignal.timeout(5000)})
  const port=Number(String(output).trim())
  const manager=createPortsManager({ownPid:2147483640,projects:async()=>[{id:'test',name:'Disposable test',root:cwd,ports:[{port,label:'test server'}]}]})
  const row=(await manager.list()).rows.find(row=>row.pid===child.pid && row.port===port)
  assert.ok(row?.token)
  const result=await manager.stop(row.token,false)
  assert.equal(result.stopped,true)
  assert.equal(child.signalCode,'SIGTERM')
})

test('catalog includes every DevDash config even without a running dashboard',async t=>{
  const {mkdtemp,mkdir,writeFile,rm}=await import('node:fs/promises')
  const {tmpdir}=await import('node:os');const {join}=await import('node:path')
  const {readProjects}=await import('./system.mjs')
  const root=await mkdtemp(join(tmpdir(),'qg-port-catalog-'));t.after(()=>rm(root,{recursive:true,force:true}))
  for(const [id,port] of [['dev-launcher',4514],['dev-b',4534]]){
    await mkdir(join(root,id))
    await writeFile(join(root,id,'devdash.config.json'),JSON.stringify({name:id,serverPort:port+10000,ports:[{port,label:'legacy'},{port:-1,label:'invalid'}]}))
  }
  const projects=await readProjects(root)
  assert.deepEqual(projects.map(p=>p.id),['dev-launcher','dev-b'])
  assert.deepEqual(projects.map(p=>p.ports.map(row=>row.port)),[[4514,14514],[4534,14534]])
})
