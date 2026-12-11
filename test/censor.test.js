import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,readFile,rm,stat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {execFile,spawn} from 'node:child_process';
import {promisify} from 'node:util';
import {once} from 'node:events';
import {createCensor,validateReview,protectedPosition} from '../server/censor.js';
import {createWatchProgress} from '../server/watch-progress.js';
const exec=promisify(execFile);
test('scene validation and overlapping skip seeks remain on the source clock',()=>{
 assert.throws(()=>validateReview({reviewed:true,scenes:[{start:2,end:1,action:'blur'}]},10));
 assert.throws(()=>validateReview({reviewed:true,scenes:[{start:1,end:20,action:'mute'}]},10));
 assert.throws(()=>validateReview({reviewed:true,scenes:[{start:1,end:2,action:'execute'}]},10));
 const scenes=[{start:2,end:4,action:'skip'},{start:3,end:6,action:'skip'}];
 assert.equal(protectedPosition(3,scenes),6.15);assert.equal(protectedPosition(1,scenes),1);
});
test('rendered protection survives arbitrary frame seeking and shared resume; edits and source changes revoke old copies',async t=>{
 const dir=await mkdtemp(path.join(tmpdir(),'censor-test-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 const source=path.join(dir,'source.mp4');
 await exec('ffmpeg',['-v','error','-y','-f','lavfi','-i','testsrc2=size=160x120:rate=20:duration=8','-f','lavfi','-i','sine=frequency=1000:duration=8','-c:v','libx264','-pix_fmt','yuv420p','-c:a','aac','-shortest',source],{windowsHide:true});
 const original=await readFile(source),video={id:'movie',title:'Fixture',kind:'program',duration:8,url:'/media/source.mp4',format:'mp4'};
 const service=await createCensor({dataDir:dir,getSources:()=>[{id:'default',path:dir}],getLibrary:()=>({media:[video]})});t.after(()=>service.close());
 await service.setEnabled(true);await assert.rejects(service.plan(video,{offset:0}),/not been reviewed/);
 const scenes=[{start:1,end:2,action:'blur'},{start:3,end:4,action:'mute'},{start:5,end:6,action:'skip'}];
 await service.save('movie',{reviewed:true,scenes});
 let ready=await service.prepare('movie');for(let i=0;!ready.ready&&i<100;i++){await new Promise(r=>setTimeout(r,100));ready=await service.prepare('movie');}assert.equal(ready.ready,true);
 const plan=await service.plan(video,{offset:5.5,onDemand:true});assert.equal(plan.position,6.15);assert.equal(plan.timestampBase,0);assert.equal(plan.duration,8);
 const live=await service.plan(video,{offset:5.5});assert.equal(live.position,5.5);
 const key=plan.url.match(/([a-f0-9]{64})\.mp4$/)[1],file=path.join(service.directory,await service.authorize('movie',key));
 async function frame(file,time){const {stdout}=await exec('ffmpeg',['-v','error','-ss',String(time),'-i',file,'-frames:v','1','-f','rawvideo','-pix_fmt','gray','-'],{encoding:'buffer',maxBuffer:100000,windowsHide:true});return stdout;}
 const hidden=await frame(file,5.5);assert.ok([...hidden].every(v=>v<=3),'skip frame must be black even with direct decoder seek');
 const clear=await frame(source,1.5),blurred=await frame(file,1.5);const edges=b=>{let sum=0;for(let i=1;i<b.length;i++)if(i%160)sum+=Math.abs(b[i]-b[i-1]);return sum;};assert.ok(edges(blurred)<edges(clear)*.4,'blur must be baked into decoded pixels');
 async function sound(time){const {stdout}=await exec('ffmpeg',['-v','error','-ss',String(time),'-i',file,'-t','0.3','-vn','-f','f32le','-ac','1','-'],{encoding:'buffer',maxBuffer:100000,windowsHide:true});let peak=0;for(let i=0;i+4<=stdout.length;i+=4)peak=Math.max(peak,Math.abs(stdout.readFloatLE(i)));return peak;}
 assert.ok(await sound(3.4)<.001);assert.ok(await sound(5.4)<.001);assert.ok(await sound(.3)>.01);
 const progress=await createWatchProgress(dir);await progress.set({...video,duration:100},5.5);const secondDevice=await createWatchProgress(dir);const resumed=await service.plan(video,{offset:secondDevice.get(video.id),onDemand:true});assert.equal(resumed.position,6.15);
 assert.deepEqual(await readFile(source),original,'original file is unchanged');
 await service.save('movie',{reviewed:false,scenes});await assert.rejects(service.authorize('movie',key),/not been reviewed/);
 await service.save('movie',{reviewed:true,scenes:[]});await assert.rejects(service.authorize('movie',key),/out of date/);
 await writeFile(source,Buffer.concat([original,Buffer.from('changed')]));assert.equal((await service.review('movie')).reviewed,false);await assert.rejects(service.plan(video,{offset:0}),/not been reviewed/);
});

test('HTTP enforcement blocks originals, stale HLS and unreviewed playback while preserving Range playback',async t=>{
 const dir=await mkdtemp(path.join(tmpdir(),'censor-http-')),library=path.join(dir,'library.json');
 await exec('ffmpeg',['-v','error','-y','-f','lavfi','-i','color=red:size=160x120:duration=2','-c:v','libx264',path.join(dir,'source.mp4')],{windowsHide:true});
 await writeFile(library,JSON.stringify({media:[{id:'fixture',title:'Fixture',kind:'program',duration:2,url:'/media/source.mp4',format:'mp4'}],channels:[{id:'one',name:'One',number:2,epoch:0,playlist:['fixture']}]}));
 const child=spawn(process.execPath,['server/index.js'],{windowsHide:true,env:{...process.env,PORT:'0',LIBRARY_FILE:library,MEDIA_DIR:dir,AUTO_IMPORT:'0',AUTO_PROMOS:'0',MEDIA_ENRICHMENT:'0'},stdio:['ignore','pipe','pipe']});
 t.after(async()=>{const ended=once(child,'exit');child.kill();await ended;await rm(dir,{recursive:true,force:true});});
 const base=await new Promise((resolve,reject)=>{let output='';const timer=setTimeout(()=>reject(Error('startup timeout')),15000);child.stdout.on('data',d=>{output+=d;const m=/HOME CABLE: (http:\/\/localhost:\d+)/.exec(output);if(m){clearTimeout(timer);resolve(m[1]);}});child.once('error',reject);});
 const post=(url,body,headers={})=>fetch(base+url,{method:'POST',headers:{'content-type':'application/json',...headers},body:JSON.stringify(body)});
 assert.equal((await post('/api/censor/settings',{enabled:true},{origin:'https://evil.example'})).status,403);
 assert.equal((await post('/api/censor/settings',{enabled:true})).status,200);
 assert.equal((await fetch(base+'/api/censor/scan?id=fixture',{headers:{'x-forwarded-for':'192.168.50.20'}})).status,403);
 assert.equal((await fetch(base+'/api/censor/scan?id=fixture')).status,200);
 assert.equal((await post('/api/censor/scan',{itemId:'fixture',sensitivity:'invalid'})).status,400);
 assert.equal((await fetch(base+'/media/source.mp4')).status,403);
 assert.equal((await fetch(base+'/api/streams/00000000-0000-0000-0000-000000000000/index.m3u8')).status,403);
 assert.equal((await post('/api/playback',{itemId:'fixture',offset:0,clientId:'test'})).status,403);
 assert.equal((await post('/api/censor/review?id=fixture',{reviewed:true,scenes:[]})).status,200);
 let prepared=false;for(let i=0;i<100&&!prepared;i++){const res=await post('/api/censor/prepare',{itemId:'fixture'});prepared=(await res.json()).ready;if(!prepared)await new Promise(r=>setTimeout(r,100));}assert.ok(prepared);
 const response=await post('/api/playback',{itemId:'fixture',offset:1,clientId:'roku-test',onDemand:true}),plan=await response.json();assert.equal(response.status,200);assert.equal(plan.position,1);
 const range=await fetch(base+plan.url,{headers:{range:'bytes=0-31'}});assert.equal(range.status,206);assert.equal((await range.arrayBuffer()).byteLength,32);
 await post('/api/censor/review?id=fixture',{reviewed:false,scenes:[]});assert.equal((await fetch(base+plan.url)).status,403);
});
