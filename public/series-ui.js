import {televisionSeries,seriesEpisodes} from './tv-series.js';
import {compileBroadcast,broadcastEntries,upcomingSeriesRuns} from './broadcast.js';
import {newId} from './ids.js';
const el=(tag,text,cls)=>{const e=document.createElement(tag);if(text!=null)e.textContent=text;if(cls)e.className=cls;return e;};
const button=(text,action,cls)=>{const b=el('button',text,cls);b.type='button';b.onclick=action;return b;};
const days=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
function label(text,input){const l=el('label',text);l.append(input);return l;}
function select(name,options,value){const s=el('select');s.setAttribute('aria-label',name);for(const [id,title] of options)s.add(new Option(title,id));s.value=value;return s;}
function localDate(zone){return new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());}
const summary=rule=>rule.mode==='rotation'?'Automatic repeating lineup':`${[...rule.days].sort((a,b)=>a-b).map(d=>days[d]).join(', ')} · ${rule.time} · ${rule.timeZone} · ${rule.episodesPerBlock} episode${rule.episodesPerBlock===1?'':'s'} per run`;
export function setupSeriesControls({getLibrary,change,mutate,sheet,close,report,refresh}){
  function browse(channelId){
    const body=sheet('Add a TV series','Pick a show, choose seasons, then decide when it airs.');
    const search=el('input');search.type='search';search.placeholder='Search TV series…';search.setAttribute('aria-label','Search TV series');body.append(search);
    const list=el('div',null,'mm-series-list');body.append(list);
    function draw(){list.replaceChildren();const groups=televisionSeries(getLibrary().media).filter(s=>s.name.toLowerCase().includes(search.value.toLowerCase()));
      for(const group of groups){const row=button('',()=>configure(channelId,group),'mm-series-choice'),copy=el('span');copy.append(el('strong',group.name),el('small',`${group.seasons.length} seasons · ${group.episodes.length} episodes`));row.append(copy,el('span','→'));list.append(row);}
      if(!groups.length)list.append(el('p','No series match. Episodes are recognized from names such as Show S01E01 or Show 1x01. Connect your TV folders in Tape Library first.','hint'));
    }
    search.oninput=draw;draw();
  }
  function configure(channelId,group,seasonSelection){
    const channel=getLibrary().channels.find(c=>c.id===channelId);if(!channel)return;
    const existing=channel.seriesSchedules?.find(r=>r.seriesKey===group.key);
    const chosenSeasons=seasonSelection!==undefined?seasonSelection:existing?.seasons??null;
    const ruleId=existing?.id||newId();
    const body=sheet(group.name,'Choose the episodes once. New matching imports join automatically.');
    body.append(button('← All series',()=>browse(channelId),'mm-back'));
    const form=el('form',null,'mm-series-form'),notice=el('p',null,'mm-series-notice');notice.setAttribute('role','alert');form.append(notice);
    const seasonMode=select('Seasons',[['all','All seasons, including future seasons'],['choose','Choose seasons']],chosenSeasons===null?'all':'choose');
    form.append(label('SEASONS',seasonMode));const seasons=el('div',null,'mm-series-checks');
    for(const season of group.seasons){const input=el('input');input.type='checkbox';input.value=season;input.checked=chosenSeasons===null||chosenSeasons.includes(season);seasons.append(label(`${season===0?'Specials':'Season '+season} · ${group.episodes.filter(e=>e.season===season).length} episodes`,input));}
    form.append(seasons);
    const mode=select('Schedule type',[['weekly','Specific days & times'],['rotation','Automatic channel rotation']],existing?.mode||'weekly');form.append(label('WHEN SHOULD IT RUN?',mode));
    const weekly=el('div',null,'mm-weekly');const presets=el('div',null,'manager-chips'),dayChecks=el('div',null,'mm-series-days');
    const chosen=existing?.days||[1,2,3,4,5];
    for(const d of [1,2,3,4,5,6,0]){const input=el('input');input.type='checkbox';input.value=d;input.checked=chosen.includes(d);dayChecks.append(label(days[d],input));}
    for(const [name,values] of [['Every day',[0,1,2,3,4,5,6]],['Weekdays',[1,2,3,4,5]],['Weekends',[0,6]]])presets.append(button(name,()=>{for(const input of dayChecks.querySelectorAll('input'))input.checked=values.includes(Number(input.value));update();}));
    weekly.append(el('p','AIRING DAYS','eyebrow'),presets,dayChecks);
    const time=el('input');time.type='time';time.required=true;time.value=existing?.time||'19:00';time.setAttribute('aria-label','Broadcast time');
    const zoneName=existing?.timeZone||Intl.DateTimeFormat().resolvedOptions().timeZone||'America/Chicago';
    const zone=select('Broadcast time zone',[...new Set([zoneName,'America/New_York','America/Chicago','America/Denver','America/Los_Angeles','Europe/London','UTC'])].map(z=>[z,z.replaceAll('_',' ')]),zoneName);
    const start=el('input');start.type='date';start.required=true;start.value=existing?.startDate||localDate(zoneName);start.setAttribute('aria-label','Start date');
    weekly.append(label('START TIME',time),label('TIME ZONE',zone),label('START DATE / FIRST EPISODE',start));form.append(weekly);
    const count=select('Episodes per run',[1,2,3,4].map(n=>[String(n),`${n} episode${n===1?'':'s'} per run`]),String(existing?.episodesPerBlock||1));form.append(label('EPISODES PER RUN',count));
    const order=select('Episode order',[['sequence','Season & episode order'],['shuffle','Shuffle episodes']],existing?.order||'sequence');form.append(label('PLAYBACK ORDER',order));
    const preview=el('p',null,'mm-series-preview');form.append(preview);
    form.append(el('p','Existing episodes of this show move out of the manual lineup and follow this series schedule. Video files stay in your library.','hint'));
    const help=el('p','Scheduled runs take over at their start time, even if another tape is playing. Between runs, the channel uses its other tapes; without other content it is off air. Earlier-starting runs win overlaps; keep runs apart.','hint');form.append(help);
    const submit=el('button',existing?'Save series schedule':'Add series to channel','primary mm-wide');submit.type='submit';form.append(submit);body.append(form);
    function value(){return {id:ruleId,seriesKey:group.key,name:group.name,seasons:seasonMode.value==='all'?null:[...seasons.querySelectorAll('input:checked')].map(i=>Number(i.value)),mode:mode.value,days:[...dayChecks.querySelectorAll('input:checked')].map(i=>Number(i.value)).sort(),time:time.value,timeZone:zone.value,startDate:start.value,episodesPerBlock:Number(count.value),order:order.value};}
    function update(){seasons.hidden=seasonMode.value==='all';weekly.hidden=mode.value!=='weekly';time.required=start.required=mode.value==='weekly';count.parentElement.hidden=mode.value!=='weekly';help.hidden=mode.value!=='weekly';
      const rule=value(),episodes=seriesEpisodes(rule,getLibrary().media);preview.textContent=`${episodes.length} selected episodes. ${rule.mode==='weekly'?summary(rule)+` · ${rule.episodesPerBlock} per run.`:'These episodes join the repeating lineup.'} ${episodes.length?'Starts with '+episodes[0].title+'.':''} ${rule.seasons===null?'New seasons are included.':'Only selected seasons are included.'}`;
    }
    form.onchange=update;update();
    form.onsubmit=async event=>{event.preventDefault();notice.textContent='';const rule=value();
      if(rule.seasons?.length===0){notice.textContent='Choose at least one season.';return;}
      if(!seriesEpisodes(rule,getLibrary().media).length){notice.textContent='No episodes match those seasons.';return;}
      if(rule.mode==='weekly'&&!rule.days.length){notice.textContent='Choose at least one airing day.';return;}
      const collision=channel.seriesSchedules?.find(r=>r.id!==rule.id&&r.mode==='weekly'&&rule.mode==='weekly'&&r.timeZone===rule.timeZone&&r.time===rule.time&&r.days.some(d=>rule.days.includes(d)));
      if(collision){notice.textContent=`${collision.name} already starts then. Choose another day or time.`;return;}
      const ok=await mutate(()=>change(next=>{const c=next.channels.find(c=>c.id===channelId);if(!c)throw Error('This channel was removed.');const managed=new Set(group.episodes.map(e=>e.item.id));c.playlist=c.playlist.filter(id=>!managed.has(id));c.seriesSchedules=[...(c.seriesSchedules||[]).filter(r=>r.seriesKey!==group.key),rule];}));
      if(ok){close();refresh();report(`${group.name} scheduled. ${rule.mode==='weekly'?'Check Upcoming broadcasts for the next run.':'Its episodes are in the automatic rotation.'}`);}
    };
  }
  function render(channel){
    const root=el('section',null,'mm-series-section'),head=el('div',null,'mm-series-heading');head.append(el('h3','TV series'),button('＋ Add series',()=>browse(channel.id),'primary'));root.append(head);
    if(!channel.seriesSchedules?.length)root.append(el('p','Choose an entire show or selected seasons. Set its days and time, or let the channel rotate through its episodes.','hint'));
    for(const rule of channel.seriesSchedules||[]){const row=el('div',null,'mm-series-rule'),copy=el('div');const episodes=seriesEpisodes(rule,getLibrary().media);copy.append(el('strong',rule.name),el('small',`${rule.seasons==null?'All seasons':rule.seasons.map(s=>s===0?'Specials':'S'+s).join(', ')} · ${episodes.length} episodes`),el('small',summary(rule)));
      const actions=el('div');actions.append(button('Edit',()=>configure(channel.id,televisionSeries(getLibrary().media).find(s=>s.key===rule.seriesKey)||{key:rule.seriesKey,name:rule.name,seasons:rule.seasons||[],episodes:[]})),button('Remove',async()=>{if(await mutate(()=>change(next=>{const c=next.channels.find(c=>c.id===channel.id);c.seriesSchedules=c.seriesSchedules.filter(r=>r.id!==rule.id);})))report('Series schedule removed. Existing manual tapes remain.');}));row.append(copy,actions);root.append(row);
    }
    if(channel.seriesSchedules?.length){
      const upcoming=el('details',null,'mm-series-upcoming');upcoming.append(el('summary','Upcoming broadcasts'));
      const list=el('ol'),now=Date.now()/1000;let count=0;
      const calendar=upcomingSeriesRuns(channel,getLibrary().media,now);
      if(calendar.conflicts.length)root.append(el('p','Some runs overlap and will be skipped. Edit their times to leave room for each run to finish.','mm-series-notice'));
      const values=channel.seriesSchedules.some(r=>r.mode==='weekly')?calendar.runs.flatMap(r=>r.entries):broadcastEntries(compileBroadcast(channel,getLibrary().media),now,channel.epoch);
      for(const value of values){
        if(value.item.kind!=='program')continue;list.append(el('li',`${new Date(value.start*1000).toLocaleString([], {weekday:'short',hour:'numeric',minute:'2-digit'})} · ${value.item.title}`));if(++count>=8)break;
      }
      if(!count)list.append(el('li','No broadcasts scheduled in the next week.'));upcoming.append(list,el('p','Times above use this device’s time zone. Series rules keep their chosen broadcast time zone.','hint'));root.append(upcoming);
    }
    return root;
  }
  return {browse,render,configure};
}
