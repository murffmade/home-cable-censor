import {test} from 'node:test';
import assert from 'node:assert/strict';
import {brandingDefaults,brandingPayload,brandingState,validateBranding} from '../public/channel-branding.js';
import {saveChannelLogo} from '../server/channel-logos.js';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
const execute=promisify(execFile);
const channel={name:'TEST TV',branding:{...brandingDefaults(),enabled:true,introSeconds:10,endSeconds:20,fadeSeconds:2}};
const slots=[{title:'Show',kind:'program',start:100,end:200},{title:'Advertisement',kind:'commercial',start:200,end:230},{title:'Next program',kind:'program',start:230,end:330}];
test('network logo bookends fade on the broadcast clock and Up next skips commercials',()=>{
  const payload=brandingPayload(channel,slots);
  assert.equal(payload.nextTitle,'Next program');assert.equal(payload.nextStart,230);
  assert.equal(brandingState(payload,100).logo,0);assert.equal(brandingState(payload,101).logo,0.4);
  assert.equal(brandingState(payload,105).logo,0.8);assert.equal(brandingState(payload,150).logo,0);
  assert.equal(brandingState(payload,181).next,0.4);assert.equal(brandingState(payload,190).next,0.8);
  assert.equal(brandingState(payload,199).logo,0.4);assert.deepEqual(brandingState(payload,200),{logo:0,next:0});
});
test('always-on, opening-only, break suppression, and short overlapping windows behave consistently',()=>{
  assert.equal(brandingState(brandingPayload({...channel,branding:{...channel.branding,mode:'always'}},slots),150).logo,0.8);
  assert.equal(brandingState(brandingPayload({...channel,branding:{...channel.branding,mode:'intro'}},slots),190).logo,0);
  assert.equal(brandingPayload(channel,slots.slice(1)),null);
  assert.ok(brandingPayload({...channel,branding:{...channel.branding,duringBreaks:true}},slots.slice(1)));
  const short=brandingPayload(channel,[{...slots[0],end:115},slots[2]]);assert.deepEqual(short.windows,[[100,115]]);
  assert.equal(brandingState(short,107).logo,0.8);
  assert.equal(brandingPayload({...channel,branding:{...channel.branding,enabled:false}},slots),null);
});
test('channel branding validates asset paths, corners, sizes, and timing bounds',()=>{
  validateBranding(channel.branding);
  for(const patch of [{logoUrl:'https://example.com/a.png'},{logoUrl:'/api/channel-logos/../../file'},{size:200},{opacity:-1},{fadeSeconds:99},{corner:'middle'},{text:'x'.repeat(41)}])assert.throws(()=>validateBranding({...channel.branding,...patch}));
});
test('tune-in logos appear during mid-show joins and expire without changing broadcast timing',()=>{
  const configured={...channel,branding:{...channel.branding,tuneIn:true,tuneInSeconds:10,upNext:'with-logo'}};
  const payload=brandingPayload(configured,slots);
  assert.equal(brandingState(payload,150).logo,0);
  assert.equal(brandingState(payload,151,150).logo,0.4);
  assert.equal(brandingState(payload,153,150).logo,0.8);
  assert.equal(brandingState(payload,153,150).next,0.8);
  assert.equal(brandingState(payload,161,150).logo,0);
  assert.equal(brandingState(payload,190,150).logo,0.8,'normal ending timing still applies');
  const only=brandingPayload({...configured,branding:{...configured.branding,mode:'tune-only'}},slots);
  assert.equal(brandingState(only,190,150).logo,0,'tune-only does not show at the program ending');
  const ad=brandingPayload(configured,slots.slice(1));
  assert.equal(brandingState(ad,205,203).logo,0.8,'channel identification can appear when joining a commercial');
  assert.equal(brandingState(ad,220,203).logo,0);
  const legacy={...channel.branding};delete legacy.tuneIn;delete legacy.tuneInSeconds;validateBranding(legacy);
  assert.throws(()=>validateBranding({...channel.branding,tuneInSeconds:100}),/tune-in/);
});
test('uploaded logos become local Roku-compatible PNGs and invalid files are rejected',async t=>{
  const directory=await mkdtemp(path.join(tmpdir(),'home-cable-logo-'));t.after(()=>rm(directory,{recursive:true,force:true,maxRetries:5,retryDelay:100}));
  const file=path.join(directory,'source.png');
  await execute(process.env.FFMPEG_PATH||'ffmpeg',['-v','error','-f','lavfi','-i','color=white@0.5:s=96x48,format=rgba','-frames:v','1','-threads','1',file],{windowsHide:true});
  const saved=await saveChannelLogo(directory,'data:image/png;base64,'+(await readFile(file)).toString('base64'));
  // Trailing padding keeps decoding cheap while exercising the former 2 MB limit.
  const large=Buffer.concat([await readFile(file),Buffer.alloc(3*1024*1024)]);
  const largeSaved=await saveChannelLogo(directory,'data:image/png;base64,'+large.toString('base64'));
  assert.match(largeSaved.url,/\.png$/);
  await assert.rejects(saveChannelLogo(directory,'data:image/png;base64,'+Buffer.alloc(20*1024*1024+1).toString('base64')),/20 MB/);
  assert.match(saved.url,/^\/api\/channel-logos\/[a-f0-9-]{36}\.png$/);
  const output=await readFile(path.join(directory,'channel-logos',saved.url.split('/').at(-1)));assert.equal(output.toString('ascii',1,4),'PNG');assert.equal(output.readUInt32BE(16),96);assert.equal(output.readUInt32BE(20),48);
  await assert.rejects(saveChannelLogo(directory,'data:image/svg+xml;base64,AAAA'),/PNG/);
  await assert.rejects(saveChannelLogo(directory,'data:image/png;base64,YWJj'),/supported logo/);
});

