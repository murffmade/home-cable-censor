// Shared by Channel Control and the server so previews and live schedules use
// the same deterministic rotation. Generated clips never enter the saved playlist.
import {episodeInfo,seriesEpisodes} from './tv-series.js';
import {calendarBroadcast,weeklyOccurrences} from './weekly-schedule.js';
import {promoItem,promoDuration} from './auto-promos.js';
import {channelMedia} from './content-visibility.js';
const cache = new WeakMap();
const sum = items => items.reduce((total, item) => total + item.duration, 0);
function poolFor(media, kind, ids, channelId) {
  const selected = ids == null ? null : new Set(ids);
  const pool = media.filter(m => m.kind === kind && (!selected || selected.has(m.id))).sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
  let hash=0;for(const character of channelId)hash=(Math.imul(hash,31)+character.charCodeAt(0))>>>0;
  const offset=pool.length?hash%pool.length:0;
  return [...pool.slice(offset),...pool.slice(0,offset)];
}
function circularDuration(pool, prefix, start, count) {
  if(!pool.length||!count)return 0;
  const complete=Math.floor(count/pool.length),remaining=count%pool.length,index=start%pool.length;
  const take=Math.min(remaining,pool.length-index);
  return complete*prefix.at(-1)+(prefix[index+take]-prefix[index])+prefix[remaining-take];
}
export function compileBroadcast(channel, media) {
  let channels=cache.get(media);if(!channels){channels=new WeakMap();cache.set(media,channels);}
  if(channels.has(channel))return channels.get(channel);
  media=channelMedia(channel,media);
  const catalog=new Map(media.map(m=>[m.id,m]));
  const managed=new Set((channel.seriesSchedules||[]).map(r=>r.seriesKey));
  const items=channel.playlist.map(id=>catalog.get(id)).filter(item=>item&&!managed.has(episodeInfo(item)?.key));
  for(const rule of channel.seriesSchedules||[])if(rule.mode==='rotation')items.push(...seriesEpisodes(rule,media));
  const config=channel.autoBreaks,enabled=config?.enabled===true;
  const commercials=enabled?poolFor(media,'commercial',config.commercialIds,channel.id):[];
  const bumpers=enabled?poolFor(media,'bumper',config.bumperIds,channel.id):[];
  const commercialCount=enabled?Math.min(config.commercialCount,commercials.length):0;
  const placement=enabled?config.bumperPlacement:'none';
  const template=[],counts={commercial:0,bumper:0};let gaps=0;
  const add=kind=>template.push({pool:kind,ordinal:counts[kind]++,afterIndex:template.at(-1)?.sourceIndex});
  for(let i=0;i<items.length;i++){
    if(channel.autoPromos?.enabled&&items[i].kind==='program')template.push({item:promoItem(channel,items[i]),sourceIndex:i,promo:true});
    template.push({item:items[i],sourceIndex:i});
    if(!enabled||items[i].kind!=='program'||items[(i+1)%items.length]?.kind!=='program')continue;
    gaps++;
    const gap=[];
    if(bumpers.length&&['before','both'].includes(placement))gap.push('bumper');
    for(let n=0;n<commercialCount;n++)gap.push('commercial');
    if(bumpers.length&&['after','both'].includes(placement))gap.push('bumper');
    for(const kind of gap){add(kind);template.at(-1).afterIndex=i;}
  }
  const pools={commercial:commercials,bumper:bumpers};
  const prefixes={};for(const [kind,pool] of Object.entries(pools)){prefixes[kind]=[0];for(const item of pool)prefixes[kind].push(prefixes[kind].at(-1)+item.duration);}
  const rounds=Math.max(1,...Object.keys(counts).map(kind=>counts[kind]?Math.ceil(pools[kind].length/counts[kind]):1));
  const baseDuration=sum(items)+template.filter(t=>t.promo).length*promoDuration,roundEnds=[0];
  for(let round=0;round<rounds;round++)roundEnds.push(roundEnds.at(-1)+baseDuration+Object.keys(counts).reduce((total,kind)=>total+circularDuration(pools[kind],prefixes[kind],round*counts[kind],counts[kind]),0));
  const warnings=[];
  if(enabled&&config.commercialCount&&!commercials.length)warnings.push('No commercials available. Import a folder as commercials, or change video types in Tape Library.');
  if(enabled&&placement!=='none'&&!bumpers.length)warnings.push('No bumpers available. Import a folder as bumpers, or change video types in Tape Library.');
  if(enabled&&config.commercialCount>commercials.length&&commercials.length)warnings.push(`Using ${commercials.length} commercial${commercials.length===1?'':'s'} per break to avoid repeating a clip within one break.`);
  if(enabled&&items.length&&!gaps)warnings.push('No automatic gaps: the lineup has no adjacent programs. Existing manual breaks are kept.');
  const model={channel,media,template,pools,counts,rounds,roundEnds,cycle:roundEnds.at(-1),gaps,commercialCount,enabled,warnings,
    programs:items.filter(m=>m.kind==='program').length,baseDuration};
  model.signature=JSON.stringify([template.map(t=>t.item?[t.item.id,t.item.duration]:[t.pool,t.ordinal]),Object.values(pools).map(p=>p.map(m=>[m.id,m.duration])),rounds]);
  channels.set(channel,model);return model;
}
export function broadcastItem(model, entry, round) {
  return entry.item || model.pools[entry.pool][(round*model.counts[entry.pool]+entry.ordinal)%model.pools[entry.pool].length];
}
export function* baseBroadcastEntries(model, at, epoch) {
  if(!model.cycle)return;
  const cycleStart=epoch+Math.floor((at-epoch)/model.cycle)*model.cycle,relative=at-cycleStart;
  let lo=0,hi=model.rounds;
  while(lo+1<hi){const mid=Math.floor((lo+hi)/2);if(model.roundEnds[mid]<=relative)lo=mid;else hi=mid;}
  let round=lo,index=0,start=cycleStart+model.roundEnds[round];
  while(start+broadcastItem(model,model.template[index],round).duration<=at){start+=broadcastItem(model,model.template[index],round).duration;index++;if(index===model.template.length){index=0;round=(round+1)%model.rounds;}}
  while(true){
    const entry=model.template[index],item=broadcastItem(model,entry,round),end=start+item.duration;
    yield {item,entry,round,start,end,offset:Math.max(0,at-start)};
    start=end;index++;if(index===model.template.length){index=0;round=(round+1)%model.rounds;}
  }
}
function weeklyBlock(channel,rule,index,media){
  const episodes=seriesEpisodes(rule,media);if(!episodes.length)return [];
  const ids=Array.from({length:rule.episodesPerBlock},(_,i)=>episodes[(index*rule.episodesPerBlock+i)%episodes.length].id);
  const model=compileBroadcast({...channel,seriesSchedules:[],playlist:ids},media),round=index%model.rounds;
  return model.template.filter((entry,i)=>!(i===0&&entry.promo)).map(entry=>({item:broadcastItem(model,entry,round),entry,round}));
}
function rawBroadcastEntries(model,at,epoch){
  const base=cursor=>baseBroadcastEntries(model,cursor,epoch);
  if(!model.channel?.seriesSchedules?.some(r=>r.mode==='weekly'))return base(at);
  return calendarBroadcast(model.channel,model.media,at,base,(rule,index,media)=>weeklyBlock(model.channel,rule,index,media));
}
export function* broadcastEntries(model,at,epoch){
  const source=rawBroadcastEntries(model,at,epoch),buffer=[];
  while(true){
    const step=buffer.length?{value:buffer.shift(),done:false}:source.next();if(step.done)return;
    let value=step.value;
    if(value.entry.promo){
      let next=buffer.find(v=>v.item.kind==='program');
      while(!next&&buffer.length<128){const following=source.next();if(following.done)break;buffer.push(following.value);if(following.value.item.kind==='program')next=following.value;}
      const complete=Math.abs(value.end-value.start-promoDuration)<.01;
      const adjacent=next&&Math.abs(next.start-value.end)<.01;
      value={...value,item:promoItem(model.channel,complete&&adjacent?next.item:null)};
    }
    yield value;
  }
}
export function upcomingSeriesRuns(channel,media,at=Date.now()/1000){
  const values=weeklyOccurrences(channel.seriesSchedules||[],media,at,(rule,index)=>weeklyBlock(channel,rule,index,media));
  return {runs:values.filter(e=>e.end>at),conflicts:values.conflicts.filter(e=>e.end>at)};
}
export function scheduledSlot(value) {
  const {item,entry,start,end,offset}=value;
  return {...item,start,end,offset,...(!entry.item||entry.promo?{automaticBreak:true}: {})};
}
export function broadcastSlots(channel,media,at,count=8) {
  if(count<=0)return [];
  const slots=[];for(const value of broadcastEntries(compileBroadcast(channel,media),at,channel.epoch)){if(!slots.length&&value.start>at)return [];slots.push(scheduledSlot(value));if(slots.length>=count)break;}return slots;
}
// Apply setting/pool/folder changes without restarting an on-air program.
export function preserveBroadcastPosition(previous,next,oldMedia,newMedia,now) {
  if(!previous||(!previous.autoBreaks?.enabled&&!next.autoBreaks?.enabled&&!previous.autoPromos?.enabled&&!next.autoPromos?.enabled&&!previous.seriesSchedules?.length&&!next.seriesSchedules?.length))return next;
  const oldModel=compileBroadcast(previous,oldMedia),model=compileBroadcast(next,newMedia);
  if(!oldModel.cycle||!model.cycle||oldModel.signature===model.signature)return next;
  const current=broadcastEntries(oldModel,now,previous.epoch).next().value;
  if(!current||current.start>now||previous.seriesSchedules?.some(r=>r.mode==='weekly')||next.seriesSchedules?.some(r=>r.mode==='weekly'))return next;
  const round=current.round%model.rounds;
  let index=model.template.findIndex(t=>t.item&&current.entry.item&&t.sourceIndex===current.entry.sourceIndex&&t.item.id===current.item.id);
  if(index<0)index=model.template.findIndex(t=>!!t.item===!!current.entry.item&&broadcastItem(model,t,round).id===current.item.id);
  if(index<0)return next;
  let position=model.roundEnds[round];for(let i=0;i<index;i++)position+=broadcastItem(model,model.template[i],round).duration;
  const offset=Math.min(current.offset,Math.max(0,broadcastItem(model,model.template[index],round).duration-0.001));
  return {...next,epoch:Math.max(0,now-position-offset)};
}
