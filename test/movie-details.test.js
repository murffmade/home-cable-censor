import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { mkdtemp, writeFile, mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { filenameDetails, parseNfo, localDetails, subtitleTrack } from '../server/media-details.js';
import { chooseMatch, mergeMetadata, createMetadataService } from '../server/movie-metadata.js';
import { editMovie } from '../server/movie-edits.js';
import { toVtt, toSrt } from '../server/subtitles.js';

test('movie filenames become readable names without damaging numeric titles or years', () => {
  assert.deepEqual(filenameDetails('The.Bodyguard.1992.1080p.BrRip.x264.YIFY.mp4'), {title:'The Bodyguard',year:1992});
  assert.deepEqual(filenameDetails('12 Monkeys (1995) [1080p].mp4'), {title:'12 Monkeys',year:1995});
  assert.deepEqual(filenameDetails('01 Halloween - Horror 1978 Eng Subs 720p.mp4'), {title:'Halloween',year:1978});
  assert.deepEqual(filenameDetails('The_Example_Movie.mp4'), {title:'The Example Movie'});
  assert.deepEqual(filenameDetails('1984 (1984).mp4'), {title:'1984',year:1984});
});

test('NFO values decode safely and supply movie descriptions, cast, and genres', () => {
  const nfo = parseNfo('<movie><title>Example &amp; Co.</title><year>2001</year><plot><![CDATA[A <b>story</b> about movies.]]></plot><genre>Drama</genre><director>A Director</director><actor><name>Actor One</name></actor><mpaa>PG</mpaa></movie>');
  assert.equal(nfo.title,'Example & Co.'); assert.equal(nfo.year,2001); assert.equal(nfo.description,'A story about movies.'); assert.deepEqual(nfo.cast,['Actor One']); assert.deepEqual(nfo.genres,['Drama']);
});

test('subtitle conversion retains full-file timing and rejects invalid uploads', () => {
  const srt='1\r\n00:10:01,250 --> 00:10:03,500\r\nHello, world.\r\n';
  const vtt=toVtt(srt); assert.match(vtt,/WEBVTT/); assert.match(vtt,/00:10:01\.250 --> 00:10:03\.500/);
  assert.match(toSrt(vtt),/00:10:01,250 --> 00:10:03,500/);
  assert.match(toSrt('WEBVTT\n\n01:02.000 --> 01:04.000 align:start\nHello\n'),/00:01:02,000 --> 00:01:04,000/);
  assert.throws(()=>toVtt('not a subtitle'),/valid SRT/);
});

test('nearby and embedded text subtitles are discovered and manual metadata survives enrichment', async t => {
  const dir=await mkdtemp(path.join(tmpdir(),'home-cable-details-')); t.after(()=>rm(dir,{recursive:true,force:true}));
  await writeFile(path.join(dir,'Example.2001.mp4'),'video'); await writeFile(path.join(dir,'Example.2001.en.srt'),'1\n00:00:00,000 --> 00:00:01,000\nHello\n');
  await writeFile(path.join(dir,'Other Movie.en.srt'),'unrelated'); await writeFile(path.join(dir,'movie.nfo'),'<movie><title>Example Movie</title><year>2001</year><plot>A description</plot></movie>');
  const item={id:'movie',title:'Example.2001',url:'/media/Example.2001.mp4',duration:1,format:'mp4',kind:'program'};
  const details=await localDetails(item,path.join(dir,'Example.2001.mp4'),[{id:'default',path:dir}],async()=>({technical:{width:1920,height:1080},embedded:{},embeddedSubtitles:[{index:2,language:'eng',codec:'mov_text',supported:true},{index:3,language:'eng',codec:'hdmv_pgs_subtitle',supported:false}]}));
  assert.equal(details.title,'Example Movie'); assert.equal(details.description,'A description'); assert.equal(details.subtitleTracks.length,2);
  assert.ok(details.subtitleTracks.every(track=>track.language==='eng')); assert.ok(details.subtitleTracks.some(track=>track.kind==='embedded'));
  const upload=subtitleTrack(item.id,{kind:'upload',storageId:'44444444-4444-4444-4444-444444444444',language:'fre',label:'French'});
  const edited=editMovie({...item,subtitleTracks:[upload]},{title:'My preferred name',description:'My own description'});
  const merged=mergeMetadata(edited,details); assert.equal(merged.title,'My preferred name'); assert.equal(merged.description,'My own description'); assert.equal(merged.subtitleTracks.length,3); assert.equal(merged.subtitleTracks.filter(t=>t.kind==='upload').length,1);
  assert.throws(()=>editMovie(item,{title:''}),/Give this movie/); assert.throws(()=>editMovie(item,{posterUrl:'javascript:alert(1)'}),/poster URL/);
});

test('automatic lookup requires a unique title and year; ambiguity does not overwrite names', () => {
  const matches=[{title:'Example & Company',year:2001,providerId:'tt1234567'},{title:'Example & Company',year:2020,providerId:'tt2345678'}];
  assert.equal(chooseMatch(matches,'Example and Company',2001).providerId,'tt1234567');
  assert.equal(chooseMatch(matches,'Example and Company'),null); assert.equal(chooseMatch(matches,'Something Else',2001),null);
});

test('metadata service stays offline until enabled, caches mocked lookup, and preserves manual edits', async t => {
  const dir=await mkdtemp(path.join(tmpdir(),'home-cable-metadata-')); t.after(()=>rm(dir,{recursive:true,force:true}));
  const mediaDir=path.join(dir,'videos'); await mkdir(mediaDir); await writeFile(path.join(mediaDir,'Example.Movie.2001.mp4'),'video');
  let library={media:[{id:'one',title:'Example.Movie.2001',kind:'program',format:'mp4',duration:1,url:'/media/Example.Movie.2001.mp4'}],channels:[]}, requests=0;
  const fetcher=async url=>{requests++;return {ok:true,json:async()=>url.includes('/catalog/')?{metas:[{id:'tt1234567',name:'Example Movie',releaseInfo:'2001'}]}:{meta:{id:'tt1234567',name:'Example Movie',year:'2001',description:'A fictional movie.',genres:['Drama'],cast:['Example Actor'],director:['Example Director'],poster:'https://example.invalid/poster.jpg'}}};};
  const config={dataDir:dir,getSources:()=>[{id:'default',path:mediaDir}],getLibrary:()=>library,updateLibrary:async change=>{const next=change(library);if(next)library=next;},fetcher,inspect:async()=>({title:'Example Movie',year:2001,titleSource:'filename',subtitleTracks:[]})};
  const service=await createMetadataService(config);
  async function completed(){for(let i=0;i<200;i++){if(service.getState().status!=='running')return;await new Promise(r=>setTimeout(r,10));}throw Error('Metadata job timed out');}
  service.start();await completed();assert.equal(requests,0);assert.equal(library.media[0].title,'Example Movie');
  await service.saveSettings({online:true});service.start({force:true});await completed();assert.equal(library.media[0].metadataStatus,'matched');assert.equal(library.media[0].description,'A fictional movie.');assert.equal(requests,2);
  await service.search('Example Movie',2001);assert.equal(requests,2,'cached lookup avoids a second network request');
  library.media[0]=editMovie(library.media[0],{title:'My custom title',description:'Custom plot'});service.start({force:true});await completed();assert.equal(library.media[0].title,'My custom title');assert.equal(library.media[0].description,'Custom plot');
  const restored=await createMetadataService(config);await restored.search('Example Movie',2001);assert.equal(requests,3,'cache survives service restart; only the custom-title query was new');
});
