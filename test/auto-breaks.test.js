import {test} from 'node:test';
import assert from 'node:assert/strict';
import {compileBroadcast,broadcastSlots,preserveBroadcastPosition} from '../public/broadcast.js';
import {schedule,guideWindow,validateLibrary} from '../server/schedule.js';
const item=(id,kind,duration)=>({id,title:id,kind,duration,url:`/media/${id}.mp4`,format:'mp4'});
const media=[item('show1','program',120),item('show2','program',180),item('ad1','commercial',30),item('ad2','commercial',20),item('ad3','commercial',40),item('bump1','bumper',10),item('bump2','bumper',5)];
const settings={enabled:true,commercialCount:2,bumperPlacement:'after',commercialIds:null,bumperIds:null};
const channel={id:'one',number:2,name:'One',epoch:1000,playlist:['show1','show2'],autoBreaks:settings};

test('automatic breaks follow shows and wrap the channel; guides and tuning share one clock',()=>{
  const slots=schedule(channel,media,1000,16);
  assert.deepEqual(slots.slice(0,5).map(s=>s.kind),['program','commercial','commercial','bumper','program']);
  assert.equal(slots[0].automaticBreak,undefined);assert.equal(slots[1].automaticBreak,true);
  assert.notEqual(slots[1].id,slots[2].id);
  const grid=guideWindow(channel,media,1000,2500);
  for(const slot of grid){const actual=schedule(channel,media,slot.start+0.001,1)[0];assert.equal(actual.id,slot.id);assert.equal(actual.start,slot.start);assert.equal(actual.automaticBreak,slot.automaticBreak);}
  const boundary=schedule(channel,media,slots[1].start,1)[0];assert.equal(boundary.id,slots[1].id);assert.equal(boundary.offset,0);
  assert.deepEqual(channel.playlist,['show1','show2'],'saved lineup never acquires generated clips');
});
test('one-show channels eventually use every clip, with deterministic playback after restart',()=>{
  const many=[media[0],...Array.from({length:17},(_,i)=>item(`ad${i}`,'commercial',10+i)),...media.filter(m=>m.kind==='bumper')];
  const single={...channel,playlist:['show1']};const model=compileBroadcast(single,many);
  const slots=schedule(single,many,1000,model.template.length*model.rounds);
  assert.equal(new Set(slots.filter(s=>s.kind==='commercial').map(s=>s.id)).size,17);
  assert.equal(new Set(slots.filter(s=>s.kind==='bumper').map(s=>s.id)).size,2);
  const far=1000+model.cycle*100000+125;
  assert.deepEqual(schedule(single,many,far,12),schedule(structuredClone(single),structuredClone(many),far,12));
  assert.equal(schedule(single,many,far,1)[0].kind,'commercial');
});
test('manual breaks are preserved without doubling and empty pools never make a show go off air',()=>{
  const manual={...channel,playlist:['show1','ad1','bump1','show2','ad2']};
  assert.equal(compileBroadcast(manual,media).gaps,0);
  assert.ok(schedule(manual,media,1000,20).every(s=>!s.automaticBreak));
  const noClips=media.filter(m=>m.kind==='program');
  assert.deepEqual(schedule(channel,noClips,1000,2).map(s=>s.id),['show1','show2']);
  assert.equal(compileBroadcast(channel,noClips).warnings.length,2);
  assert.deepEqual(schedule({...channel,playlist:[]},media,1000),[]);
  assert.ok(schedule({...channel,autoBreaks:{...settings,enabled:false}},media,1000,4).every(s=>s.kind==='program'));
});
test('per-channel clip choices, bumper positions, and missing or retyped clips are respected',()=>{
  for(const [placement,kinds] of [['none',['program','commercial','program']],['before',['program','bumper','commercial','program']],['after',['program','commercial','bumper','program']],['both',['program','bumper','commercial','bumper','program']]]){
    const c={...channel,autoBreaks:{...settings,commercialCount:6,bumperPlacement:placement,commercialIds:['ad2'],bumperIds:['bump2']}};
    const slots=schedule(c,media,1000,kinds.length);assert.deepEqual(slots.map(s=>s.kind),kinds);
    assert.ok(slots.filter(s=>s.kind==='commercial').every(s=>s.id==='ad2'));assert.ok(slots.filter(s=>s.kind==='bumper').every(s=>s.id==='bump2'));
  }
  const missing={...channel,autoBreaks:{...settings,commercialIds:['deleted','show1'],bumperIds:[]}};
  assert.ok(schedule(missing,media,1000,4).every(s=>s.kind==='program'));
  const zero={...channel,autoBreaks:{...settings,commercialCount:0,bumperPlacement:'none'}};
  assert.ok(schedule(zero,media,1000,4).every(s=>s.kind==='program'));
});
test('settings, pool imports, and new shows preserve the program already on air',()=>{
  const plain={...channel,epoch:0,autoBreaks:{...settings,enabled:false}};const now=1795500125;
  const old=schedule(plain,media,now,1)[0];const enabled=preserveBroadcastPosition(plain,{...plain,autoBreaks:settings},media,media,now);
  const current=schedule(enabled,media,now,1)[0];assert.equal(current.id,old.id);assert.ok(Math.abs(current.offset-old.offset)<0.00001);
  const extended=[...media,item('show3','program',500),item('new-ad','commercial',25)];
  const next=preserveBroadcastPosition(enabled,{...enabled,playlist:[...enabled.playlist,'show3']},media,extended,now);
  const after=schedule(next,extended,now,1)[0];assert.equal(after.id,current.id);assert.ok(Math.abs(after.offset-current.offset)<0.00001);
});
test('large lineups share their base template instead of duplicating thousands of rotations',()=>{
  const base=[...Array(9998).fill('ad1'),'show1','show2'];
  const many=[...media,...Array.from({length:10000},(_,i)=>item(`extra${i}`,'commercial',2))];
  const c={...channel,playlist:base};const model=compileBroadcast(c,many);
  assert.ok(model.rounds>1000);assert.ok(model.template.length<10020);
  assert.equal(schedule(c,many,1795500125,2).length,2);
});
test('invalid break settings are rejected while deleted custom IDs remain harmless',()=>{
  const check=autoBreaks=>validateLibrary({media,channels:[{...channel,autoBreaks}]});check(settings);
  for(const patch of [{commercialCount:7},{commercialCount:-1},{commercialCount:1.5},{bumperPlacement:'random'},{enabled:'yes'},{commercialIds:'all'},{bumperIds:['x','x']}])assert.throws(()=>check({...settings,...patch}),/automatic break/i);
  check({...settings,commercialIds:['removed']});
});
