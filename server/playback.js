import path from 'node:path';
import { mkdir, readdir, stat, rm } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { resolveMediaInput, probeDetails } from './media-details.js';

const segmentSeconds = 4;
// Older BrightScript clients serialize associative-array literal keys in
// lowercase. Accept that wire format as well as the browser's camelCase keys.
export function normalizePlaybackInput(input) {
  if(!input||typeof input!=='object'||Array.isArray(input))throw Error('Expected a playback request object.');
  return {...input,itemId:input.itemId??input.itemid,clientId:input.clientId??input.clientid,requestKey:input.requestKey??input.requestkey};
}
export function playbackClient(input, address) {
  const normalized=normalizePlaybackInput(input);
  // One native player per Roku. Relaunching the app must replace its previous
  // conversion even though older app versions generate a fresh ID at startup.
  if(typeof normalized.clientId==='string'&&normalized.clientId.startsWith('roku-')&&address)
    normalized.clientId=`roku-device:${address}`;
  return normalized;
}
export function canPlayDirect(item, technical) {
  const extension = path.extname(item.url.split('?')[0]).toLowerCase();
  const audio = selectAudio(technical);
  return !item.sourceParts?.length && ['.mp4','.m4v'].includes(extension) && technical.videoCodec === 'h264' && ['yuv420p','yuvj420p'].includes(technical.pixelFormat) && technical.width <= 1920 && technical.height <= 1080 && (!audio || audio.codec === 'aac' && audio.channels <= 2 && audio === technical.audio[0]);
}
export function selectAudio(technical) {
  const tracks = technical.audio || [];
  return tracks.find(a => /^(eng|en)$/i.test(a.language) && a.isDefault) || tracks.find(a => /^(eng|en)$/i.test(a.language)) || tracks.find(a=>a.isDefault) || tracks[0];
}
export function makeManifest(id, duration) {
  const count = Math.ceil(duration / segmentSeconds), lines = ['#EXTM3U','#EXT-X-VERSION:3',`#EXT-X-TARGETDURATION:${segmentSeconds}`,'#EXT-X-MEDIA-SEQUENCE:0','#EXT-X-PLAYLIST-TYPE:VOD','#EXT-X-INDEPENDENT-SEGMENTS'];
  for (let i=0;i<count;i++) lines.push(`#EXTINF:${Math.min(segmentSeconds,duration-i*segmentSeconds).toFixed(6)},`,`/api/streams/${id}/segment-${String(i).padStart(6,'0')}.ts`);
  return [...lines,'#EXT-X-ENDLIST',''].join('\n');
}
export function encoderArgs(source, technical, offset, outputDir, quality='home') {
  const travel=quality==='travel';
  const audio = selectAudio(technical);
  const filters = [];
  if (technical.fieldOrder && !['progressive','unknown'].includes(technical.fieldOrder)) filters.push('yadif=deint=interlaced');
  filters.push(`scale=w='min(${travel?1280:1920},iw*sar)':h='min(${travel?720:1080},ih)':force_original_aspect_ratio=decrease:force_divisible_by=2`);
  if (['smpte2084','arib-std-b67'].includes(technical.colorTransfer)) filters.push('zscale=t=linear:npl=100','format=gbrpf32le','tonemap=hable:desat=0','zscale=p=bt709:t=bt709:m=bt709:r=tv');
  filters.push('setsar=1','fps=30','format=yuv420p');
  const args = ['-hide_banner','-loglevel','warning','-nostdin','-y','-threads','4','-filter_threads','2','-protocol_whitelist','file,concat,crypto,data','-fflags','+genpts+discardcorrupt','-readrate','1','-readrate_initial_burst','16','-ss',String(offset),'-i',source,'-map',`0:${technical.videoStreamIndex ?? 'v:0'}`];
  if (audio) args.push('-map',`0:${audio.streamIndex ?? 'a:0'}`); else args.push('-an');
  args.push('-sn','-dn','-vf',filters.join(','),'-c:v','libx264','-preset','veryfast','-profile:v','main','-level:v','4.1','-crf',travel?'23':'21','-maxrate',travel?'2500k':'5M','-bufsize',travel?'5M':'10M','-g','120','-keyint_min','120','-sc_threshold','0','-force_key_frames','expr:gte(t,n_forced*4)');
  if (audio) args.push('-c:a','aac','-ac','2','-ar','48000','-b:a','192k');
  args.push('-max_muxing_queue_size','2048','-f','hls','-hls_time',String(segmentSeconds),'-hls_list_size','0','-hls_playlist_type','vod','-hls_flags','independent_segments+temp_file','-hls_segment_filename',path.join(outputDir,'segment-%06d.ts'),path.join(outputDir,'encoder.m3u8'));
  return args;
}

