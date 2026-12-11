import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {spawn} from 'node:child_process';
import {mkdir,readFile,writeFile,rename,stat} from 'node:fs/promises';
import {resolveMediaInput} from './media-details.js';

const root=fileURLToPath(new URL('../',import.meta.url));
const modelVersion='hybrid-context-v3:clip-6b7c523-gore-68667681';
const fail=(message,status=400)=>Object.assign(Error(message),{status});
const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
export function scanOptions(input={}){
 const sensitivity=input.sensitivity||'balanced',pace=input.pace||'standard';
 if(!['sensitive','balanced','strict'].includes(sensitivity)||!['standard','thorough'].includes(pace))throw fail('Choose a scan sensitivity and speed.');
 return {sensitivity,pace,threshold:{sensitive:.4,balanced:.5,strict:.65}[sensitivity],sceneThreshold:{sensitive:.65,balanced:.8,strict:.9}[sensitivity],fps:pace==='thorough'?2:1};
}
export function scenesFromHits(hits,duration,fps,sceneThreshold=0){
 if(!Array.isArray(hits)||!Number.isFinite(duration)||duration<=0)throw fail('Invalid scan result.');
 const scenes=[];
 for(const hit of hits){
  if(!Number.isFinite(hit.first)||!Number.isFinite(hit.last)||!Number.isFinite(hit.score)||hit.first<0||hit.last<hit.first||hit.last>duration+1||hit.score<0||hit.score>1)throw fail('Invalid scan result.');
  const scene={start:Math.max(0,hit.first-2),end:Math.min(duration,hit.last+1/fps+2),action:'skip',score:Math.round(hit.score*1000)/1000};
  const previous=scenes.at(-1);
  if(previous&&scene.start<=previous.end){previous.end=Math.max(previous.end,scene.end);previous.score=Math.max(previous.score,scene.score);}else scenes.push(scene);
 }
 const filtered=scenes.filter(scene=>scene.score>=sceneThreshold);
 if(filtered.length>250)throw fail('More than 250 suspected scenes were found. Try a less sensitive scan or review this video manually.');
 return filtered;
}

// Node owns both children so cancellation/shutdown cannot orphan a decoder on Windows.
export function runLocalScan({source,duration,options,python,model,signal,onProgress}){
 return new Promise((resolve,reject)=>{
  let decoder,worker,buffer='',result=null,workerDone=false,decoderDone=false,decoderCode=null,workerCode=null,settled=false,stderr='';
  const stop=()=>{decoder?.kill();worker?.kill();};
  const finish=error=>{if(settled)return;settled=true;clearTimeout(timeout);signal.removeEventListener('abort',abort);if(error){stop();reject(error);}else resolve(result);};
  const abort=()=>finish(fail('Scan cancelled.',409));
  const timeout=setTimeout(()=>finish(fail('Local scanning timed out. Try again or scan a shorter video.',500)),12*60*60*1000);timeout.unref();
  const check=()=>{if(!workerDone||!decoderDone)return;if(workerCode!==0||decoderCode!==0||!result)return finish(fail('Local scan could not finish. Check FFmpeg and run the scanner setup again.',500));finish();};
  signal.addEventListener('abort',abort,{once:true});if(signal.aborted){abort();return;}
  worker=spawn(python,[path.join(root,'scripts/local-scan-worker.py'),'--model',model,'--fps',String(options.fps),'--threshold',String(options.threshold),'--duration',String(duration)],{windowsHide:true,env:{...process.env,HF_HUB_OFFLINE:'1',HF_HUB_DISABLE_TELEMETRY:'1'},stdio:['pipe','pipe','pipe']});
  worker.once('error',()=>finish(fail('Local scanner is not installed. Run the scanner setup in this fork.',503)));
  worker.stdin.on('error',()=>{});
  worker.stderr.on('data',chunk=>{stderr=(stderr+chunk).slice(-2000);});
  worker.stdout.on('data',chunk=>{
   buffer+=chunk;
   if(buffer.length>1024*1024)return finish(fail('Unexpected scanner output.',500));
   let newline;while((newline=buffer.indexOf('\n'))>=0){const line=buffer.slice(0,newline);buffer=buffer.slice(newline+1);if(!line.trim())continue;
    let event;try{event=JSON.parse(line);}catch{return finish(fail('Invalid scanner output.',500));}
    if(settled)return;
    if(event.type==='error')return finish(fail('Local scanner failed: '+String(event.error).slice(0,400),500));
    if(event.type==='ready'){
     if(decoder)return finish(fail('Unexpected scanner state.',500));
     onProgress({status:'scanning',device:event.device});
     decoder=spawn(process.env.FFMPEG_PATH||'ffmpeg',['-hide_banner','-loglevel','error','-nostdin','-threads','2','-filter_threads','1','-protocol_whitelist','file,concat,crypto,data','-i',source.input,'-map','0:v:0','-an','-sn','-dn','-vf',`fps=${options.fps},scale=448:448:flags=bilinear`,'-pix_fmt','rgb24','-f','rawvideo','pipe:1'],{windowsHide:true,stdio:['ignore','pipe','pipe']});
     decoder.once('error',()=>finish(fail('FFmpeg could not start for local scanning.',503)));decoder.stderr.on('data',chunk=>{stderr=(stderr+chunk).slice(-2000);});
     decoder.stdout.pipe(worker.stdin);decoder.once('close',code=>{decoderDone=true;decoderCode=code;check();});
    }else if(event.type==='progress'){
     if(Number.isFinite(event.position)&&Number.isFinite(event.elapsed))onProgress({position:Math.min(duration,Math.max(0,event.position)),elapsed:event.elapsed});
    }else if(event.type==='complete')result=event;
   }
  });
  worker.once('close',code=>{workerDone=true;workerCode=code;if(!decoder){decoderDone=true;decoderCode=-1;}check();});
 });
}

