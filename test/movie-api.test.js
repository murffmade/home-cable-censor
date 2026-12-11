import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawn, execFile } from 'node:child_process';
import { once } from 'node:events';
import { promisify } from 'node:util';

test('movie edits propagate to the guide, local metadata loads, and subtitle files play through safe endpoints', async t => {
  try { await promisify(execFile)(process.env.FFPROBE_PATH || 'ffprobe',['-version'],{windowsHide:true}); } catch { t.skip('ffprobe is not installed.');return; }
  const dir=await mkdtemp(path.join(tmpdir(),'home-cable-movie-api-')), original=path.join(dir,'original'), videos=path.join(dir,'videos');
  await mkdir(original);await mkdir(videos);
  const sample=await readFile(new URL('./fixtures/one-second.mp4',import.meta.url)), file=path.join(videos,'Example.Movie.2001.1080p.mp4');
  await writeFile(file,sample);await writeFile(path.join(videos,'Example.Movie.2001.1080p.en.srt'),'1\n00:00:00,000 --> 00:00:00,900\nExample subtitle\n');
  await writeFile(path.join(videos,'movie.nfo'),'<movie><title>Example Movie</title><year>2001</year><plot>Example plot</plot><genre>Drama</genre><director>Example Director</director><actor><name>Example Actor</name></actor></movie>');
  let child;
  const stop=async()=>{if(child&&child.exitCode===null){const exited=once(child,'exit');child.kill();await exited;}};
  t.after(async()=>{await stop();await rm(dir,{recursive:true,force:true});});
  async function start(){
    child=spawn(process.execPath,['server/index.js'],{env:{...process.env,AUTO_IMPORT:'0',MEDIA_ENRICHMENT:'1',METADATA_ONLINE:'0',PORT:'0',MEDIA_DIR:original,LIBRARY_FILE:path.join(dir,'library.json')},stdio:['ignore','pipe','pipe']});
    return await new Promise((resolve,reject)=>{let out='';const timer=setTimeout(()=>reject(Error('Startup timed out')),10000);child.stdout.on('data',c=>{out+=c;const match=/HOME CABLE: (http:\/\/localhost:\d+)/.exec(out);if(match){clearTimeout(timer);resolve(match[1]);}});child.on('error',reject);child.stderr.on('data',c=>{clearTimeout(timer);reject(Error(String(c)));});});
  }
  let base=await start();
  const send=(url,method,input,headers={})=>fetch(base+url,{method,headers:{'Content-Type':'application/json',...headers},body:JSON.stringify(input)});
  let response=await send('/api/sources','POST',{path:videos});assert.equal(response.status,200);
  let catalog;
  for(let i=0;i<300;i++){catalog=await(await fetch(base+'/api/library')).json();if(catalog.media[0]?.metadataVersion===1)break;await new Promise(r=>setTimeout(r,20));}
  const item=catalog.media[0];assert.equal(item.metadataVersion,1);assert.equal(item.title,'Example Movie');assert.equal(item.year,2001);assert.equal(item.description,'Example plot');assert.deepEqual(item.cast,['Example Actor']);assert.equal(item.subtitleTracks.length,1);assert.equal(item.technical.videoCodec,'h264');
  const id=encodeURIComponent(item.id), source=(await(await fetch(base+'/api/sources')).json()).find(s=>s.id!=='default');
  response=await send('/api/channels/rewind/folder','POST',{sourceId:source.id,folder:''});assert.equal(response.status,200);
  response=await fetch(base+item.subtitleTracks[0].webUrl);assert.equal(response.status,200);assert.match(response.headers.get('content-type'),/text\/vtt/);assert.match(await response.text(),/00:00:00\.000 --> 00:00:00\.900/);
  response=await fetch(base+item.subtitleTracks[0].rokuUrl);assert.match(await response.text(),/00:00:00,000 --> 00:00:00,900/);
  response=await send(`/api/media/${id}`,'PATCH',{title:'My Proper Movie Name',year:2002,description:'My description'});assert.equal(response.status,200);
  response=await send(`/api/media/${id}/refresh`,'POST',{});assert.equal(response.status,202);
  for(let i=0;i<200;i++){const state=await(await fetch(base+'/api/metadata')).json();if(state.status!=='running')break;await new Promise(r=>setTimeout(r,10));}
  const guide=await(await fetch(base+'/api/guide')).json();assert.equal(guide.channels.find(c=>c.id==='rewind').slots[0].title,'My Proper Movie Name');
  response=await send(`/api/media/${id}/subtitles`,'POST',{name:'Example.fr.srt',text:'1\n00:00:00,100 --> 00:00:00,800\nBonjour\n'});assert.equal(response.status,200);
  const uploaded=(await response.json()).item.subtitleTracks.find(t=>t.kind==='upload');assert.equal(uploaded.language,'fre');
  response=await fetch(base+uploaded.webUrl);assert.match(await response.text(),/Bonjour/);
  response=await send(`/api/media/${id}/subtitles`,'POST',{name:'bad.srt',text:'not subtitles'});assert.equal(response.status,400);
  response=await send(`/api/media/${id}`,'PATCH',{title:'Wrong origin'},{Origin:'https://elsewhere.invalid'});assert.equal(response.status,403);
  response=await send(`/api/media/${id}`,'PATCH',{posterUrl:'javascript:alert(1)'});assert.equal(response.status,400);
  response=await fetch(base+`/api/media/${id}/matches?query=Example`);assert.equal(response.status,409,'online lookup is disabled, so no movie title leaves the test server');
  response=await fetch(base+`/api/media/${id}/subtitles/00000000000000000000.vtt`);assert.equal(response.status,404);
  await stop();base=await start();catalog=await(await fetch(base+'/api/library')).json();assert.equal(catalog.media[0].title,'My Proper Movie Name');assert.equal(catalog.media[0].description,'My description');assert.equal(catalog.media[0].subtitleTracks.length,2);
  response=await fetch(base+uploaded.rokuUrl);assert.match(await response.text(),/Bonjour/);assert.equal((await readFile(file)).length,sample.length,'video file remains unchanged');
});

