import {test} from 'node:test';
import assert from 'node:assert/strict';
import {channelTapeIds,episodeTitle} from '../public/library-series.js';
const episode=(id,title)=>({id,title,originalFilename:title+'.mkv',kind:'program',url:'/media/'+id+'.mkv',duration:1200,format:'mkv'});
test('episode rows display names separately from episode codes and release tags',()=>{
  assert.equal(episodeTitle(episode('a','Brooklyn Nine-Nine - S02E01 - Undercover')),'Undercover');
  assert.equal(episodeTitle(episode('a','Show 1x02 The Return 1080p WEB x264')),'The Return');
  assert.equal(episodeTitle(episode('a','Show S01E03')),'Episode 3');
  assert.equal(episodeTitle(episode('a','An edited episode title')),'An edited episode title');
});
test('library membership includes scheduled seasons without claiming unselected episodes',()=>{
  const media=[episode('a','Show S01E01 First'),episode('b','Show S02E01 Second'),episode('c','Other S01E01')];
  const channel={playlist:['c'],seriesSchedules:[{id:'rule',seriesKey:'show',seasons:[1],order:'sequence'}]};
  assert.deepEqual([...channelTapeIds(channel,media)].sort(),['a','c']);
  assert.deepEqual([...channelTapeIds({...channel,seriesSchedules:[{...channel.seriesSchedules[0],seasons:null}]},media)].sort(),['a','b','c']);
});
