import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {normalizePlaybackInput,playbackClient} from '../server/playback.js';

test('Roku relaunches replace their own stream without taking another TV’s slot',()=>{
  const first=playbackClient({clientid:'roku-launch1'},'192.168.50.77');
  const relaunched=playbackClient({clientId:'roku-launch2'},'192.168.50.77');
  assert.equal(first.clientId,relaunched.clientId);
  assert.notEqual(first.clientId,playbackClient({clientId:'roku-launch1'},'192.168.50.70').clientId);
  assert.equal(playbackClient({clientId:'browser-tab'},'192.168.50.77').clientId,'browser-tab');
});

test('playback accepts native BrightScript lowercase keys as well as browser keys',async t=>{
  const dir=await mkdtemp(path.join(tmpdir(),'home-cable-roku-contract-'));
  const libraryPath=path.join(dir,'library.json');
  // Remote URLs are planned without fetching the source. This test isolates
  // the Roku/server JSON contract from media codecs and network availability.
  await writeFile(libraryPath,JSON.stringify({revision:0,media:[{id:'movie',title:'Test movie',kind:'program',duration:120,url:'http://127.0.0.1:1/movie.mp4',format:'mp4'}],channels:[{id:'one',name:'One',number:2,epoch:0,playlist:['movie']}]}));
  const child=spawn(process.execPath,['server/index.js'],{env:{...process.env,PORT:'0',LIBRARY_FILE:libraryPath,MEDIA_DIR:dir,AUTO_IMPORT:'0',MEDIA_ENRICHMENT:'0'},stdio:['ignore','pipe','pipe']});
  t.after(async()=>{if(child.exitCode===null&&child.signalCode===null){const exited=once(child,'exit');child.kill();await exited;}await rm(dir,{recursive:true,force:true});});
  const base=await new Promise((resolve,reject)=>{let output='';const timer=setTimeout(()=>reject(Error('Startup timed out')),10000);child.stdout.on('data',c=>{output+=c;const match=/HOME CABLE: (http:\/\/localhost:\d+)/.exec(output);if(match){clearTimeout(timer);resolve(match[1]);}});child.on('error',reject);});
  for(const input of [{itemid:'movie',clientid:'roku-client',requestkey:'native',offset:42},{itemId:'movie',clientId:'browser-client',requestKey:'browser',offset:42}]){
    const response=await fetch(base+'/api/playback',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(input)});
    assert.equal(response.status,200);const plan=await response.json();assert.equal(plan.itemId,'movie');assert.equal(plan.position,42);assert.equal(plan.requestKey,input.requestKey??input.requestkey);
  }
  const released=await fetch(base+'/api/playback/release',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({clientid:'roku-client'})});assert.equal(released.status,200);
  assert.equal(normalizePlaybackInput({itemId:'canonical',itemid:'other'}).itemId,'canonical');
  assert.throws(()=>normalizePlaybackInput(null),/request object/);assert.throws(()=>normalizePlaybackInput([]),/request object/);
});
