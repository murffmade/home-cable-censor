import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createCensorAdmin} from '../server/censor-admin.js';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
const request=(address,headers={})=>({socket:{remoteAddress:address},headers});
test('default parent controls stay local and reject forwarded requests',async()=>{
 const admin=await createCensorAdmin({});assert.equal(admin.configured,false);assert.equal(admin.allowed(request('127.0.0.1')),true);assert.equal(admin.allowed(request('192.168.1.10')),false);assert.equal(admin.allowed(request('127.0.0.1',{'x-forwarded-for':'192.168.1.10'})),false);
});
test('container parent controls require the configured secret on LAN and loopback',async t=>{
 const dir=await mkdtemp(path.join(tmpdir(),'censor-admin-'));t.after(()=>rm(dir,{recursive:true,force:true}));const file=path.join(dir,'parent-password.txt');await writeFile(file,'example-test-password\n');
 const admin=await createCensorAdmin({CENSOR_ADMIN_PASSWORD_FILE:file});const auth=value=>({authorization:'Basic '+Buffer.from(value).toString('base64')});
 assert.equal(admin.allowed(request('192.168.1.10')),false);assert.equal(admin.allowed(request('127.0.0.1')),false);assert.equal(admin.allowed(request('192.168.1.10',auth('parent:example-test-password'))),true);assert.equal(admin.allowed(request('192.168.1.10',auth('viewer:example-test-password'))),false);assert.equal(admin.allowed(request('192.168.1.10',auth('parent:incorrect'))),false);
 await writeFile(file,'short');await assert.rejects(createCensorAdmin({CENSOR_ADMIN_PASSWORD_FILE:file}),/12/);
});
test('parent HTTP sign-in protects reviews and preview without blocking viewer playback routes',async t=>{
 const dir=await mkdtemp(path.join(tmpdir(),'censor-admin-http-'));const file=path.join(dir,'password.txt');await writeFile(file,'example-test-password');
 const child=spawn(process.execPath,['server/index.js'],{windowsHide:true,env:{...process.env,PORT:'0',LIBRARY_FILE:path.join(dir,'library.json'),MEDIA_DIR:dir,CENSOR_ADMIN_PASSWORD_FILE:file,AUTO_IMPORT:'0',AUTO_PROMOS:'0',MEDIA_ENRICHMENT:'0'},stdio:['ignore','pipe','pipe']});
 t.after(async()=>{const ended=once(child,'exit');child.kill();await ended;await rm(dir,{recursive:true,force:true});});
 const base=await new Promise((resolve,reject)=>{let output='';const timer=setTimeout(()=>reject(Error('Startup timed out')),10000);child.stdout.on('data',d=>{output+=d;const match=/HOME CABLE: (http:\/\/localhost:\d+)/.exec(output);if(match){clearTimeout(timer);resolve(match[1]);}});child.once('error',reject);});
 let res=await fetch(base+'/api/censor/settings');assert.equal(res.status,401);assert.match(res.headers.get('www-authenticate'),/Basic/);assert.match((await res.json()).error,/Parent sign-in/);
 assert.equal((await fetch(base+'/api/censor/source?id=anything')).status,401);
 assert.equal((await fetch(base+'/api/channel-catalog')).status,200);
 const authorization='Basic '+Buffer.from('parent:example-test-password').toString('base64');
 res=await fetch(base+'/censor-admin',{headers:{authorization},redirect:'manual'});assert.equal(res.status,303);assert.equal(res.headers.get('location'),'/');
 assert.equal((await fetch(base+'/api/censor/settings',{headers:{authorization}})).status,200);
 res=await fetch(base+'/api/censor/settings',{method:'POST',headers:{authorization,'content-type':'application/json',origin:'https://evil.example'},body:'{"enabled":true}'});assert.equal(res.status,403);
 res=await fetch(base+'/api/censor/settings',{method:'POST',headers:{authorization,'content-type':'application/json',origin:base},body:'{"enabled":true}'});assert.equal(res.status,200);assert.equal((await res.json()).enabled,true);
});
