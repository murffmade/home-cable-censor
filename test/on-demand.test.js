import {test} from 'node:test';
import assert from 'node:assert/strict';
import {onDemandDetails,onDemandChannel,onDemandChannelMedia} from '../server/on-demand.js';
import {viewerCatalog} from '../server/viewer-access.js';
const movie={id:'movie',kind:'program',title:'Movie',description:'Movie plot',posterUrl:'/poster.png',duration:100,url:'/movie.mp4'};
const episode=(id,season,number)=>({id,kind:'program',title:`Show S${season}E${number}`,url:`/Show.S${season}E${number}.mkv`,duration:50,seriesTitle:'Show',seriesPosterUrl:'/series.png',seriesDescription:'Series plot',description:`Episode ${number}`});

test('channel browsing groups series, respects selected seasons and isolates private content',()=>{
 const media=[movie,episode('one','01','01'),episode('two','02','01'),{...movie,id:'private',private:true},{...movie,id:'ad',kind:'commercial'}];
 const library={media,channels:[{id:'normal',playlist:['movie','private','ad'],seriesSchedules:[{id:'rule',seriesKey:'show',seasons:[1]}]},{id:'hidden',adult:true,playlist:['private']}]};
 assert.deepEqual(onDemandChannel(library,'normal').items.map(i=>i.title),['Movie','Show']);
 assert.deepEqual(onDemandChannelMedia(library,'normal').map(i=>i.id),['movie','one']);
 assert.deepEqual(onDemandDetails(onDemandChannelMedia(library,'normal'),'one').seasons.map(s=>s.number),[1]);
 assert.deepEqual(onDemandChannel(library,'hidden').items.map(i=>i.id),['private']);
 assert.equal(onDemandChannel(library,'missing'),null);
 const kids=viewerCatalog({...library,channels:[...library.channels,{id:'mature',mature:true,playlist:['one']}]});
 assert.equal(onDemandChannel(kids,'hidden'),null);
 assert.equal(onDemandChannel(kids,'mature'),null);
 // The private item aliases the movie URL: neither alias may leak into kids' browsing.
 assert.deepEqual(onDemandChannel(kids,'normal').items,[]);
});
test('on-demand movies expose artwork and playback ID without changing the library',()=>{
  const media=[movie],before=JSON.stringify(media),details=onDemandDetails(media,'movie');
  assert.equal(details.type,'movie');assert.equal(details.item.id,'movie');assert.equal(details.posterUrl,'/poster.png');assert.equal(details.requestedId,'movie');assert.equal(JSON.stringify(media),before);
});
test('on-demand series open the current episode and offer naturally ordered seasons including specials',()=>{
  const media=[episode('later','02','02'),episode('special','00','01'),episode('current','02','01'),episode('first','01','01'),movie];
  const details=onDemandDetails(media,'current');assert.equal(details.type,'series');assert.equal(details.title,'Show');assert.equal(details.currentSeason,2);assert.equal(details.currentId,'current');assert.equal(details.posterUrl,'/series.png');
  assert.deepEqual(details.seasons.map(s=>s.number),[0,1,2]);assert.equal(details.seasons[0].title,'Specials');assert.deepEqual(details.seasons[2].episodes.map(e=>e.id),['current','later']);assert.equal(details.seasons[2].episodes[0].description,'Episode 01');
});
test('on-demand rejects missing videos and commercials rather than opening an unrelated title',()=>{
  assert.equal(onDemandDetails([movie],'missing'),null);assert.equal(onDemandDetails([{...movie,kind:'commercial'}],'movie'),null);
});