export async function createPlaybackService({ dataDir, getSources, probe = probeDetails, maxEncoders = Number(process.env.MAX_TRANSCODERS) || 4, idleMs = 45000 }) {
  const cacheRoot = path.resolve(dataDir,'playback'); await mkdir(cacheRoot,{recursive:true});
  const jobs = new Map(), clients = new Map(), probeCache = new Map();
  let planning = Promise.resolve();
  const enqueue = action => { const result=planning.then(action);planning=result.catch(()=>{});return result; };
  const directory = id => { if(!/^[a-f0-9-]{36}$/.test(id)) throw Error('Invalid stream ID.'); const target=path.resolve(cacheRoot,id);if(path.dirname(target)!==cacheRoot)throw Error('Invalid stream directory.');return target; };
  async function discard(job) {
    if (!jobs.has(job.id)) return; jobs.delete(job.id); job.closed=true;
    for (const client of job.clients) if(clients.get(client)===job.id)clients.delete(client);
    if(job.process.exitCode===null && !job.exited) {
      await new Promise(resolve=>{const timer=setTimeout(()=>{job.process.kill();resolve();},2500);job.process.once('exit',()=>{clearTimeout(timer);resolve();});if(job.process.connected)job.process.send({type:'stop'});else job.process.kill();});
    }
    await rm(directory(job.id),{recursive:true,force:true,maxRetries:5,retryDelay:100}).catch(()=>{});
  }
  // Only remove this application's UUID-named temporary stream directories.
  for(const entry of await readdir(cacheRoot,{withFileTypes:true})) if(entry.isDirectory() && /^[a-f0-9-]{36}$/.test(entry.name)) await rm(directory(entry.name),{recursive:true,force:true,maxRetries:10,retryDelay:100});
  async function release(clientId) {
    const id=clients.get(clientId);clients.delete(clientId);const job=jobs.get(id);
    if(job){job.clients.delete(clientId);if(!job.clients.size)await discard(job);}
  }
  async function plan(item, input) {
    input=normalizePlaybackInput(input);
    if(typeof input.clientId!=='string'||!input.clientId||input.clientId.length>100)throw Error('A player ID is required.');
    if(!Number.isFinite(input.offset)||input.offset<0)throw Error('Invalid playback position.');
    const offset=Math.min(input.offset,Math.max(0,item.duration-0.05));
    const common={itemId:item.id,requestKey:String(input.requestKey||'').slice(0,1000),subtitleTracks:item.subtitleTracks||[]};
    if(item.format==='hls' || /^https?:\/\//i.test(item.url)) { await release(input.clientId);return {...common,url:item.url,format:item.format,position:offset,timestampBase:0,mode:'direct'}; }
    const resolved=await resolveMediaInput(item,getSources());if(!resolved)throw Error('The video folder is not connected.');
    const probeKey=resolved.files.join('|')+':'+resolved.fingerprint;
    let details=probeCache.get(probeKey);if(!details){details=await probe(resolved.input);probeCache.set(probeKey,details);if(probeCache.size>256)probeCache.delete(probeCache.keys().next().value);}
    if(!input.force && input.quality!=='travel' && canPlayDirect(item,details.technical)) { await release(input.clientId);return {...common,url:item.url,format:'mp4',position:offset,timestampBase:0,mode:'direct'}; }
    const base=Math.floor(offset/segmentSeconds)*segmentSeconds, quality=input.quality==='travel'?'travel':'home',key=probeKey+':'+base+':'+quality;
    let job=[...jobs.values()].find(j=>j.key===key&&!j.error&&!j.closed);
    if(clients.get(input.clientId)!==job?.id) await release(input.clientId);
    if(!job) {
      for(const stale of [...jobs.values()])if(Date.now()-stale.lastAccess>idleMs)await discard(stale);
      if([...jobs.values()].filter(j=>!j.exited).length>=maxEncoders){const error=Error(`This PC is already converting ${maxEncoders} videos. Stop another player and retry.`);error.status=429;throw error;}
      const id=randomUUID(), dir=directory(id);await mkdir(dir,{recursive:true});
      const worker=spawn(process.execPath,[fileURLToPath(new URL('./transcode-worker.js',import.meta.url))],{stdio:['ignore','ignore','pipe','ipc'],windowsHide:true});
      job={id,key,dir,process:worker,base,duration:Math.max(0.05,item.duration-base),clients:new Set(),lastAccess:Date.now(),latestSegment:0,error:null,stderr:'',exited:false};jobs.set(id,job);
      const captured=job;
      worker.stderr.on('data',chunk=>{captured.stderr=(captured.stderr+chunk).slice(-4000);});
      worker.on('error',()=>{captured.error='The video converter could not start.';captured.exited=true;});
      worker.on('exit',code=>{captured.exited=true;if(code!==0&&!captured.closed)captured.error=captured.stderr.includes('FFMPEG_NOT_FOUND')?'Compatibility playback requires FFmpeg. Install it and restart Home Cable.':'The video converter stopped. Check this file or restart playback.';});
      worker.send({type:'start',command:process.env.FFMPEG_PATH||'ffmpeg',args:encoderArgs(resolved.input,details.technical,base,dir,quality)});
    }
    job.clients.add(input.clientId);clients.set(input.clientId,job.id);job.lastAccess=Date.now();
    return {...common,sessionId:job.id,url:`/api/streams/${job.id}/index.m3u8`,format:'hls',position:offset-base,timestampBase:base,duration:job.duration,mode:'compatibility',subtitleTracks:common.subtitleTracks.map(t=>({...t,webUrl:t.webUrl+`?offset=${base}`,rokuUrl:t.rokuUrl+`?offset=${base}`}))};
  }
  function getJob(id) { const job=jobs.get(id);if(!job){const error=Error('This stream has expired. Rejoin the live channel.');error.status=410;throw error;}job.lastAccess=Date.now();if(job.error)throw Error(job.error);return job; }
  async function segment(id,number) {
    const job=getJob(id);
    if(!Number.isInteger(number)||number<0||number>=Math.ceil(job.duration/segmentSeconds))throw Error('Invalid video segment.');
    const file=path.join(job.dir,`segment-${String(number).padStart(6,'0')}.ts`), deadline=Date.now()+45000;
    while(Date.now()<deadline){if(job.error)throw Error(job.error);if(job.closed)throw Error('Stream was stopped. Rejoin the live channel.');try{const info=await stat(file);if(info.size){job.latestSegment=Math.max(job.latestSegment,number);return file;}}catch(error){if(error.code!=='ENOENT')throw error;}if(job.exited)throw Error('This segment is not available. Rejoin the live channel.');await new Promise(resolve=>setTimeout(resolve,100));}
    throw Error('Video conversion is taking too long. Try again or reduce other work on this PC.');
  }
  const cleanup=setInterval(()=>{void (async()=>{for(const job of [...jobs.values()]){if(Date.now()-job.lastAccess>idleMs){await discard(job);continue;}for(const e of await readdir(job.dir).catch(()=>[])){const m=/^segment-(\d{6})\.ts$/.exec(e);if(m&&Number(m[1])<job.latestSegment-10)await rm(path.join(job.dir,e),{force:true});}}for(const e of await readdir(cacheRoot,{withFileTypes:true})){if(e.isDirectory()&&/^[a-f0-9-]{36}$/.test(e.name)&&!jobs.has(e.name)){const target=directory(e.name);if(Date.now()-(await stat(target)).mtimeMs>60000)await rm(target,{recursive:true,force:true,maxRetries:5,retryDelay:100});}}})().catch(()=>{});},10000);cleanup.unref();
  return {plan:(item,input)=>enqueue(()=>plan(item,input)),release:clientId=>enqueue(()=>release(clientId)),manifest:id=>{const job=getJob(id);return makeManifest(id,job.duration);},segment,async close(){clearInterval(cleanup);await planning;await Promise.all([...jobs.values()].map(discard));},status:()=>({active:[...jobs.values()].filter(j=>!j.exited).length,sessions:jobs.size,maxEncoders})};
}
