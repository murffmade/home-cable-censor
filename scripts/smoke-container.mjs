// Run only against a dedicated test container seeded with synthetic.mp4 (24 s).
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const base=process.env.CENSOR_TEST_URL||'http://127.0.0.1:18791';
assert.ok(/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(base),'Only a loopback test container is allowed.');
const password=(await readFile(process.env.CENSOR_TEST_PASSWORD_FILE,'utf8')).trim();
const auth='Basic '+Buffer.from('parent:'+password).toString('base64');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function json(route,method='GET',body,admin=false){
 const res=await fetch(base+route,{method,headers:{...(admin?{authorization:auth}:{}),...(body?{'content-type':'application/json'}:{}),'X-Home-Cable-Catalog':'management'},...(body?{body:JSON.stringify(body)}:{})});
 const data=await res.json();assert.ok(res.ok,`${route}: ${res.status} ${data.error||''}`);return data;
}
for(let i=0;i<60;i++){try{await json('/api/server/status');break;}catch(e){if(i===59)throw e;await sleep(1000);}}
assert.equal((await fetch(base+'/api/censor/settings')).status,401);
const original=await json('/api/channel-catalog');
const item={id:'synthetic',title:'Synthetic CI fixture',kind:'program',duration:24,url:'/media/synthetic.mp4',format:'mp4'};
await json('/api/library','PUT',{revision:original.revision,media:[item],channels:[{id:'demo',number:2,name:'Demo',epoch:0,playlist:[item.id]}]});
await json('/api/censor/settings','POST',{enabled:true},true);
assert.equal((await fetch(base+item.url)).status,403);
await json('/api/censor/scan','POST',{itemId:item.id},true);
let scanned;
for(let i=0;i<120;i++){scanned=await json('/api/censor/scan?id='+item.id,'GET',undefined,true);if(!['loading','scanning'].includes(scanned.status))break;await sleep(1000);}
assert.equal(scanned.status,'complete',scanned.error);assert.equal(scanned.result.reviewed,false);assert.equal(scanned.result.frames,24);
assert.equal((await json('/api/censor/review?id='+item.id,'GET',undefined,true)).reviewed,false);
const playback=()=>fetch(base+'/api/playback',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({itemId:item.id,offset:9,clientId:'ci-device',onDemand:true})});
assert.equal((await playback()).status,403);
await json('/api/censor/review?id='+item.id,'POST',{reviewed:true,scenes:[{start:2,end:4,action:'blur'},{start:5,end:7,action:'mute'},{start:8,end:10,action:'skip'}]},true);
let prepared;
for(let i=0;i<60;i++){prepared=await json('/api/censor/prepare','POST',{itemId:item.id},true);if(prepared.ready)break;await sleep(1000);}
assert.equal(prepared.ready,true);
const response=await playback();assert.equal(response.status,200);const plan=await response.json();assert.ok(plan.censored);assert.ok(plan.position>10);
const range=await fetch(base+plan.url,{headers:{range:'bytes=0-31'}});assert.equal(range.status,206);assert.equal((await range.arrayBuffer()).byteLength,32);
await json('/api/watch-progress','POST',{itemId:item.id,position:3});assert.equal((await json('/api/watch-progress?id='+item.id)).position,3);
console.log('Container smoke passed: local scan, parent auth, review enforcement, protected render, Range playback and shared resume.');
