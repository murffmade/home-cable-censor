import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createServerControl} from '../server/server-control.js';

test('server runtime identifies this instance, hides its token, and only accepts local authenticated shutdown',async t=>{
  const dir=await mkdtemp(path.join(tmpdir(),'home-cable-control-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  let stopped=0;
  const control=createServerControl({root:dir,dataDir:dir,getStatus:()=>({importing:false}),shutdown:async()=>{stopped++;}});
  await control.register(8787);
  const runtime=JSON.parse(await readFile(path.join(dir,'server-runtime-8787.json'),'utf8'));
  function request(method,remote,token,pathname='/api/server/shutdown'){
    let body,status;
    const res={writeHead(code){status=code;},end(text){body=JSON.parse(text);}};
    control.handle({method,socket:{remoteAddress:remote},headers:{'x-home-cable-token':token}},res,{pathname});
    return {status,body};
  }
  const health=request('GET','192.168.1.3','','/api/server/status');assert.equal(health.body.application,'home-cable');assert.equal(health.body.instance,runtime.instance);assert.equal(health.body.token,undefined);
  assert.equal(request('POST','192.168.1.3',runtime.token).status,403);
  assert.equal(request('POST','127.0.0.1','wrong').status,403);
  assert.equal(request('POST','127.0.0.1','').status,403);
  assert.equal(request('GET','127.0.0.1',runtime.token).status,405);
  assert.equal(request('POST','127.0.0.1',runtime.token).status,202);
  assert.equal(request('POST','127.0.0.1',runtime.token).status,202);
  await new Promise(resolve=>setImmediate(resolve));assert.equal(stopped,1);
  await control.remove();await assert.rejects(readFile(path.join(dir,'server-runtime-8787.json')),e=>e.code==='ENOENT');
});

test('real server publishes control state and exits cleanly through the tray endpoint',async t=>{
  const dir=await mkdtemp(path.join(tmpdir(),'home-cable-tray-api-'));
  const child=spawn(process.execPath,['server/index.js'],{env:{...process.env,PORT:'0',LIBRARY_FILE:path.join(dir,'library.json'),MEDIA_DIR:dir,AUTO_IMPORT:'0',MEDIA_ENRICHMENT:'0'},stdio:['ignore','pipe','pipe']});
  t.after(async()=>{if(child.exitCode===null&&child.signalCode===null){const exited=once(child,'exit');child.kill();await exited;}await rm(dir,{recursive:true,force:true});});
  const base=await new Promise((resolve,reject)=>{
    let output='';const timer=setTimeout(()=>reject(Error('Server startup timed out')),10000);
    child.stdout.on('data',chunk=>{output+=chunk;const match=/HOME CABLE: (http:\/\/localhost:\d+)/.exec(output);if(match){clearTimeout(timer);resolve(match[1]);}});
    child.on('error',reject);child.stderr.on('data',chunk=>{clearTimeout(timer);reject(Error(String(chunk)));});
  });
  const runtime=JSON.parse(await readFile(path.join(dir,`server-runtime-${new URL(base).port}.json`),'utf8'));
  let response=await fetch(base+'/api/server/status');const status=await response.json();assert.equal(status.pid,child.pid);assert.equal(status.token,undefined);
  response=await fetch(base+'/api/server/shutdown',{method:'POST'});assert.equal(response.status,403);
  response=await fetch(base+'/api/server/shutdown',{method:'POST',headers:{Origin:'https://example.com','X-Home-Cable-Token':runtime.token}});assert.equal(response.status,403);
  const exited=once(child,'exit');
  response=await fetch(base+'/api/server/shutdown',{method:'POST',headers:{'X-Home-Cable-Token':runtime.token}});assert.equal(response.status,202);
  await exited;assert.equal(child.exitCode,0);await assert.rejects(readFile(path.join(dir,`server-runtime-${new URL(base).port}.json`)),e=>e.code==='ENOENT');
});