export async function createLocalScanner({dataDir,getSources,getLibrary,runner=runLocalScan,python=process.env.CENSOR_PYTHON||path.join(root,'.venv-scan',process.platform==='win32'?'Scripts/python.exe':'bin/python'),model=path.join(root,'models/image-safety-classifier-s/model.onnx')}){
 const directory=path.join(dataDir,'censor-scans');await mkdir(directory,{recursive:true});
 const jobs=new Map();let active=null,starting=false;
 async function identity(id){
  const video=getLibrary().media.find(m=>m.id===id&&m.kind==='program');if(!video)throw fail('Choose a movie or episode.',404);
  const source=await resolveMediaInput(video,getSources());if(!source)throw fail('Local scanning supports connected local video files only.');
  return {video,source,fingerprint:hash([source.files,source.fingerprint])};
 }
 const publicJob=job=>{const {status,itemId,position=0,elapsed=0,duration,device,error,result,options}=job;return {status,itemId,position,elapsed,duration,device,error,result,options,percent:status==='complete'?100:Math.min(99,Math.floor(position/duration*100))};};
 async function installed(){try{await Promise.all([stat(python),stat(model),...(runner===runLocalScan?[stat(path.join(root,'models/violence-context/vision_model_quantized.onnx')),stat(path.join(root,'models/violence-context/prompts.npy'))]:[])]);return true;}catch{return false;}}
 return {
  async status(id){
   const ready=await installed();if(!id)return {installed:ready,busy:!!active,model:modelVersion};
   const {video,fingerprint}=await identity(id),job=jobs.get(id);
   if(job&&job.fingerprint===fingerprint)return {...publicJob(job),installed:ready};
   // The last scan is persisted independently of parent reviews.
   try{const saved=JSON.parse(await readFile(path.join(directory,hash(id)+'.json'),'utf8'));if(saved.fingerprint===fingerprint&&saved.model===modelVersion)return {...saved,installed:ready,status:'complete',itemId:id,percent:100,duration:video.duration};}catch{}
   return {installed:ready,itemId:id,status:'idle',percent:0};
  },
  async start(id,input){
   const options=scanOptions(input);
   if(starting||active)throw fail('Another local scan is running. Wait for it or cancel it first.',409);
   starting=true;
   try{
    if(!await installed())throw fail('Local scanner setup is required on the server PC.',503);
    const {video,source,fingerprint}=await identity(id);
    const job={itemId:id,status:'loading',duration:video.duration,position:0,elapsed:0,fingerprint,options,controller:new AbortController()};
    jobs.set(id,job);active=job;
    job.promise=(async()=>{
     try{
      const output=await runner({source,duration:video.duration,options,python,model,signal:job.controller.signal,onProgress:progress=>{if(!job.controller.signal.aborted)Object.assign(job,progress);}});
      if(job.controller.signal.aborted)throw fail('Scan cancelled.');
      const current=await identity(id);if(current.fingerprint!==fingerprint)throw fail('The source changed during scanning. Scan it again.');
      // Detect a truncated decode rather than reporting a partial scan as complete.
      if(!Number.isFinite(output.frames)||output.frames/options.fps<video.duration-2)throw fail('Only part of the video was decoded. Check its duration and scan again.');
      job.result={scenes:scenesFromHits(output.hits,video.duration,options.fps,options.sceneThreshold),frames:output.frames,elapsed:output.elapsed,device:job.device||'cpu',model:modelVersion,scannedAt:Date.now(),reviewed:false};
      const file=path.join(directory,hash(id)+'.json');await writeFile(file+'.tmp',JSON.stringify({fingerprint,model:modelVersion,result:job.result,options}));await rename(file+'.tmp',file);
      job.status='complete';job.position=video.duration;job.elapsed=output.elapsed;
     }catch(error){job.status=job.controller.signal.aborted?'cancelled':'failed';job.error=String(error.message).slice(0,500);}
     finally{if(active===job)active=null;}
    })();
    return publicJob(job);
   }finally{starting=false;}
  },
  cancel(id){const job=jobs.get(id);if(job&&active===job){job.controller.abort();job.status='cancelled';}return {status:job?.status||'idle'};},
  async close(){active?.controller.abort();await Promise.all([...jobs.values()].map(j=>j.promise));}
 };
}
