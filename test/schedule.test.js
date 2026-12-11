import { test } from 'node:test';
import assert from 'node:assert/strict';
import { schedule, validateLibrary, guideWindow } from '../server/schedule.js';
const media = [
  { id:'show', title:'A show', kind:'program', duration:120, url:'/media/show.mp4', format:'mp4' },
  { id:'ad', title:'An ad', kind:'commercial', duration:30, url:'/media/ad.mp4', format:'mp4' },
  { id:'bump', title:'Station ID', kind:'bumper', duration:10, url:'/media/bump.mp4', format:'mp4' }
];
const channel = { id:'one', name:'One', number:2, epoch:1000, playlist:['show','ad','bump'] };
test('tuning joins the current show and preserves commercial / bumper order',()=>{
  const slots=schedule(channel,media,1110,4);
  assert.deepEqual(slots.map(s=>s.id),['show','ad','bump','show']);
  assert.equal(slots[0].offset,110);
  assert.equal(slots[1].start,1120);
  assert.equal(slots[2].start,1150);
  assert.equal(slots[3].start,1160);
});
test('exact boundary and multi-day wrap stay on the shared clock',()=>{
  assert.equal(schedule(channel,media,1120,1)[0].id,'ad');
  const slot=schedule(channel,media,1000+160*100000+125,1)[0];
  assert.equal(slot.id,'ad'); assert.equal(slot.offset,5);
});
test('empty channel stays off air; clock before epoch remains deterministic',()=>{
  assert.deepEqual(schedule({...channel,playlist:[]},media,1100),[]);
  assert.equal(schedule(channel,media,999,1)[0].id,'bump');
  assert.equal(schedule(channel,media,999,1)[0].offset,9);
});
test('invalid catalog edits cannot leave dangling lineup references',()=>{
  assert.equal(validateLibrary({media,channels:[channel]}).media.length,3);
  assert.throws(()=>validateLibrary({media:media.slice(0,1),channels:[channel]}),/missing/);
  assert.throws(()=>validateLibrary({media:[{...media[0],duration:0}],channels:[]}),/Duration/);
  assert.throws(()=>validateLibrary({media,channels:[channel,{...channel,id:'two'}]}),/numbers/);
});

test('EPG covers the whole timeline through short breaks and repeated occurrences', () => {
  const repeated = {...channel, playlist:['show','ad','show','bump']};
  const listings = guideWindow(repeated, media, 1140, 6540);
  assert.equal(listings[0].id, 'ad');
  assert.equal(listings[0].start, 1120);
  assert.ok(listings.at(-1).end >= 6540);
  for (let i=1;i<listings.length;i++) assert.equal(listings[i].start, listings[i-1].end);
  for (const slot of listings) {
    const live = schedule(repeated, media, Math.max(1140,slot.start)+0.001,1)[0];
    assert.equal(slot.id, live.id); assert.equal(slot.start, live.start);
  }
  assert.deepEqual(guideWindow({...channel,playlist:[]}, media, 1140,6540), []);
});

test('EPG bounds pathological tiny clips and carries compact movie details', () => {
  const tiny={...media[0],duration:0.01,year:1994,description:'A movie',genres:['Drama'],posterUrl:'/media/poster.jpg',subtitleTracks:[{}],technical:{large:'probe data'}};
  const listings=guideWindow({...channel,playlist:['show']},[tiny],1100,6500);
  assert.equal(listings.length,2001);
  assert.equal(listings.at(-1).kind,'continuation'); assert.equal(listings.at(-1).end,6500);
  assert.equal(listings[0].year,1994); assert.equal(listings[0].hasSubtitles,true);
  assert.equal(listings[0].technical,undefined); assert.equal(listings[0].url,undefined);
});
