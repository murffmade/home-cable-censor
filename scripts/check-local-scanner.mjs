import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import {createLocalScanner} from '../server/local-scanner.js';
const root=fileURLToPath(new URL('../',import.meta.url));
const dir=await mkdtemp(path.join(tmpdir(),'censor-local-inference-'));
await promisify(execFile)(process.env.FFMPEG_PATH||'ffmpeg',['-v','error','-y','-f','lavfi','-i','testsrc2=size=320x180:rate=24:duration=24','-c:v','libx264','-pix_fmt','yuv420p',path.join(dir,'censor-demo.mp4')],{windowsHide:true});
const video={id:'demo',kind:'program',title:'Synthetic scanner fixture',url:'/media/censor-demo.mp4',duration:24};
const scanner=await createLocalScanner({dataDir:dir,getSources:()=>[{id:'default',path:dir}],getLibrary:()=>({media:[video]})});
try{
 const start=performance.now();await scanner.start(video.id,{});let state;
 do{await new Promise(resolve=>setTimeout(resolve,250));state=await scanner.status(video.id);}while(['loading','scanning'].includes(state.status));
 assert.equal(state.status,'complete',state.error);assert.equal(state.result.frames,24);assert.equal(state.result.reviewed,false);
 console.log(JSON.stringify({status:state.status,device:state.result.device,videoSeconds:24,frames:state.result.frames,flags:state.result.scenes.length,inferenceAndDecodeSeconds:Math.round(state.result.elapsed*100)/100,totalSeconds:Math.round((performance.now()-start)/10)/100}));
}finally{await scanner.close();await rm(dir,{recursive:true,force:true});}
