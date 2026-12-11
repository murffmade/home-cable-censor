import path from 'node:path';
import {mkdir,readFile,writeFile,rename,stat,rm} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {elevenLabsConfig} from '../scripts/elevenlabs-config.js';
import {resolveMediaInput} from './media-details.js';
import {schedule} from './schedule.js';
import {seriesEpisodes} from '../public/tv-series.js';
import {parsePromoId,promoDuration,promoTitle} from '../public/auto-promos.js';
import {renderPromo} from './promo-renderer.js';

const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0,32);
const exists=async file=>{try{return(await stat(file)).size>0;}catch{return false;}};
export function announcement(channel,target){return target?`Up next, ${promoTitle(target)}. Here on ${channel.name}.`:`You're watching ${channel.name}. Stay tuned.`;}
export async function createPromoService({dataDir,root,getLibrary,getSources,fetcher=fetch,credentials=elevenLabsConfig,render=renderPromo,now=Date.now,prewarm=true,maxDailyCharacters=1500}){
  const directory=path.join(dataDir,'promos');await mkdir(directory,{recursive:true});
  const controller=new AbortController(),jobs=new Map(),jobChannels=new Map(),states=new Map();let tail=Promise.resolve(),closed=false,pausedUntil=0,usage={day:'',characters:0};
  try{usage=JSON.parse(await readFile(path.join(directory,'usage.json'),'utf8'));}catch{}
  const day=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Chicago',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(now()));
  function live(channelId,targetId){
    const library=getLibrary(),channel=library.channels.find(c=>c.id===channelId&&c.autoPromos?.enabled);
    if(!channel)throw Error('Automatic promos are off for this channel.');
    const members=new Set([...channel.playlist,...(channel.seriesSchedules||[]).flatMap(rule=>seriesEpisodes(rule,library.media).map(m=>m.id))]);
    const target=targetId?library.media.find(m=>m.id===targetId&&m.kind==='program'&&members.has(m.id)):null;
    if(targetId&&!target)throw Error('This program is no longer on the channel.');
    return{channel,target};
  }
  async function speech(channel,target){
    const text=announcement(channel,target),settings={stability:.6,similarity_boost:.75,style:.15,speed:1,use_speaker_boost:true,...channel.autoPromos.voiceSettings};
    const file=path.join(directory,hash([channel.autoPromos.voiceId,settings,text])+'.mp3');if(await exists(file))return file;
    if(now()<pausedUntil)throw Error('ElevenLabs is temporarily unavailable or out of credits. A station bumper will play.');
    if(usage.day!==day())usage={day:day(),characters:0};
    if(usage.characters+text.length>maxDailyCharacters)throw Error('Daily promo narration limit reached. Cached promos still play.');
    const {key}=credentials();usage.characters+=text.length;
    await writeFile(path.join(directory,'usage.json.tmp'),JSON.stringify(usage));await rename(path.join(directory,'usage.json.tmp'),path.join(directory,'usage.json'));
    let response;try{response=await fetcher(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(channel.autoPromos.voiceId)}?output_format=mp3_44100_128`,{method:'POST',headers:{'xi-api-key':key,'Content-Type':'application/json'},body:JSON.stringify({text,model_id:'eleven_multilingual_v2',voice_settings:settings}),signal:AbortSignal.any([controller.signal,AbortSignal.timeout(25000)])});}catch{pausedUntil=now()+300000;throw Error('ElevenLabs could not be reached. A station bumper will play.');}
    if(!response.ok){if([401,402,403,429].includes(response.status))pausedUntil=now()+3600000;throw Error(`ElevenLabs returned HTTP ${response.status}. A neutral station bumper will play.`);}
    await writeFile(file+'.tmp',Buffer.from(await response.arrayBuffer()));await rename(file+'.tmp',file);return file;
  }
  async function context(channelId,targetId){
    const value=live(channelId,targetId);let input=null;
    if(value.target){input=await resolveMediaInput(value.target,getSources());if(!input)throw Error('A local clip is not available for this program.');}
    const logoMatch=/^\/api\/channel-logos\/([a-f0-9-]{36}\.png)$/.exec((value.channel.branding?.logoUrl||'').replace(/\.gif$/,'.png'));
    const logo=logoMatch?path.join(dataDir,'channel-logos',logoMatch[1]):null;
    const version=hash([5,value.channel.id,value.channel.name,value.channel.autoPromos,value.target?.id,value.target?.title,promoTitle(value.target||{title:''}),input?.fingerprint,logoMatch?.[1]]);
    return{...value,input,logo,version,file:path.join(directory,version+'.mp4')};
  }
  async function ensure(channelId,targetId=''){
    if(closed)throw Error('The promo generator is stopping.');
    const ctx=await context(channelId,targetId);if(await exists(ctx.file))return ctx;
    if(jobs.has(ctx.version))return jobs.get(ctx.version);
    const work=path.join(directory,'work-'+ctx.version),state=states.get(channelId)||{};
    state.preparing=true;state.current=ctx.target?.title||'Station bumper';states.set(channelId,state);
    const job=tail.catch(()=>{}).then(async()=>{
      if(closed)throw Error('The promo generator is stopping.');
      // Recheck membership before spending credits on a queued program.
      live(channelId,targetId);
      let voice;try{voice=await speech(ctx.channel,ctx.target);}catch(error){state.error=error.message;if(ctx.target)throw error;}
      await render({...ctx,voice,output:ctx.file+'.tmp.mp4',work,root,signal:controller.signal});
      await rename(ctx.file+'.tmp.mp4',ctx.file);state.generated=(state.generated||0)+1;if(ctx.target||voice)state.error=null;return ctx;
    }).catch(error=>{state.error=error.message;throw error;}).finally(async()=>{jobs.delete(ctx.version);jobChannels.delete(ctx.version);state.preparing=[...jobChannels.values()].includes(channelId);await rm(work,{recursive:true,force:true,maxRetries:5,retryDelay:100});});
    jobs.set(ctx.version,job);jobChannels.set(ctx.version,channelId);tail=job;return job;
  }
  async function warm(){
    if(closed)return;
    for(const channel of getLibrary().channels.filter(c=>c.autoPromos?.enabled)){
      try{await ensure(channel.id);}catch{}
      const targets=[...new Set(schedule(channel,getLibrary().media,now()/1000,12).filter(s=>s.generatedPromo).map(s=>s.promoTargetId))].slice(0,2);
      for(const targetId of targets)try{await ensure(channel.id,targetId);}catch{}
    }
  }
  const timer=prewarm?setInterval(()=>{void warm();},30000):null;timer?.unref();
  if(prewarm)void warm();
  return{directory,ensure,warm,
    status(channelId){return{...states.get(channelId),dailyCharacters:usage.day===day()?usage.characters:0,dailyLimit:maxDailyCharacters,paused:now()<pausedUntil};},
    async plan(input){
      const parsed=parsePromoId(input.itemId);if(!parsed)throw Error('Invalid promo.');
      if(!Number.isFinite(input.offset)||input.offset<0||input.offset>=promoDuration)throw Error('Invalid promo playback position.');
      const {channel}=live(parsed.channelId,'');
      const actual=schedule(channel,getLibrary().media,now()/1000,1)[0];
      // A stale guide or a late schedule change must not play a wrong announcement.
      const targetId=actual?.id===input.itemId?parsed.targetId:'';
      let result;
      try{
        const ctx=await context(channel.id,targetId);
        if(await exists(ctx.file))result=ctx;
        else{void ensure(channel.id,targetId).catch(()=>{});result=await ensure(channel.id);}
      }catch{result=await ensure(channel.id);}
      return{itemId:input.itemId,requestKey:input.requestKey||'',url:`/api/promos/video/${result.version}.mp4`,format:'mp4',position:input.offset,timestampBase:0,mode:'direct',subtitleTracks:[]};
    },
    async close(){closed=true;if(timer)clearInterval(timer);controller.abort();await Promise.allSettled([...jobs.values()]);}
  };
}
