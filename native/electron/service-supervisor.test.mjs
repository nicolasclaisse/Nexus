import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { createServerSupervisor } from './service-supervisor.mjs'

class Child extends EventEmitter {
  constructor(pid){super();this.pid=pid;this.exitCode=null;this.signalCode=null;this.signals=[]}
  kill(signal){this.signals.push(signal);this.signalCode=signal;this.emit('exit',null,signal);return true}
}
test('server restarts coalesce and preserve the original port',async()=>{
  const children=[],ports=[]
  const api=createServerSupervisor({spawn:port=>{const child=new Child(100+children.length);children.push(child);ports.push(port);queueMicrotask(()=>child.emit('message',{port:port||54321}));return child}})
  assert.equal(await api.start(),'http://127.0.0.1:54321')
  const original=api.state().pid
  const a=api.restart(),b=api.restart();assert.equal(a,b)
  assert.equal(await a,'http://127.0.0.1:54321')
  assert.notEqual(api.state().pid,original);assert.deepEqual(ports,[0,54321]);assert.deepEqual(children[0].signals,['SIGTERM'])
  await api.stop();assert.equal(api.state().status,'stopped')
})
test('unexpected child exit is observable and can be recovered manually',async()=>{
  const children=[]
  const api=createServerSupervisor({spawn:port=>{const child=new Child(100+children.length);children.push(child);queueMicrotask(()=>child.emit('message',{port:port||55555}));return child}})
  await api.start();children[0].kill('SIGTERM');assert.equal(api.state().status,'stopped')
  await api.restart();assert.equal(api.state().status,'running');assert.equal(children.length,2);await api.stop()
})
test('startup failure terminates only the owned child and permits retry',async()=>{
  let fail=true;const children=[]
  const api=createServerSupervisor({startTimeout:15,spawn:port=>{const child=new Child(100+children.length);children.push(child);if(!fail)queueMicrotask(()=>child.emit('message',{port:port||55555}));return child}})
  await assert.rejects(api.start(),/démarrage/);assert.deepEqual(children[0].signals,['SIGTERM'])
  fail=false;await api.start();assert.equal(api.state().status,'running');await api.stop()
})
test('a different port after restart is rejected rather than adopting another origin',async()=>{
  let calls=0;const children=[]
  const api=createServerSupervisor({spawn:()=>{const child=new Child(100+calls++);children.push(child);queueMicrotask(()=>child.emit('message',{port:calls===1?55555:55556}));return child}})
  await api.start();await assert.rejects(api.restart(),/invalide/);assert.deepEqual(children[1].signals,['SIGTERM'])
})

test('a frozen owned server is force-terminated after the grace period',async()=>{
  const children=[]
  const api=createServerSupervisor({stopTimeout:10,spawn:port=>{
    const child=new Child(100+children.length)
    child.kill=signal=>{child.signals.push(signal);if(signal==='SIGKILL'){child.signalCode=signal;child.emit('exit',null,signal)}return true}
    children.push(child);queueMicrotask(()=>child.emit('message',{port:port||55555}));return child
  }})
  await api.start();await api.restart()
  assert.deepEqual(children[0].signals,['SIGTERM','SIGKILL']);assert.deepEqual(children[1].signals,[])
  await api.stop()
})
