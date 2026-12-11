import {mkdir,readFile,writeFile,rename,stat,rm} from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {spawn} from 'node:child_process';
import {resolveMediaInput,probeDetails} from './media-details.js';

const fail=(message,status=403)=>Object.assign(Error(message),{status});
export function validateReview(value,duration){
 if(!value||typeof value.reviewed!=='boolean'||!Array.isArray(value.scenes)||value.scenes.length>250)throw fail('Choose a review status and up to 250 scenes.',400);
 const scenes=value.scenes.map(scene=>{
  const {start,end,action}=scene;
  if(!Number.isFinite(start)||!Number.isFinite(end)||start<0||end<=start||end>duration||!['blur','mute','skip'].includes(action))throw fail('Each scene needs valid start/end seconds and a blur, mute, or skip action.',400);
  return {start,end,action};
 }).sort((a,b)=>a.start-b.start);
 return {reviewed:value.reviewed,scenes};
}
// A short guard band prevents decoder rounding or imperfect frame boundaries leaking an edge.
const expression=scenes=>scenes.map(s=>`between(t,${Math.max(0,s.start-.15)},${s.end+.15})`).join('+');
export function censorFilters(scenes){
 const blur=scenes.filter(s=>s.action==='blur'),hide=scenes.filter(s=>s.action==='skip'),mute=scenes.filter(s=>s.action==='mute'||s.action==='skip');
 return {video:["scale=w='min(1920,iw)':h='min(1080,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2",'setsar=1','format=yuv420p',...(blur.length?[`boxblur=20:3:enable='${expression(blur)}'`]:[]),...(hide.length?[`drawbox=x=0:y=0:w=iw:h=ih:color=black:t=fill:enable='${expression(hide)}'`]:[])].join(','),audio:mute.length?`volume=0:enable='${expression(mute)}'`:null};
}
export function protectedPosition(offset,scenes){
 let result=offset;
 // Overlapping skip scenes must be jumped as one continuous interval.
 for(let i=0;i<=scenes.length;i++)for(const s of scenes)if(s.action==='skip'&&result>=Math.max(0,s.start-.15)&&result<s.end+.15)result=s.end+.15;
 return result;
}
export async function createCensor({dataDir,getSources,getLibrary}){
 const directory=path.join(dataDir,'censor-cache'),file=path.join(dataDir,'censor.json');await mkdir(directory,{recursive:true});
 let state={enabled:false,reviews:{}};try{state=JSON.parse(await readFile(file,'utf8'));}catch(e){if(e.code!=='ENOENT')throw e;}
 let writes=Promise.resolve(),running=null;const jobs=new Map();
 const persist=next=>{const operation=writes.catch(()=>{}).then(async()=>{await writeFile(file+'.tmp',JSON.stringify(next,null,2));await rename(file+'.tmp',file);state=next;});writes=operation;return operation;};
 const item=id=>getLibrary().media.find(m=>m.id===id);
 async function identity(video){
  const source=await resolveMediaInput(video,getSources());if(!source)throw fail('Censor Mode currently supports connected local video files only.');
  const fingerprint=createHash('sha256').update(JSON.stringify([source.files,source.fingerprint])).digest('hex');return {source,fingerprint};
 }
 async function reviewed(video){
  const resolved=await identity(video),review=state.reviews[video.id];
  if(!review?.reviewed||review.fingerprint!==resolved.fingerprint)throw fail('This video has not been reviewed for Censor Mode. Ask a parent to review it first.');
  return {...resolved,review};
 }
 async function keyFor(video){const result=await reviewed(video);return {...result,key:createHash('sha256').update(JSON.stringify(['censor-v1',result.fingerprint,result.review.scenes])).digest('hex')};}
 function render(source,scenes,target){return new Promise((resolve,reject)=>{
  const filters=censorFilters(scenes);const args=['-hide_banner','-loglevel','error','-nostdin','-y','-threads','2','-filter_threads','1','-protocol_whitelist','file,concat,crypto,data','-i',source.input,'-map','0:v:0','-map','0:a:0?','-sn','-dn','-vf',filters.video];
  if(filters.audio)args.push('-af',filters.audio);
  args.push('-c:v','libx264','-preset','veryfast','-crf','20','-g','60','-c:a','aac','-ac','2','-b:a','192k','-movflags','+faststart','-f','mp4',target);
  const child=spawn(process.env.FFMPEG_PATH||'ffmpeg',args,{windowsHide:true,stdio:['ignore','ignore','pipe']});let errors='';running=child;
  child.stderr.on('data',s=>{errors=(errors+s).slice(-3000);});child.once('error',()=>reject(fail('FFmpeg could not start. Install FFmpeg on the fork server.',500)));
  child.once('close',code=>{running=null;code===0?resolve():reject(fail('Protected copy could not be prepared. Check the source file and FFmpeg installation.',500));});
 });}
 async function ensure(video){
  const details=await keyFor(video),{key,source,review}=details,target=path.join(directory,key+'.mp4');
  try{if((await stat(target)).size)return {...details,ready:true};}catch{}
  let job=jobs.get(key);
  if(job?.error)throw job.error;
  if(!job){
   if([...jobs.values()].some(j=>j.status==='preparing'))throw fail('Another protected video is being prepared. Please try again shortly.',429);
   job={status:'preparing',itemId:video.id};jobs.set(key,job);
   const temp=path.join(directory,key+'.partial');
   job.promise=(async()=>{try{await render(source,review.scenes,temp);await rename(temp,target);job.status='ready';}catch(e){job.status='failed';job.error=e;await rm(temp,{force:true});}})();
  }
  return {...details,ready:job.status==='ready'};
 }
 return {
  directory,get enabled(){return state.enabled;},
  settings:()=>({enabled:state.enabled,policy:'When enabled, every video must be reviewed. Fullscreen and seeking use the protected copy. Skip scenes are black and silent; on-demand players jump ahead, while live TV keeps its clock.'}),
  async setEnabled(enabled){if(typeof enabled!=='boolean')throw fail('Choose on or off.',400);await persist({...state,enabled});return this.settings();},
  async review(id){const video=item(id);if(!video)throw fail('Video unavailable.',404);const {fingerprint}=await identity(video),saved=state.reviews[id];return {itemId:id,title:video.title,duration:video.duration,reviewed:saved?.reviewed===true&&saved.fingerprint===fingerprint,scenes:saved?.fingerprint===fingerprint?saved.scenes:[]};},
  async save(id,value){const video=item(id);if(!video)throw fail('Video unavailable.',404);const review=validateReview(value,video.duration),{fingerprint}=await identity(video);await persist({...state,reviews:{...state.reviews,[id]:{...review,fingerprint}}});return this.review(id);},
  async prepare(id){const video=item(id);if(!video)throw fail('Video unavailable.',404);const result=await ensure(video);return {ready:result.ready,status:result.ready?'ready':'preparing'};},
  async plan(video,input){
   if(!Number.isFinite(input.offset)||input.offset<0)throw fail('Invalid playback position.',400);
   const result=await ensure(video);if(!result.ready)throw fail('Preparing the protected copy. This first preparation can take several minutes. Retry when it is ready.',425);
   const offset=Math.min(input.onDemand===true||input.ondemand===true?protectedPosition(input.offset,result.review.scenes):input.offset,Math.max(0,video.duration-.05));
   return {itemId:video.id,requestKey:input.requestKey||'',url:`/api/censor/video/${encodeURIComponent(video.id)}/${result.key}.mp4`,format:'mp4',position:offset,timestampBase:0,duration:video.duration,mode:'direct',censored:true,skipScenes:result.review.scenes.filter(s=>s.action==='skip'),subtitleTracks:[]};
  },
  async authorize(id,key){const video=item(id);if(!video)throw fail('Video unavailable.',404);const current=await keyFor(video);if(key!==current.key)throw fail('This protected copy is out of date. Restart playback.',410);return key+'.mp4';},
  async close(){running?.kill();await Promise.all([...jobs.values()].map(j=>j.promise));await writes;}
 };
}
