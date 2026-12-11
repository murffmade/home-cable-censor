import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createLocalScanner,scanOptions,scenesFromHits} from '../server/local-scanner.js';
import {createCensor} from '../server/censor.js';
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
test('scan suggestions pad isolated shots, merge adjacent flags and validate model results',()=>{
 assert.deepEqual(scanOptions({}),{sensitivity:'balanced',pace:'standard',threshold:.5,sceneThreshold:.8,fps:1});assert.equal(scanOptions({pace:'thorough'}).fps,2);
 assert.throws(()=>scanOptions({sensitivity:'execute'}));
 assert.deepEqual(scenesFromHits([{first:1,last:1,score:.7},{first:3,last:4,score:.9},{first:12,last:13,score:.6}],15,2),[{start:0,end:6.5,action:'skip',score:.9},{start:10,end:15,action:'skip',score:.6}]);
 assert.throws(()=>scenesFromHits([{first:1,last:2,score:NaN}],10,2));
 assert.throws(()=>scenesFromHits([{first:1,last:200,score:.6}],10,2));
});
async function fixture(t,runner){
 const dir=await mkdtemp(path.join(tmpdir(),'local-scan-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 const source=path.join(dir,'test.mp4');await writeFile(source,'fixture video');
 const item={id:'fixture',title:'Fixture',kind:'program',duration:30,url:'/media/test.mp4',format:'mp4'},library={media:[item]},getSources=()=>[{id:'default',path:dir}];
 const scanner=await createLocalScanner({dataDir:dir,getSources,getLibrary:()=>library,runner,python:source,model:source});t.after(()=>scanner.close());
 return {dir,source,item,library,getSources,scanner};
}
async function done(scanner){for(let i=0;i<100;i++){const state=await scanner.status('fixture');if(!['loading','scanning'].includes(state.status))return state;await wait(10);}throw Error('Test scan timed out');}
test('local scans persist without approving or overwriting parent reviews; source replacement invalidates results',async t=>{
 const {scanner,source,dir,item,getSources}=await fixture(t,async({onProgress})=>{onProgress({device:'gpu',status:'scanning',position:15});return {frames:60,elapsed:2,hits:[{first:4,last:6,score:.8}]};});
 const censor=await createCensor({dataDir:dir,getSources,getLibrary:()=>({media:[item]})});t.after(()=>censor.close());
 await scanner.start('fixture',{});let state=await done(scanner);assert.equal(state.status,'complete');assert.equal(state.percent,100);assert.deepEqual(state.result.scenes,[{start:2,end:9,action:'skip',score:.8}]);
 assert.equal((await censor.review('fixture')).reviewed,false);assert.deepEqual((await censor.review('fixture')).scenes,[]);await assert.rejects(censor.plan(item,{offset:5}),/not been reviewed/);
 await censor.save('fixture',{reviewed:true,scenes:[{start:12,end:14,action:'mute'}]});
 await scanner.start('fixture',{});await done(scanner);const approved=await censor.review('fixture');assert.equal(approved.reviewed,true);assert.deepEqual(approved.scenes,[{start:12,end:14,action:'mute'}]);
 const reloaded=await createLocalScanner({dataDir:dir,getSources,getLibrary:()=>({media:[item]}),python:source,model:source});assert.equal((await reloaded.status('fixture')).result.scenes.length,1);await reloaded.close();
 assert.equal((await readFile(source,'utf8')),'fixture video');await writeFile(source,'replacement video');assert.equal((await scanner.status('fixture')).status,'idle');
});
test('one local scan at a time, cancellation and source mutation cannot publish partial results',async t=>{
 const {scanner,source}=await fixture(t,({signal})=>new Promise((resolve,reject)=>signal.addEventListener('abort',()=>reject(Error('aborted')),{once:true})));
 await scanner.start('fixture',{});await assert.rejects(scanner.start('fixture',{}),/Another local scan/);scanner.cancel('fixture');assert.equal((await done(scanner)).status,'cancelled');
 const other=await fixture(t,async()=>{await writeFile(source,'changed source');return {frames:1,elapsed:1,hits:[]};});await other.scanner.start('fixture',{});assert.equal((await done(other.scanner)).status,'failed');
});
test('a source changed while scanning is not cached as a complete scan',async t=>{
 let change;const f=await fixture(t,async()=>{await change();return {frames:60,elapsed:1,hits:[]};});change=()=>writeFile(f.source,'new file content');await f.scanner.start('fixture',{});await wait(30);const state=await f.scanner.status('fixture');assert.equal(state.status,'idle');
});

test('scene-level confidence keeps weaker connected footage but removes isolated weak suggestions',()=>{
 const scenes=scenesFromHits([{first:5,last:6,score:.6},{first:9,last:10,score:.9},{first:25,last:26,score:.65}],40,1,.8);
 assert.deepEqual(scenes,[{start:3,end:13,action:'skip',score:.9}]);
});
