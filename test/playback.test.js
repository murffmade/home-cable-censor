import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { mkdtemp,mkdir,writeFile,readFile,rm,readdir } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { scanSources } from '../server/sources.js';
import { probeDetails,resolveMediaInput } from '../server/media-details.js';
import { createPlaybackService,canPlayDirect,makeManifest,encoderArgs } from '../server/playback.js';
import { offsetSubtitles } from '../server/subtitles.js';
const execute=promisify(execFile);
async function temporary(t){const dir=await mkdtemp(path.join(tmpdir(),'home-cable-formats-'));t.after(()=>rm(dir,{recursive:true,force:true,maxRetries:10,retryDelay:100}));return dir;}
async function ffmpegAvailable(t){try{await execute(process.env.FFMPEG_PATH||'ffmpeg',['-version'],{windowsHide:true});return true;}catch{t.skip('FFmpeg is not installed.');return false;}}
const generate=(output,extra=[],duration=9)=>execute(process.env.FFMPEG_PATH||'ffmpeg',['-v','error','-f','lavfi','-i','testsrc2=size=64x48:rate=30','-f','lavfi','-i','sine=frequency=440:sample_rate=48000','-t',String(duration),...extra,'-y',output],{windowsHide:true,maxBuffer:1024*1024});

test('travel streaming caps resolution and bitrate without changing home quality',()=>{
 const home=encoderArgs('input',{},0,'output'),travel=encoderArgs('input',{},0,'output','travel');
 assert.match(home[home.indexOf('-vf')+1],/min\(1920/);assert.equal(home[home.indexOf('-maxrate')+1],'5M');
 assert.match(travel[travel.indexOf('-vf')+1],/min\(1280/);assert.match(travel[travel.indexOf('-vf')+1],/min\(720/);assert.equal(travel[travel.indexOf('-maxrate')+1],'2500k');
});

test('travel playback converts a directly playable MP4 into a lower resolution HLS stream',async t=>{
 if(!await ffmpegAvailable(t))return;
 const dir=await temporary(t),videos=path.join(dir,'videos');await mkdir(videos);
 await generate(path.join(videos,'travel.mp4'),['-vf','scale=1920:1080','-c:v','libx264','-preset','ultrafast','-c:a','aac'],5);
 const service=await createPlaybackService({dataDir:dir,getSources:()=>[{id:'default',path:videos}]});t.after(()=>service.close());
 const plan=await service.plan({id:'travel',url:'/media/travel.mp4',format:'mp4',duration:5},{offset:0,clientId:'remote-test',quality:'travel'});
 assert.equal(plan.format,'hls');const info=await probeDetails(await service.segment(plan.sessionId,0));
 assert.equal(info.technical.height,720);assert.ok(info.technical.width<=1280);assert.equal(info.technical.videoCodec,'h264');
 await service.release('remote-test');
});

test('scanner finds all audited containers, groups DVD parts, and excludes download/playlist components',async t=>{
  const dir=await temporary(t);await mkdir(path.join(dir,'segments'));
  for(const name of ['movie.MKV','movie.mp4','legacy.AVI','phone.m4v','VTS_01_1.VOB','VTS_01_2.VOB','VIDEO_TS.VOB','VTS_01_0.VOB','VTS_01_0.IFO','VTS_01_0.BUP','download.dat','download.parts','recording.ts','segments/chunk.ts','stream.m3u8'])await writeFile(path.join(dir,name),name==='stream.m3u8'?'#EXTM3U\nsegments/chunk.ts\n':'fixture');
  const {files}=await scanSources([{id:'default',name:'Test',path:dir}]);
  assert.equal(files.length,7);assert.equal(files.find(f=>f.name==='movie.MKV').format,'mkv');assert.equal(files.find(f=>f.name==='phone.m4v').format,'mp4');assert.ok(files.some(f=>f.name==='recording.ts'));
  assert.equal(files.find(f=>f.name==='VTS_01_1.VOB').sourceParts.length,2);assert.ok(!files.some(f=>/\.dat$|\.parts$|chunk|VIDEO_TS|_0\./i.test(f.name)));
});
test('direct playback is conservative about codecs, bit depth, resolution, and audio',()=>{
  const item={url:'/media/movie.mp4'},technical={videoCodec:'h264',pixelFormat:'yuv420p',width:1920,height:1080,audio:[{codec:'aac',channels:2,language:'eng',streamIndex:1}]};
  assert.equal(canPlayDirect(item,technical),true);assert.equal(canPlayDirect({...item,url:'/media/movie.m4v'},technical),true);
  for(const patch of [{videoCodec:'hevc'},{pixelFormat:'yuv420p10le'},{width:3840},{audio:[{codec:'dts',channels:6}]}])assert.equal(canPlayDirect(item,{...technical,...patch}),false);
  assert.equal(canPlayDirect({...item,url:'/media/movie.mkv'},technical),false);
  const manifest=makeManifest('id',9.5);assert.match(manifest,/#EXT-X-PLAYLIST-TYPE:VOD/);assert.match(manifest,/#EXTINF:1\.500000/);assert.equal((manifest.match(/#EXTINF/g)||[]).length,3);
});
test('subtitles are rebased for a channel joined in the middle of a converted file',()=>{
  const shifted=offsetSubtitles('WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nPast\n\n00:00:03.000 --> 00:00:05.000\nOverlap\n\n00:00:06.000 --> 00:00:07.000\nFuture\n',4);
  assert.ok(!shifted.includes('Past'));assert.match(shifted,/00:00:00\.000 --> 00:00:01\.000/);assert.match(shifted,/00:00:02\.000 --> 00:00:03\.000/);assert.throws(()=>offsetSubtitles('WEBVTT',-1),/Invalid/);
});

test('HEVC 10-bit MKV and Xvid AVI produce playable H.264/AAC segments at the requested offset',async t=>{
  if(!await ffmpegAvailable(t))return;
  const dir=await temporary(t), videos=path.join(dir,'videos');await mkdir(videos);
  const mkv=path.join(videos,'hevc.mkv'),avi=path.join(videos,'legacy.avi');
  await generate(mkv,['-c:v','libx265','-preset','ultrafast','-pix_fmt','yuv420p10le','-x265-params','log-level=error:pools=1:frame-threads=1','-c:a','flac']);
  await generate(avi,['-c:v','mpeg4','-vtag','XVID','-q:v','4','-c:a','libmp3lame']);
  const service=await createPlaybackService({dataDir:dir,getSources:()=>[{id:'default',path:videos}],maxEncoders:1});t.after(()=>service.close());
  for(const [name,format] of [['hevc.mkv','mkv'],['legacy.avi','avi']]){
    const original=await readFile(path.join(videos,name)),item={id:name,url:'/media/'+name,format,duration:9,subtitleTracks:[{id:'caption',webUrl:'/captions.vtt',rokuUrl:'/captions.srt'}]};
    const plan=await service.plan(item,{offset:4.5,clientId:'test',requestKey:'request'});assert.equal(plan.mode,'compatibility');assert.equal(plan.format,'hls');assert.equal(plan.timestampBase,4);assert.equal(plan.position,0.5);assert.equal(plan.requestKey,'request');assert.match(plan.subtitleTracks[0].webUrl,/offset=4/);
    const segment=await service.segment(plan.sessionId,0),info=await probeDetails(segment);assert.equal(info.technical.videoCodec,'h264');assert.equal(info.technical.pixelFormat,'yuv420p');assert.equal(info.technical.audio[0].codec,'aac');assert.equal(info.technical.audio[0].channels,2);assert.match(service.manifest(plan.sessionId),/#EXT-X-ENDLIST/);
    await service.release('test');assert.equal(service.status().sessions,0);assert.deepEqual(await readFile(path.join(videos,name)),original);
  }
});

test('DVD chunks resolve as one continuous source and converter leases are bounded and cleaned up',async t=>{
  if(!await ffmpegAvailable(t))return;
  const dir=await temporary(t),videos=path.join(dir,'videos');await mkdir(videos);
  const dvd=path.join(dir,'title.vob');await generate(dvd,['-target','ntsc-dvd','-aspect','4:3'],8);
  const bytes=await readFile(dvd),split=Math.floor(bytes.length/4096)*2048;
  await writeFile(path.join(videos,'VTS_01_1.VOB'),bytes.subarray(0,split));await writeFile(path.join(videos,'VTS_01_2.VOB'),bytes.subarray(split));
  const sources=[{id:'default',path:videos,name:'DVD'}],file=(await scanSources(sources)).files[0],resolved=await resolveMediaInput(file,sources),info=await probeDetails(resolved.input);
  assert.ok(info.duration>7&&info.duration<9);assert.equal(info.technical.videoCodec,'mpeg2video');
  const service=await createPlaybackService({dataDir:dir,getSources:()=>sources,maxEncoders:1});t.after(()=>service.close());
  const plan=await service.plan({...file,id:'dvd',duration:info.duration},{offset:0,clientId:'dvd'});assert.equal((await probeDetails(await service.segment(plan.sessionId,0))).technical.videoCodec,'h264');await service.release('dvd');
  await generate(path.join(videos,'long.mkv'),['-c:v','libx264','-preset','ultrafast','-c:a','aac'],40);
  const long={id:'long',url:'/media/long.mkv',format:'mkv',duration:40};
  const first=await service.plan(long,{offset:0,clientId:'one'});await assert.rejects(service.plan(long,{offset:4,clientId:'two'}),/already converting/);
  const replacement=await service.plan(long,{offset:4,clientId:'one'});assert.notEqual(first.sessionId,replacement.sessionId);assert.equal(service.status().sessions,1);await service.release('one');assert.equal(service.status().sessions,0);assert.deepEqual(await readdir(path.join(dir,'playback')),[]);
});
