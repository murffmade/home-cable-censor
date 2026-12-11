const dayMs=86400000;
const formatters=new Map();
function formatter(zone){if(!formatters.has(zone))formatters.set(zone,new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}));return formatters.get(zone);}
function parts(at,zone){return Object.fromEntries(formatter(zone).formatToParts(new Date(at*1000)).filter(p=>p.type!=='literal').map(p=>[p.type,Number(p.value)]));}
function localDay(at,zone){const p=parts(at,zone);return Date.UTC(p.year,p.month-1,p.day)/dayMs;}
// Resolve the requested wall-clock time without inheriting the browser's zone.
// Ambiguous fall-back times use the first occurrence; skipped spring times move forward.
export function wallTime(day,time,zone){
  const [hour,minute]=time.split(':').map(Number),desired=day*86400+hour*3600+minute*60;
  const offsets=new Set();
  for(const delta of [-86400,0,86400]){const at=desired+delta,p=parts(at,zone);offsets.add(Date.UTC(p.year,p.month-1,p.day,p.hour,p.minute,p.second)/1000-at);}
  const choices=[...offsets].map(offset=>desired-offset).sort((a,b)=>a-b);
  return choices.find(at=>{const p=parts(at,zone);return localDay(at,zone)===day&&p.hour===hour&&p.minute===minute;})??choices.at(-1);
}
function ordinal(rule,day){
  const first=Date.parse(rule.startDate+'T00:00:00Z')/dayMs,weekday=(day+4)%7,firstWeekday=(first+4)%7;
  const weeks=Math.floor((day-first+firstWeekday)/7);
  return weeks*rule.days.length+rule.days.filter(d=>d<weekday).length-rule.days.filter(d=>d<firstWeekday).length;
}
export function weeklyOccurrences(rules,media,at,makeBlock){
  const occurrences=[];
  for(const rule of rules){
    if(rule.mode!=='weekly')continue;
    const today=localDay(at,rule.timeZone),first=Date.parse(rule.startDate+'T00:00:00Z')/dayMs;
    // Blocks are limited to a day. Include yesterday for overnight runs.
    for(let day=Math.max(first,today-1);day<=today+9;day++){
      if(!rule.days.includes((day+4)%7))continue;
      const index=ordinal(rule,day),start=wallTime(day,rule.time,rule.timeZone),block=makeBlock(rule,index,media);
      if(!block.length)continue;
      let cursor=start;const entries=[];
      for(const value of block){const end=Math.min(start+86400,cursor+value.item.duration);if(end<=cursor)break;entries.push({...value,start:cursor,end});cursor=end;}
      if(cursor>start)occurrences.push({start,end:cursor,entries,id:rule.id});
    }
  }
  occurrences.sort((a,b)=>a.start-b.start||a.id.localeCompare(b.id));
  // Earlier-starting blocks win conflicts; simultaneous blocks use stable rule IDs.
  const accepted=[];accepted.conflicts=[];
  for(const value of occurrences)if(!accepted.length||value.start>=accepted.at(-1).end)accepted.push(value);else accepted.conflicts.push(value);
  return accepted;
}
export function* calendarBroadcast(channel,media,at,baseEntries,makeBlock){
  let cursor=at;
  while(true){
    const all=weeklyOccurrences(channel.seriesSchedules||[],media,cursor,makeBlock);
    const pastEnd=all.filter(e=>e.end<=cursor).at(-1)?.end??-Infinity;
    const events=all.filter(e=>e.end>cursor);
    if(!events.length){yield* baseEntries(cursor);return;}
    const event=events[0];
    if(cursor<event.start){
      for(const value of baseEntries(cursor)){
        if(value.start>=event.start)break;
        const end=Math.min(value.end,event.start);
        yield {...value,start:Math.max(value.start,pastEnd),end,offset:Math.max(0,cursor-value.start)};
        cursor=end;if(cursor>=event.start)break;
      }
      cursor=event.start;
    }
    for(const value of event.entries){if(value.end<=cursor)continue;yield {...value,offset:Math.max(0,cursor-value.start)};cursor=value.end;}
  }
}
