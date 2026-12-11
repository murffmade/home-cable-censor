import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {schedule,guideWindow,validateLibrary} from '../server/schedule.js';
import {preserveBroadcastPosition} from '../public/broadcast.js';
import {promoId,promoTitle} from '../public/auto-promos.js';
import {createPromoService} from '../server/auto-promos.js';

const settings={enabled:true,voiceId:'testVoice12345',voiceName:'Narrator',tone:'playful'};
const tape=(id,title=id,duration=60)=>({id,title,kind:'program',duration,url:`/media/${id}.mp4`,format:'mp4'});
const media=[tape('a'),tape('b'),{...tape('ad','Ad',10),kind:'commercial'},{...tape('bumper','Station',9),kind:'bumper'}];
const channel={id:'test',number:2,name:'Test Channel',epoch:1000,playlist:['a','b'],autoPromos:settings};

test('promos precede their actual next program and share one clock across tuning, guide, wraparound, and restart',()=>{
  const c={...channel,autoBreaks:{enabled:true,commercialCount:1,bumperPlacement:'after'}};
  const slots=schedule(c,media,1000,24);
  for(let i=0;i<slots.length-1;i++)if(slots[i].generatedPromo){assert.equal(slots[i].promoTargetId,slots[i+1].id);assert.equal(slots[i].end,slots[i+1].start);assert.equal(slots[i].duration,12);assert.equal(slots[i].automaticBreak,true);}
  assert.deepEqual(slots,schedule(structuredClone(c),structuredClone(media),1000,24));
  for(const row of guideWindow(c,media,1000,1400)){const actual=schedule(c,media,row.start+.01,1)[0];assert.equal(row.id,actual.id);assert.equal(row.start,actual.start);}
  assert.deepEqual(c.playlist,['a','b']);
});
test('manual breaks stay intact and edited lineups immediately change the next announcement',()=>{
  const c={...channel,playlist:['a','ad','bumper','b']},slots=schedule(c,media,1000,8);
  assert.deepEqual(slots.slice(0,6).map(s=>s.id),[promoId('test','a'),'a','ad','bumper',promoId('test','b'),'b']);
  const changed={...c,playlist:['a','b','ad','bumper']};assert.equal(schedule(changed,media,1073,1)[0].promoTargetId,'b');
});
test('turning on promos preserves the currently airing program and its position',()=>{
  const old={...channel,autoPromos:{...settings,enabled:false}},now=1025,newChannel=preserveBroadcastPosition(old,channel,media,media,now);
  const before=schedule(old,media,now,1)[0],after=schedule(newChannel,media,now,1)[0];assert.equal(after.id,before.id);assert.equal(after.offset,before.offset);
  assert.equal(promoTitle({...tape('r','CO 02 Robotech - Countdown 123ABC')}),'Robotech');
  assert.equal(promoTitle(tape('j','Jayce and the Wheeled Warriors E39')),'Jayce and the Wheeled Warriors');
});
test('calendar appointments begin at the requested time and clipped promos do not announce the wrong show',()=>{
  const begin=Date.parse('2026-11-24T19:00:00-06:00')/1000;
  const episodes=[...media,tape('e1','Show S01E01',60),tape('e2','Show S01E02',60)];
  const rule={id:'weekly',seriesKey:'show',name:'Show',seasons:null,mode:'weekly',days:[2],time:'19:00',timeZone:'America/Chicago',startDate:'2026-11-24',episodesPerBlock:2,order:'sequence'};
  const c={...channel,epoch:begin-5,seriesSchedules:[rule]};
  const clipped=schedule(c,episodes,begin-4,2);assert.equal(clipped[0].generatedPromo,true);assert.equal(clipped[0].promoTargetId,'');assert.equal(clipped[1].id,'e1');assert.equal(clipped[1].start,begin);
  const atSecond=schedule(c,episodes,begin+60,2);assert.equal(atSecond[0].promoTargetId,'e2');assert.equal(atSecond[1].id,'e2');
  assert.throws(()=>validateLibrary({media,channels:[{...c,autoPromos:{...settings,voiceId:'http://bad'}}]}),/narrator/);
});
async function fixture(t,{maxDailyCharacters=1500,fail=false}={}){
  const dir=await mkdtemp(path.join(tmpdir(),'home-cable-promos-'));let library={media:media.slice(0,2),channels:[channel]},requests=0,renders=0;
  await Promise.all(library.media.map(m=>writeFile(path.join(dir,m.id+'.mp4'),'source')));
  const config={dataDir:dir,root:dir,getLibrary:()=>library,getSources:()=>[{id:'default',path:dir}],now:()=>1000000,prewarm:false,maxDailyCharacters,credentials:()=>({key:'test-key'}),fetcher:async()=>{requests++;return fail?{ok:false,status:402}:{ok:true,arrayBuffer:async()=>Buffer.from('voice')};},render:async({output})=>{renders++;await writeFile(output,'rendered-video');}};
  const service=await createPromoService(config);
  t.after(async()=>{await service.close();await rm(dir,{recursive:true,force:true});});
  return{service,config,counts:()=>({requests,renders}),setLibrary:value=>{library=value;}};
}
test('concurrent viewers share generation; cached audio and videos survive restarts and no key enters status',async t=>{
  const f=await fixture(t);const [a,b]=await Promise.all([f.service.ensure('test','a'),f.service.ensure('test','a')]);assert.equal(a.version,b.version);assert.deepEqual(f.counts(),{requests:1,renders:1});
  await f.service.ensure('test','a');assert.equal(f.counts().requests,1);
  const restored=await createPromoService(f.config);t.after(()=>restored.close());const cached=await restored.ensure('test','a');assert.equal(cached.version,a.version);assert.equal(f.counts().requests,1);
  const plan=await f.service.plan({itemId:promoId('test','a'),offset:2,requestKey:'native'});assert.equal(plan.position,2);assert.equal(plan.format,'mp4');assert.equal(plan.requestKey,'native');assert.doesNotMatch(JSON.stringify(f.service.status('test')),/test-key/);
});
test('stale guide requests fall back to a neutral bumper instead of an incorrect up-next title',async t=>{
  const f=await fixture(t);const plan=await f.service.plan({itemId:promoId('test','b'),offset:0});const neutral=await f.service.ensure('test');assert.ok(plan.url.includes(neutral.version));
  const removed=await f.service.plan({itemId:promoId('test','missing'),offset:0});assert.ok(removed.url.includes(neutral.version));
  await assert.rejects(f.service.plan({itemId:promoId('test','a'),offset:12}),/position/);
});
test('credit failures and a daily limit use neutral fallbacks without endless paid requests',async t=>{
  const f=await fixture(t,{fail:true});const plan=await f.service.plan({itemId:promoId('test','a'),offset:0});assert.equal(plan.format,'mp4');assert.equal(f.counts().requests,1);assert.equal(f.service.status('test').paused,true);
  const limited=await fixture(t,{maxDailyCharacters:0});await limited.service.plan({itemId:promoId('test','a'),offset:0});assert.equal(limited.counts().requests,0);assert.match(limited.service.status('test').error,/limit/);
});
