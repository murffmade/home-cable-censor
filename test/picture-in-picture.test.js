import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';

async function fixture({standalone=false}={}){
  const source=await readFile(new URL('../public/picture-in-picture.js',import.meta.url),'utf8');
  const document=new EventTarget();document.hidden=false;
  document.body={classList:{toggle(){}}};
  const setup=runInNewContext(source.replace('export function','function')+';setupPictureInPicture',{document,navigator:{standalone},location:{origin:'http://home-cable.test'}});
  const video=new EventTarget();Object.assign(video,{readyState:4,paused:false,ended:false,autoPictureInPicture:false,webkitPresentationMode:'inline',webkitSupportsPresentationMode:()=>true});
  let denied=false,entered=0,failures=0;
  video.webkitSetPresentationMode=mode=>{if(denied)throw Error('User gesture required');video.webkitPresentationMode=mode;};
  const button={hidden:false,disabled:false,setAttribute(){}};const reports=[];
  const controller=setup({video,buttons:[button],report:message=>reports.push(message),onEnter:()=>entered++,onAutoFailure:()=>failures++});
  return {video,document,button,controller,reports,deny(value){denied=value;},counts:()=>({entered,failures})};
}
test('playing Safari video tries PiP on backgrounding and leaves paused video alone',async()=>{
  const f=await fixture();assert.equal(f.video.autoPictureInPicture,true);
  f.document.hidden=true;f.document.dispatchEvent(new Event('visibilitychange'));
  assert.equal(f.controller.active(),true);assert.equal(f.counts().entered,1);
  await f.controller.exit();f.video.paused=true;await f.controller.autoEnter();assert.equal(f.controller.active(),false);
});
test('denied automatic PiP is silent and a manual tap remains available',async()=>{
  const f=await fixture();f.deny(true);await f.controller.autoEnter();
  assert.equal(f.controller.active(),false);assert.equal(f.controller.pending(),false);assert.equal(f.counts().failures,1);assert.equal(f.reports.length,0);
  f.deny(false);await f.button.onclick();assert.equal(f.controller.active(),true);
});
test('PiP controls become usable when stream playback is ready',async()=>{
  const f=await fixture();f.video.readyState=0;f.video.dispatchEvent(new Event('emptied'));assert.equal(f.button.disabled,true);
  f.video.readyState=4;f.video.dispatchEvent(new Event('playing'));assert.equal(f.button.disabled,false);
});
test('Home Screen PiP denial explains the browser-mode restriction instead of asking for the same retry',async()=>{
  const f=await fixture({standalone:true});f.deny(true);await f.button.onclick();
  assert.match(f.reports[0],/Home Screen mode/);assert.match(f.reports[0],/directly in Safari/);assert.match(f.reports[0],/http:\/\/home-cable.test/);
  assert.equal(f.controller.active(),false);
});