test('embedded text subtitles are extracted by FFmpeg without transcoding video', async t => {
  const execute=promisify(execFile);
  try { await execute(process.env.FFMPEG_PATH||'ffmpeg',['-version'],{windowsHide:true}); } catch { t.skip('ffmpeg is not installed.');return; }
  const dir=await mkdtemp(path.join(tmpdir(),'home-cable-embedded-'));t.after(()=>rm(dir,{recursive:true,force:true}));
  const subtitle=path.join(dir,'input.srt'), output=path.join(dir,'movie.mp4');
  await writeFile(subtitle,'1\n00:00:00,000 --> 00:00:00,900\nEmbedded example\n');
  await execute(process.env.FFMPEG_PATH||'ffmpeg',['-v','error','-i',new URL('./fixtures/one-second.mp4',import.meta.url).pathname.replace(/^\/([A-Za-z]:)/,'$1'),'-i',subtitle,'-map','0:v:0','-map','1:0','-c:v','copy','-c:s','mov_text','-metadata:s:s:0','language=eng','-y',output],{windowsHide:true});
  const {probeDetails,localDetails}=await import('../server/media-details.js'),{subtitleText}=await import('../server/subtitles.js');
  const info=await probeDetails(output);assert.equal(info.embeddedSubtitles.length,1);
  const item={id:'embedded',title:'Embedded',url:'/media/movie.mp4',duration:1,kind:'program',format:'mp4'};
  const details=await localDetails(item,output,[{id:'default',path:dir}]);const track=details.subtitleTracks.find(t=>t.kind==='embedded');assert.ok(track);
  const vtt=await subtitleText(dir,item,track,[{id:'default',path:dir}],'vtt');assert.match(vtt,/Embedded example/);assert.match(vtt,/WEBVTT/);
});