test('GIF logos retain animation, provide a Roku animation, and include a PNG fallback',async t=>{
  const directory=await mkdtemp(path.join(tmpdir(),'home-cable-gif-'));t.after(()=>rm(directory,{recursive:true,force:true,maxRetries:5,retryDelay:100}));
  const file=path.join(directory,'animated.gif');
  await execute(process.env.FFMPEG_PATH||'ffmpeg',['-v','error','-f','lavfi','-i','testsrc2=s=64x36:r=6:d=1','-threads','1','-y',file],{windowsHide:true});
  const saved=await saveChannelLogo(directory,'data:image/gif;base64,'+(await readFile(file)).toString('base64'));
  assert.match(saved.url,/\.gif$/);validateBranding({...channel.branding,logoUrl:saved.url});
  const name=saved.url.split('/').at(-1),gif=await readFile(path.join(directory,'channel-logos',name));assert.equal(gif.toString('ascii',0,3),'GIF');
  const webp=await readFile(path.join(directory,'channel-logos',name.replace('.gif','.webp')));assert.equal(webp.toString('ascii',8,12),'WEBP');assert.ok(webp.includes(Buffer.from('ANIM')));assert.ok(webp.includes(Buffer.from('ANMF')));
  const png=await readFile(path.join(directory,'channel-logos',name.replace('.gif','.png')));assert.equal(png.toString('ascii',1,4),'PNG');
  const payload=brandingPayload({...channel,branding:{...channel.branding,logoUrl:saved.url}},slots);assert.match(payload.logoAnimationUrl,/\.webp$/);assert.match(payload.logoStillUrl,/\.png$/);
  const {stdout}=await execute(process.env.FFPROBE_PATH||'ffprobe',['-v','error','-count_frames','-show_entries','stream=nb_read_frames,width,height','-of','json',path.join(directory,'channel-logos',name)],{windowsHide:true});const stream=JSON.parse(stdout).streams[0];assert.ok(Number(stream.nb_read_frames)>1);assert.ok(stream.width<=320&&stream.height<=180);
});
