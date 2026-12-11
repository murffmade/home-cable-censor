import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {episodePatch,seriesQuery} from '../server/tv-metadata.js';
import {createMetadataService,mergeMetadata,chooseMatch} from '../server/movie-metadata.js';
import {episodeInfo,seriesEpisodes,televisionSeries} from '../public/tv-series.js';

const tape=(episode=1)=>({id:`episode-${episode}`,kind:'program',title:`Example S01E0${episode}`,originalFilename:`Example.S01E0${episode}.mkv`,url:`https://example.invalid/Example.S01E0${episode}.mkv`,format:'mkv',duration:1200});
const meta={id:'tt1234567',name:'Example',description:'A series about friendship.',poster:'https://example.invalid/poster.jpg',genres:['Comedy'],videos:[{season:1,episode:1,name:'The Beginning',overview:'Two friends meet.',released:'2014-01-02T00:00:00Z'},{season:1,episode:2,name:'The Return',overview:'An old friend returns.'}]};
test('Downton Christmas specials translate provider numbering while preserving local season order',()=>{
  const names=['Christmas at Downton Abbey','A Journey to the Highlands','The London Season','A Moorland Holiday'];
  const specials={...meta,id:'tt1606375',name:'Downton Abbey',videos:[2,3,5,6].map((number,i)=>({season:0,episode:number,name:names[i],overview:`Special ${i+1} summary.`}))};
  for(let season=2;season<=5;season++){
    const item={...tape(),title:`Downton Abbey S0${season}E09 Christmas Special`,originalFilename:`Downton.Abbey.S0${season}E09.Christmas.Special.mkv`};
    const patch=episodePatch(specials,item);assert.equal(patch.episodeTitle,names[season-2]);assert.equal(patch.description,`Special ${season-1} summary.`);assert.equal(patch.seasonNumber,season);assert.equal(patch.episodeNumber,9);assert.equal(patch.metadataStatus,'matched');
    assert.equal(episodeInfo(mergeMetadata(item,patch)).season,season);
    assert.equal(episodePatch({...specials,id:'tt9999999'},item).metadataStatus,'episode-needs-match');
    assert.equal(episodePatch(specials,{...item,originalFilename:`Downton.Abbey.S0${season}E09.mkv`}).metadataStatus,'episode-needs-match');
  }
});
test('series lookup uses explicit premiere years, folder years, and common TNG abbreviation',()=>{
  assert.deepEqual(seriesQuery('The Twilight Zone 1959'),{title:'The Twilight Zone',year:1959});
  assert.deepEqual(seriesQuery('Star Trek Tng'),{title:'Star Trek The Next Generation',year:undefined});
  assert.equal(seriesQuery('Flower Of Evil',{url:'/media/Flower%20Of%20Evil%20S01%202020%20720p/Flower.S01E01.mp4'}).year,2020);
  assert.equal(seriesQuery('Example',{url:'/media/Other%20Movie%202020/Example.S01E01.mp4'}).year,undefined);
  assert.equal(chooseMatch([{title:'Example',year:2000},{title:'Example',year:2010}],'Example'),null);
});
test('episode metadata supplies series artwork and exact episode details without changing schedule membership',()=>{
  const item=tape(),patch=episodePatch({...meta,name:'Example: The Series'},item),enriched=mergeMetadata(item,patch);
  assert.equal(enriched.title,'Example: The Series — S01E01 — The Beginning');
  assert.equal(enriched.description,'Two friends meet.');assert.equal(enriched.seriesDescription,meta.description);assert.equal(enriched.posterUrl,meta.poster);
  assert.equal(enriched.year,2014);assert.equal(episodeInfo(enriched).key,episodeInfo(item).key);
  assert.deepEqual(seriesEpisodes({seriesKey:'example',seasons:[1]},[enriched]).map(m=>m.id),[item.id]);
  assert.equal(televisionSeries([enriched])[0].name,'Example: The Series');assert.equal(enriched.duration,item.duration);
  const manual=mergeMetadata({...item,title:'My title',titleSource:'manual',description:'My summary',posterUrl:'/my.jpg',lockedFields:['description','posterUrl'],subtitleTracks:[{kind:'upload',id:'cc'}]},patch);
  assert.equal(manual.title,'My title');assert.equal(manual.description,'My summary');assert.equal(manual.posterUrl,'/my.jpg');assert.equal(manual.subtitleTracks[0].id,'cc');
  const missing=episodePatch(meta,tape(3));assert.equal(missing.metadataStatus,'episode-needs-match');assert.equal(missing.title,undefined);assert.equal(missing.description,undefined);assert.equal(missing.seriesPosterUrl,meta.poster);
});
test('TV enrichment stays offline until enabled and fetches each show once for all its episodes',async t=>{
  const dir=await mkdtemp(path.join(tmpdir(),'home-cable-tv-meta-'));t.after(()=>rm(dir,{recursive:true,force:true}));
  let library={media:[tape(1),tape(2)],channels:[]};const requests=[];
  const config={dataDir:dir,getSources:()=>[],getLibrary:()=>library,updateLibrary:async change=>{library=change(library)||library;},fetcher:async url=>{requests.push(url);return{ok:true,json:async()=>url.includes('/catalog/')?{metas:[{id:meta.id,name:meta.name,releaseInfo:'2014'}]}:{meta}};}};
  const service=await createMetadataService(config);
  const completed=async()=>{for(let i=0;i<500;i++){if(service.getState().status!=='running')return;await new Promise(r=>setTimeout(r,5));}throw Error('Metadata job timed out');};
  service.startSeries();await completed();assert.equal(requests.length,0);
  await service.saveSettings({online:true});service.startSeries();await completed();
  assert.equal(requests.length,2);assert.ok(requests.every(url=>url.includes('/series/')));assert.equal(library.media[1].episodeTitle,'The Return');assert.equal(service.getState().matched,2);
  const restored=await createMetadataService(config);await restored.seriesDetails(meta.id);assert.equal(requests.length,2,'cached series details survive restarts');
});
