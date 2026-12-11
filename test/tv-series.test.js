import {test} from 'node:test';
import assert from 'node:assert/strict';
import {televisionSeries,seriesEpisodes,episodeInfo} from '../public/tv-series.js';
import {wallTime} from '../public/weekly-schedule.js';
import {schedule,guideWindow,validateLibrary} from '../server/schedule.js';
import {compileBroadcast,broadcastEntries} from '../public/broadcast.js';
const item=(id,name,duration=1200)=>({id,title:name,originalFilename:name+'.mkv',kind:'program',url:'/media/'+id+'.mkv',format:'mkv',duration});
const media=[item('movie','Movie',7200),item('a1','Show.Name.S01E01.Pilot'),item('a2','Show.Name.S01E02.Second'),item('a3','Show.Name.S02E01.Return'),item('b1','Other Show 1x01 Pilot'),{...item('ad','Commercial',30),kind:'commercial'}];
const rule={id:'rule',seriesKey:'show name',name:'Show Name',seasons:null,mode:'weekly',days:[1,2,3,4,5],time:'19:00',timeZone:'America/Chicago',startDate:'2026-11-23',episodesPerBlock:1,order:'sequence'};
const channel={id:'test',name:'Test',number:2,epoch:0,playlist:['movie'],seriesSchedules:[rule]};
const at=text=>Date.parse(text)/1000;
test('series detection groups actual episode filenames, preserves names, and orders seasons naturally',()=>{
  const groups=televisionSeries(media);assert.deepEqual(groups.map(g=>g.name),['Other Show','Show Name']);
  assert.deepEqual(seriesEpisodes({...rule,seasons:[2]},media).map(i=>i.id),['a3']);
  assert.equal(episodeInfo(item('x','Halt.and.Catch.Fire.S01E01')).name,'Halt and Catch Fire');
  assert.equal(episodeInfo(item('x','Star.Trek.Tng.S02e01')).name,'Star Trek Tng');
  assert.equal(episodeInfo(item('x','Making Show Name')),null);
  assert.deepEqual(seriesEpisodes(rule,[...media,item('new','Show Name S03E01')]).map(i=>i.id),['a1','a2','a3','new']);
  assert.deepEqual(seriesEpisodes({...rule,seasons:[1]},[...media,item('new','Show Name S03E01')]).map(i=>i.id),['a1','a2']);
});
test('weekday appointments play successive episodes, persist across restarts, and ignore the viewer time zone',()=>{
  for(const [day,id] of [['23','a1'],['24','a2'],['25','a3'],['26','a1']]){
    const time=at(`2026-11-${day}T19:00:25-06:00`),slot=schedule(channel,media,time,1)[0];assert.equal(slot.id,id);assert.equal(slot.offset,25);
    assert.deepEqual(schedule(structuredClone(channel),structuredClone(media),time,1),[slot]);
  }
  const weekend=schedule(channel,media,at('2026-11-28T19:00:00-06:00'),1)[0];assert.equal(weekend.id,'movie');
});
test('calendar boundaries clip filler correctly and do not change playback keys on successive refreshes',()=>{
  const begin=at('2026-11-23T19:00:00-06:00'),before=schedule(channel,media,begin-10,2);
  assert.equal(before[0].id,'movie');assert.equal(before[0].end,begin);assert.equal(before[1].id,'a1');
  const end=begin+1200,after=schedule(channel,media,end+10,1)[0],later=schedule(channel,media,end+13,1)[0];
  assert.equal(after.id,'movie');assert.equal(after.start,end);assert.equal(after.start,later.start);assert.equal(after.end,later.end);assert.equal(later.offset-after.offset,3);
  const grid=guideWindow(channel,media,begin-600,begin+3600);
  for(const slot of grid){const tuned=schedule(channel,media,slot.start+0.01,1)[0];assert.equal(tuned.id,slot.id);assert.equal(tuned.start,slot.start);assert.equal(tuned.end,slot.end);}
});
test('series-only channels stay off air outside appointments and expose future runs to the guide',()=>{
  const c={...channel,playlist:[]},begin=at('2026-11-23T19:00:00-06:00');assert.deepEqual(schedule(c,media,begin-10,2),[]);
  assert.equal(schedule(c,media,begin+1,1)[0].id,'a1');assert.deepEqual(schedule(c,media,begin+1300,1),[]);
  assert.equal(guideWindow(c,media,begin-10,begin+2000)[0].id,'a1');
});
test('overnight blocks, multi-episode runs, and automatic commercial breaks use one shared clock',()=>{
  const c={...channel,seriesSchedules:[{...rule,time:'23:50',episodesPerBlock:2}],autoBreaks:{enabled:true,commercialCount:1,bumperPlacement:'none'}};
  const start=at('2026-11-23T23:50:00-06:00');const slots=schedule(c,media,start,5);
  assert.deepEqual(slots.slice(0,4).map(i=>i.id),['a1','ad','a2','ad']);assert.equal(schedule(c,media,start+1300,1)[0].id,'a2');
  assert.equal(slots[1].automaticBreak,true);
});
test('DST uses the first repeated time and advances skipped times; weekly blocks keep local air times',()=>{
  const day=text=>Date.parse(text+'T00:00:00Z')/86400000;
  assert.equal(wallTime(day('2026-11-01'),'01:30','America/Chicago'),at('2026-11-01T01:30:00-05:00'));
  assert.equal(wallTime(day('2026-03-08'),'02:30','America/Chicago'),at('2026-03-08T03:30:00-05:00'));
  assert.equal(wallTime(day('2026-03-09'),'19:00','America/Chicago'),at('2026-03-09T19:00:00-05:00'));
});
test('automatic rotation includes selected seasons once without duplicating manual episodes',()=>{
  const c={...channel,playlist:['a1','movie'],seriesSchedules:[{...rule,mode:'rotation',seasons:[1]}]};
  assert.deepEqual(schedule(c,media,0,4).map(i=>i.id),['movie','a1','a2','movie']);
  assert.deepEqual(c.playlist,['a1','movie']);
});
test('overlaps have deterministic priority and schedule validation rejects invalid or duplicate rules',()=>{
  const c={...channel,seriesSchedules:[rule,{...rule,id:'second',seriesKey:'other show',name:'Other Show',time:'19:10'}]};
  assert.equal(schedule(c,media,at('2026-11-23T19:15:00-06:00'),1)[0].id,'a1');
  validateLibrary({media,channels:[channel]});
  for(const patch of [{days:[]},{days:[8]},{time:'25:00'},{timeZone:'Mars/Olympus'},{startDate:'2026-02-30'},{seasons:[]},{episodesPerBlock:5}])assert.throws(()=>validateLibrary({media,channels:[{...channel,seriesSchedules:[{...rule,...patch}]}]}));
  assert.throws(()=>validateLibrary({media,channels:[{...channel,seriesSchedules:[rule,rule]}]}));
});
