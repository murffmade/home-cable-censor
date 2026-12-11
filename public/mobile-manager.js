import {compileBroadcast} from './broadcast.js';
import {setupBreakControls} from './channel-breaks.js';
import {newId} from './ids.js';
import {setupSeriesControls} from './series-ui.js';
import {setupBrandingControls} from './branding-ui.js';
import {episodeInfo,televisionSeries} from './tv-series.js';
import {setupLibrarySeries,channelTapeIds} from './library-series.js';
import {sharedMedia,channelMedia} from './content-visibility.js';
import {setupFolderConnector} from './folder-connector.js';
const $=id=>document.getElementById(id);
const el=(tag,text,cls)=>{const e=document.createElement(tag);if(text!=null)e.textContent=text;if(cls)e.className=cls;return e;};
const button=(text,action,cls)=>{const b=el('button',text,cls);b.type='button';b.onclick=action;return b;};
const length=seconds=>seconds<60?`${Math.round(seconds)}s`:seconds<3600?`${Math.round(seconds/60)} min`:`${Math.floor(seconds/3600)}h ${Math.round(seconds%3600/60)}m`;
const folderKey=f=>JSON.stringify({sourceId:f.sourceId,folder:f.folder});
const searchText=m=>[m.title,m.year,m.originalFilename,...(m.genres||[])].join(' ').toLowerCase();
function poster(item,cls='mm-poster') {
  const art=el('div',null,cls),fallback=el('span','▤');art.append(fallback);
  if(item?.posterUrl){const img=el('img');img.src=item.posterUrl;img.alt='';img.loading='lazy';img.onerror=()=>img.remove();art.append(img);}
  return art;
}

export function setupMobileManager({getLibrary,getFolders,change,api,report,acceptLibrary,acceptSources,watch,editMovie,navigate}) {
  const dialog=$('managerDialog'),selection=$('managerSelection'),root=$('channelList');
  let section='guide',active=null,libraryKind='all',libraryLimit=48,lineupLimit=50,busy=false,undo,toastTimer,pickerRefresh=null;
  const selected=new Set(),lineupSelected=new Map();
  const current=()=>getLibrary()?.channels.find(c=>c.id===active);
  function notify(message){const toast=$('managerToast');toast.textContent=message;toast.hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>toast.hidden=true,4500);}
  function dialogError(error){report(error);const notice=dialog.querySelector('.mm-dialog-notice');if(notice)notice.textContent=error.message||error;}
  async function mutate(action){
    if(busy)return false;busy=true;root.inert=true;dialog.inert=true;
    try{const result=await action();if(result===false)throw Error($('notice').textContent||'Could not save. Please try again.');return true;}
    catch(error){dialogError(error);return false;}
    finally{busy=false;root.inert=false;dialog.inert=false;renderLibrary();renderChannels();}
  }
  function close(){dialog.close();pickerRefresh=null;}
  function appendTapes(library,channelId,ids){
    const channel=library.channels.find(c=>c.id===channelId);
    if(!channel)throw Error('This channel was removed. Choose another channel.');
    const seen=channelTapeIds(channel,library.media),valid=new Set(channelMedia(channel,library.media).map(m=>m.id));
    const added=ids.filter(id=>valid.has(id)&&!seen.has(id)&&seen.add(id));
    if(!added.length)return;
    const model=compileBroadcast(channel,library.media),now=Date.now()/1000;
    channel.epoch=model.cycle?Math.max(0,channel.epoch+Math.floor((now-channel.epoch)/model.cycle)*model.cycle):now;
    channel.playlist.push(...added);
  }
  function sheet(title,description=''){
    pickerRefresh=null;dialog.dataset.view='';dialog.replaceChildren();
    const head=el('div',null,'mm-dialog-head');head.append(el('h2',title),button('✕',close,'mm-close'));head.lastChild.setAttribute('aria-label','Close dialog');head.firstChild.id='managerDialogTitle';dialog.append(head);
    if(description)dialog.append(el('p',description,'mm-dialog-description'));
    const notice=el('p',null,'mm-dialog-notice');notice.setAttribute('role','alert');dialog.append(notice);
    const body=el('div',null,'mm-dialog-body');dialog.append(body);
    if(!dialog.open)dialog.showModal();return body;
  }
  const publicLibrary=()=>({...getLibrary(),media:sharedMedia(getLibrary().media)});
  const seriesControls=setupSeriesControls({getLibrary:publicLibrary,change,mutate,sheet,close,report,refresh:renderChannels});
  const privateSeriesControls=setupSeriesControls({getLibrary:()=>({...getLibrary(),media:getLibrary().media.filter(m=>m.private===true)}),change,mutate,sheet,close,report,refresh:renderChannels});
  const librarySeries=setupLibrarySeries({getLibrary:publicLibrary,selected,chooseChannel,paintSelection,refresh:renderLibrary,editMovie,poster,length,el,button,scheduleSeries:(group,seasons)=>{
    const body=sheet('Schedule '+group.name,'Choose a channel for this series.');
    for(const c of [...getLibrary().channels].filter(c=>c.type!=='weather').sort((a,b)=>a.number-b.number))body.append(button(`${String(c.number).padStart(2,'0')} · ${c.name}`,()=>seriesControls.configure(c.id,group,seasons),'mm-wide'));
    if(!getLibrary().channels.some(c=>c.type!=='weather'))body.append(button('Create a channel first',()=>{close();newChannel([],true);},'primary mm-wide'));
  }});
  const brandingControls=setupBrandingControls({getLibrary,api,change,mutate,sheet,close,report});
  function addWeather(){
    const body=sheet('Add local weather','A retro weather channel with current conditions, forecasts, and available NWS alerts.');
    const form=el('form',null,'mm-form'),zip=el('input');zip.required=true;zip.inputMode='numeric';zip.pattern='[0-9]{5}';zip.maxLength=5;zip.value=getLibrary().channels.find(c=>c.type==='weather')?.weather.zip||'76657';zip.setAttribute('aria-label','Weather ZIP code');
    const label=el('label','US ZIP CODE');label.append(zip);const submit=el('button','Create weather channel','primary mm-wide');submit.type='submit';const status=el('p','Your PC downloads public weather data from the National Weather Service. The first video takes a moment to prepare.','hint');form.append(label,status,submit);body.append(form);
    form.onsubmit=async event=>{event.preventDefault();status.textContent='Preparing your local forecast and weather video…';submit.disabled=true;
      if(await mutate(async()=>{const result=await api('/api/weather/channels',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({zip:zip.value.trim()})});await acceptLibrary(result.library);active=result.channelId;})){close();renderChannels();report('Your local weather channel is ready. Choose Watch to tune in.');}else submit.disabled=false;
    };
  }
  async function weatherStatus(channel){
    const body=sheet('Local weather',channel.weather.location+' · '+channel.weather.zip),status=el('p','Checking weather update…','hint');body.append(status);
    const frequency=el('select');frequency.setAttribute('aria-label','Weather update frequency');for(const [value,label]of [[15,'Every 15 minutes'],[60,'Every 60 minutes'],[1440,'Every 24 hours']])frequency.add(new Option(label,value));frequency.value=channel.weather.refreshMinutes??15;
    const frequencyLabel=el('label','UPDATE WEATHER');frequencyLabel.append(frequency);body.append(frequencyLabel,button('Save update frequency',async()=>{const value=Number(frequency.value);if(await mutate(()=>change(next=>{next.channels.find(c=>c.id===channel.id).weather.refreshMinutes=value;}))){status.textContent='Update frequency saved.';try{const values=await api('/api/weather/status');paint(values.find(v=>v.channelId===channel.id));status.textContent='Update frequency saved. '+status.textContent;}catch{status.textContent='Update frequency saved. Weather status is temporarily unavailable.';}}},'primary mm-wide'));
    const music=el('input');music.type='checkbox';music.checked=!!channel.weather.musicEnabled;const musicLabel=el('label','Chill background music');musicLabel.className='branding-toggle';musicLabel.prepend(music);body.append(musicLabel);
    const volume=el('input');volume.type='range';volume.min=0;volume.max=50;volume.step=1;volume.value=channel.weather.musicVolume??20;volume.setAttribute('aria-label','Weather music volume');const level=el('p',`Music level: ${volume.value}%`,'hint');volume.oninput=()=>level.textContent=`Music level: ${volume.value}%`;body.append(volume,level,el('p','An original mellow instrumental, generated on your PC. No downloaded songs or subscriptions.','hint'));
    body.append(button('Save weather music',async()=>{status.textContent='Saving music and preparing the updated channel…';await mutate(async()=>{if(await change(next=>{const c=next.channels.find(c=>c.id===channel.id);c.weather.musicEnabled=music.checked;c.weather.musicVolume=Number(volume.value);})===false)return false;const result=await api('/api/weather/refresh/'+encodeURIComponent(channel.id),{method:'POST'});paint(result);report('Weather music saved. You’ll hear it on the next two-minute channel cycle.');});},'primary mm-wide'));
    const refresh=button('Refresh weather now',async()=>{refresh.disabled=true;status.textContent='Updating forecasts and preparing a new video…';try{const result=await api('/api/weather/refresh/'+encodeURIComponent(channel.id),{method:'POST'});paint(result);}catch(error){status.textContent=error.message;}finally{refresh.disabled=false;}},'primary mm-wide');body.append(refresh,el('p','Data: National Weather Service. Current observations and alerts may be unavailable during service outages. Updated video appears on the next two-minute cycle.','hint'));
    const paint=value=>{if(!value)return;status.textContent=`${value.updatedAt?'Forecast updated '+new Date(value.updatedAt).toLocaleString():'No current forecast update available.'}${value.nextUpdateAt?' · Next update '+new Date(value.nextUpdateAt).toLocaleString():''}${value.error?' · '+value.error:''}`;};
    try{const values=await api('/api/weather/status');const value=values.find(v=>v.channelId===channel.id);if(value)paint(value);}catch(error){status.textContent=error.message;}
  }
  dialog.addEventListener('cancel',e=>{if(busy)e.preventDefault();});
  dialog.addEventListener('close',()=>pickerRefresh=null);
  function newChannel(ids=[],fromChannels=false){
    const body=sheet('Create a channel',ids.length?`${ids.length} selected tape${ids.length===1?'':'s'} will start its lineup.`:'Give it a name. You can add tapes or link a folder next.');
    const form=el('form',null,'mm-form'),name=el('input');name.required=true;name.maxLength=80;name.placeholder='e.g. Saturday Cartoons';name.id='newChannelName';
    const label=el('label','CHANNEL NAME');label.htmlFor=name.id;label.append(name);
    const mature=el('input');mature.type='checkbox';mature.id='newChannelMature';
    const matureLabel=el('label','Mature');matureLabel.htmlFor=mature.id;matureLabel.className='branding-toggle';matureLabel.prepend(mature);
    const hidden=el('input');hidden.type='checkbox';hidden.id='newChannelHidden';
    const hiddenLabel=el('label','Hidden');hiddenLabel.htmlFor=hidden.id;hiddenLabel.className='branding-toggle';hiddenLabel.prepend(hidden);
    const protectionHint=el('p','Mature: hidden until the directional code is entered. Hidden: also obscures titles and video until the numeric PIN is entered.','hint');
    let next=2;while(getLibrary().channels.some(c=>c.number===next)&&next<=999)next++;
    const number=el('input');number.type='number';number.min=1;number.max=999;number.required=true;number.value=next;number.setAttribute('aria-label','New channel number');
    const advanced=el('details');advanced.append(el('summary',`Channel number · ${next}`),number);
    const submit=el('button',ids.length?`Create & add ${ids.length} tapes`:'Create channel','primary mm-wide');submit.type='submit';form.append(label,matureLabel,hiddenLabel,protectionHint,advanced,submit);body.append(form);
    form.onsubmit=async e=>{
      e.preventDefault();const title=name.value.trim(),value=Number(number.value);if(!title){name.focus();return;}
      if(getLibrary().channels.some(c=>c.number===value)){dialogError(Error('That channel number is already taken. Choose another number.'));advanced.open=true;number.focus();return;}
      const id=newId();
      const ok=await mutate(()=>change(n=>n.channels.push({id,number:value,name:title,mature:mature.checked,adult:hidden.checked,epoch:Math.floor(Date.now()/1000),playlist:ids.filter(x=>n.media.some(m=>m.id===x))})));
      if(ok){active=id;selected.clear();lineupSelected.clear();close();renderLibrary();renderChannels();report(`${title} is ready${ids.length?` with ${ids.length} tapes`:'. Add some tapes to go on air.'}`);if(fromChannels)navigate('channels');}
    };
    requestAnimationFrame(()=>name.focus());
  }
  function chooseChannel(ids){
    const body=sheet(ids.length===1?'Add to a channel':`Add ${ids.length} tapes`,'Choose where these tapes should play. Tapes already in the channel are skipped.');
    const list=el('div',null,'mm-destinations');
    function draw(){
      list.replaceChildren();
      for(const c of [...getLibrary().channels].filter(c=>c.type!=='weather').sort((a,b)=>a.number-b.number)){
        const present=channelTapeIds(c,getLibrary().media),missing=ids.filter(id=>!present.has(id));
        const row=button('',async()=>{
          const ok=await mutate(()=>change(n=>appendTapes(n,c.id,ids)));
          if(ok){selected.clear();close();renderLibrary();report(`Added ${missing.length} tape${missing.length===1?'':'s'} to ${c.name}.`);}
        },'mm-destination');row.disabled=!missing.length;
        const info=el('span');info.append(el('strong',c.name),el('small',missing.length?`${c.playlist.length} tapes · Add ${missing.length}`:'Already in this channel'));
        row.append(el('b',String(c.number).padStart(2,'0')),info,el('span',missing.length?'＋':'✓'));list.append(row);
      }
      if(!getLibrary().channels.length)list.append(el('p','Your first channel is one name away.','hint'));
    }
    body.append(list,button('＋ Create a new channel',()=>newChannel(ids),'mm-create-destination'));draw();pickerRefresh=draw;
  }
  function filteredLibrary(){
    const lib=publicLibrary(),q=$('librarySearch').value.trim().toLowerCase(),filter=$('movieFilter').value;
    const onChannel=new Set(lib.channels.flatMap(c=>[...channelTapeIds(c,lib.media)]));
    return lib.media.filter(m=>(libraryKind==='all'||libraryKind==='series'&&!!episodeInfo(m)||libraryKind==='movies'&&m.kind==='program'&&!episodeInfo(m)||m.kind===libraryKind)&&(!q||searchText(m).includes(q))&&(filter==='all'||filter==='not-on-channel'&&!onChannel.has(m.id)||filter==='unmatched'&&m.kind==='program'&&m.metadataStatus!=='matched'||filter==='subtitles'&&m.subtitleTracks?.length||filter==='no-subtitles'&&!m.subtitleTracks?.length));
  }
  function paintSelection(){
    selection.replaceChildren();selection.hidden=section!=='library'||!selected.size;
    document.body.classList.toggle('manager-selecting',!selection.hidden);
    if(selection.hidden)return;
    selection.append(el('strong',`${selected.size} selected`),button('Clear',()=>{selected.clear();renderLibrary();}),button('Add to channel →',()=>chooseChannel([...selected]),'primary'));
  }
  function tapeActions(item){
    const body=sheet(item.title,`${item.year?item.year+' · ':''}${length(item.duration)} · ${item.format.toUpperCase()}`);
    body.append(button('Add to a channel',()=>chooseChannel([item.id]),'primary mm-wide'),button('Edit details & subtitles',()=>{close();editMovie(item.id);},'mm-wide'));
    const label=el('label','TAPE TYPE'),kind=el('select');kind.setAttribute('aria-label','Tape type');for(const value of ['program','commercial','bumper'])kind.add(new Option(value==='program'?'Program / movie':value==='commercial'?'Commercial':'Bumper',value));kind.value=item.kind;label.append(kind);body.append(label,button('Save tape type',async()=>{if(await mutate(()=>change(n=>n.media.find(m=>m.id===item.id).kind=kind.value))){close();report('Tape type updated.');}},'mm-wide'));
    body.append(button('Remove from library',async()=>{
      if(!confirm(`Remove “${item.title}” from the library and all channel lineups? The video file stays on your PC.`))return;
      if(await mutate(()=>change(n=>{n.media=n.media.filter(m=>m.id!==item.id);n.channels.forEach(c=>c.playlist=c.playlist.filter(id=>id!==item.id));}))){close();report('Tape removed. The file is still on your PC.');}
    },'mm-danger mm-wide'));
  }
  function renderLibrary(){
    const lib=publicLibrary();if(!lib)return;
    for(const id of selected)if(!lib.media.some(m=>m.id===id))selected.delete(id);
    const items=librarySeries.scope(filteredLibrary()),list=$('mediaList');list.replaceChildren();list.className='mm-tape-grid';
    const groups=televisionSeries(lib.media),episodeCount=groups.reduce((n,g)=>n+g.episodes.length,0);
    $('libraryCount').textContent=`${groups.length} TV series · ${episodeCount} episodes · ${lib.media.filter(m=>m.kind==='program').length-episodeCount} movies & other videos`;
    $('libraryKinds').replaceChildren();
    for(const [value,title] of [['all','All tapes'],['movies','Movies & videos'],['series','TV series'],['commercial','Commercials'],['bumper','Bumpers']]){const b=button(title,()=>{libraryKind=value;libraryLimit=48;librarySeries.reset();renderLibrary();});b.setAttribute('aria-pressed',libraryKind===value);$('libraryKinds').append(b);}
    $('selectLibraryResults').textContent=`Select ${items.length} result${items.length===1?'':'s'}`;$('selectLibraryResults').disabled=!items.length;
    const cards=librarySeries.render(list,items,libraryKind);
    if(!items.length&&cards!==null){const empty=el('div',null,'mm-empty');empty.append(el('span','▤'),el('h3',lib.media.length?'No tapes match':'Your shelves are ready'),el('p',lib.media.length?'Try a different search or filter.':'Connect a video folder. Your tapes will appear here automatically.'));if(!lib.media.length)empty.append(button('Connect a folder',showLibrarySettings,'primary'));list.append(empty);}
    const memberships=new Map(lib.channels.map(c=>[c.id,channelTapeIds(c,lib.media)]));
    for(const item of (cards||[]).slice(0,libraryLimit)){
      const card=el('article',null,'mm-tape');card.classList.toggle('is-selected',selected.has(item.id));
      const artButton=button('',()=>editMovie(item.id),'mm-art-button');artButton.setAttribute('aria-label',`Details for ${item.title}`);artButton.append(poster(item));
      const check=el('input');check.type='checkbox';check.checked=selected.has(item.id);check.setAttribute('aria-label',`Select ${item.title}`);
      check.onchange=()=>{check.checked?selected.add(item.id):selected.delete(item.id);card.classList.toggle('is-selected',check.checked);paintSelection();};
      const checkLabel=el('label',null,'mm-select-tape');checkLabel.append(check);
      const info=el('div',null,'mm-tape-info');info.append(el('h3',item.title),el('p',[item.year,length(item.duration),item.subtitleTracks?.length?'CC':null].filter(Boolean).join(' · ')));
      const count=lib.channels.filter(c=>memberships.get(c.id).has(item.id)).length;info.append(el('small',count?`On ${count} channel${count===1?'':'s'}`:item.kind==='program'?'Ready for a channel':item.kind==='commercial'?'Commercial':'Bumper'));
      const actions=el('div',null,'mm-tape-actions'),more=button('•••',()=>tapeActions(item));more.setAttribute('aria-label',`More actions for ${item.title}`);actions.append(button('＋ Channel',()=>chooseChannel([item.id])),more);
      card.append(artButton,checkLabel,info,actions);list.append(card);
    }
    if(cards?.length>libraryLimit){const more=button(`Show more · ${cards.length-libraryLimit} remaining`,()=>{libraryLimit+=48;renderLibrary();},'mm-show-more');list.append(more);}
    paintSelection();pickerRefresh?.();
  }
  function showLibrarySettings(){const panel=$('librarySettings');panel.open=true;panel.scrollIntoView({behavior:'smooth',block:'start'});$('folderPath').focus({preventScroll:true});}

  function openPicker(channelId,initial='tapes'){
    const c=getLibrary().channels.find(c=>c.id===channelId);if(!c)return;
    const privateOnly=c.adult===true;
    const body=sheet(`${privateOnly?'Private content for':'Add to'} ${c.name}`,privateOnly?'These videos stay out of the shared Tape Library and can only be used on Hidden channels. Connect a separate private folder below.':'Choose tapes or link a folder that keeps this channel growing.');
    let tab=initial,q='',type='program';const picked=new Set(),folders=new Set();
    const tabs=el('div',null,'manager-chips');for(const value of ['tapes','folders']){const b=button(value==='tapes'?'Pick tapes':'Link folders',()=>{tab=value;q='';search.value='';draw();});b.dataset.pickerTab=value;tabs.append(b);}body.append(tabs);
    tabs.append(button('TV series',()=>(privateOnly?privateSeriesControls:seriesControls).browse(channelId)));
    const connector=setupFolderConnector({api,channelId,privateOnly,connect:async(path,kind)=>{
      if(!path)throw Error('Choose a folder or enter its full path.');
      let result;
      dialog.querySelector('.mm-dialog-notice').textContent='';
      const ok=await mutate(async()=>{result=await api(`/api/channels/${encodeURIComponent(channelId)}/connect-folder`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({path,kind})});acceptSources?.(result.sources);await acceptLibrary(result.library);});
      if(!ok)throw Error(dialog.querySelector('.mm-dialog-notice')?.textContent||'Could not link the folder. Please try again.');
      return result;
    }});body.append(connector);
    const search=el('input');search.type='search';search.placeholder='Search tapes…';search.setAttribute('aria-label','Find content for channel');search.oninput=()=>{q=search.value.trim().toLowerCase();draw();};body.append(search);
    const filters=el('div',null,'manager-chips'),tools=el('div',null,'mm-picker-tools'),results=el('div',null,'mm-picker-results');body.append(filters,tools,results);
    const footer=el('div',null,'mm-dialog-footer'),summary=el('span'),add=button('Add tapes',()=>commit(),'primary');footer.append(summary,add);dialog.append(footer);
    function updateCount(){const count=tab==='tapes'?picked.size:folders.size;summary.textContent=count?`${count} selected`:'Choose what you want to add';add.textContent=tab==='tapes'?`Add ${count||''} tape${count===1?'':'s'}`:`Link ${count||''} folder${count===1?'':'s'}`;add.disabled=!count;}
    async function commit(){
      if(tab==='tapes'){
        const ids=[...picked],name=getLibrary().channels.find(c=>c.id===channelId)?.name;
        if(await mutate(()=>change(n=>appendTapes(n,channelId,ids)))){close();report(`${ids.length} tapes added to ${name}.`);}
      }else{
        let added=0;
        if(await mutate(async()=>{for(const key of [...folders]){const result=await api(`/api/channels/${encodeURIComponent(channelId)}/folder`,{method:'POST',headers:{'Content-Type':'application/json'},body:key});await acceptLibrary(result.library);added+=result.added;folders.delete(key);}})){close();report(`Folders linked. ${added} tapes added; new videos will join automatically.`);}
      }
    }
    function draw(){
      connector.hidden=tab!=='folders';
      const live=getLibrary().channels.find(c=>c.id===channelId);if(!live)return;
      for(const b of tabs.children)b.setAttribute('aria-pressed',b.dataset.pickerTab===tab);
      search.placeholder=tab==='tapes'?'Search titles, genres, or years…':'Search connected folders…';filters.replaceChildren();tools.replaceChildren();results.replaceChildren();
      if(tab==='tapes')for(const [value,label] of [['program','Shows'],['commercial','Commercials'],['bumper','Bumpers'],['all','All']]){const b=button(label,()=>{type=value;draw();});b.setAttribute('aria-pressed',type===value);filters.append(b);}
      const linked=new Set((live.folderLinks||[]).map(folderKey));
      const items=tab==='tapes'?getLibrary().media.filter(m=>(m.private===true)===privateOnly&&(type==='all'||m.kind===type)&&(!q||searchText(m).includes(q))):getFolders().filter(f=>(f.private===true)===privateOnly&&(!q||f.name.toLowerCase().includes(q)));
      const choice=tab==='tapes'?picked:folders,available=items.filter(item=>tab==='tapes'?!live.playlist.includes(item.id):!linked.has(folderKey(item)));
      tools.append(el('small',`${items.length} ${tab==='tapes'?'tapes':'folders'}`),button('Select results',()=>{available.forEach(item=>choice.add(tab==='tapes'?item.id:folderKey(item)));draw();}),button('Clear',()=>{choice.clear();draw();}));
      if(!items.length)results.append(el('p',tab==='tapes'?'No matching tapes. Try another filter.':'No folders found. Add a folder above.','mm-empty-small'));
      for(const item of items){
        const isTape=tab==='tapes',id=isTape?item.id:folderKey(item),already=isTape?live.playlist.includes(id):linked.has(id);
        const row=el('label',null,'mm-picker-row'),check=el('input');check.type='checkbox';check.checked=already||choice.has(id);check.disabled=already;check.setAttribute('aria-label',`Select ${isTape?item.title:item.name}`);
        check.onchange=()=>{check.checked?choice.add(id):choice.delete(id);updateCount();};
        const info=el('span');info.append(el('strong',isTape?item.title:item.folder?.split('/').at(-1)||item.name),el('small',already?(isTape?'Already in channel':`Linked · ${item.count} video${item.count===1?'':'s'} · Auto-sync on`):isTape?[item.year,length(item.duration)].filter(Boolean).join(' · '):`${item.count} videos · ${item.name}`));
        row.append(check,isTape?poster(item,'mm-thumb'):el('span','▰','mm-folder-symbol'),info);results.append(row);
      }
      updateCount();
    }
    pickerRefresh=draw;draw();
  }

  async function updateLineup(playlist){
    const c=current();if(!c)return false;const before=[...c.playlist],id=c.id;
    const ok=await mutate(()=>change(n=>n.channels.find(x=>x.id===id).playlist=playlist));
    if(ok){undo={id,before,after:[...playlist]};lineupSelected.clear();renderChannels();}return ok;
  }
  const renderBreaks=setupBreakControls({
    saveSettings:async(id,value)=>await mutate(()=>change(n=>n.channels.find(c=>c.id===id).autoBreaks=value)),
    savePromos:async(id,value)=>await mutate(()=>change(n=>n.channels.find(c=>c.id===id).autoPromos=value)),
    loadPromoStatus:id=>api(`/api/channels/${encodeURIComponent(id)}/promos`),
    connectFolder:(value,kind)=>mutate(async()=>{const path=value.trim().replace(/^"|"$/g,'');if(!path)throw Error('Enter a folder path from your PC.');acceptSources?.(await api('/api/sources',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({path,kind})}));report('Break folder connected. New clips will import automatically.');}),
    refresh:()=>{if(dialog.open&&dialog.dataset.view==='breaks')openBreaks();renderChannels();}
  });
  function openBreaks(){const c=current();if(!c)return;const body=sheet('Commercials & bumpers','Set your rotation once. Breaks run automatically between shows.');dialog.dataset.view='breaks';body.append(renderBreaks(c,channelMedia(c,getLibrary().media)));}
  function settings(){
    const c=current();if(!c)return;const body=sheet('Channel settings',c.name),form=el('form',null,'mm-form'),name=el('input'),number=el('input');name.value=c.name;name.required=true;name.maxLength=80;name.setAttribute('aria-label','Channel name');number.type='number';number.min=1;number.max=999;number.value=c.number;number.required=true;number.setAttribute('aria-label','Channel number');
    const label=el('label','NAME');label.append(name);const num=el('label','CHANNEL NUMBER');num.append(number);const save=el('button','Save changes','primary mm-wide');save.type='submit';form.append(label,num,save);body.append(form);
    const mature=el('input');mature.type='checkbox';mature.checked=c.mature===true;const matureLabel=el('label','Mature channel');matureLabel.className='branding-toggle';matureLabel.prepend(mature);form.insertBefore(matureLabel,save);form.insertBefore(el('p','Hidden on locked Rokus. Set a directional passcode in the Roku guide’s Settings → Parental controls.','hint'),save);
    const adult=el('input');adult.type='checkbox';adult.checked=c.adult===true;const adultLabel=el('label','Hidden channel — numeric PIN required');adultLabel.className='branding-toggle';adultLabel.prepend(adult);form.insertBefore(adultLabel,save);form.insertBefore(el('p','Hidden while parental controls are locked. After revealing the channel, titles stay obscured and video stays snow until its numeric PIN is entered on Roku.','hint'),save);
    form.onsubmit=async e=>{e.preventDefault();if(!name.value.trim())return;if(await mutate(()=>change(n=>{const channel=n.channels.find(x=>x.id===c.id);channel.name=name.value.trim();channel.number=Number(number.value);channel.mature=mature.checked;channel.adult=adult.checked;})))close();};
    if(c.folderLinks?.length){body.append(el('h3','Linked folders'));for(const link of c.folderLinks){const folder=getFolders().find(f=>folderKey(f)===folderKey(link)),row=el('div',null,'mm-linked-folder');row.append(el('span',folder?.name||link.folder||'Connected folder'),button('Stop sync',async()=>{if(await mutate(async()=>{const result=await api(`/api/channels/${encodeURIComponent(c.id)}/folder`,{method:'DELETE',headers:{'Content-Type':'application/json'},body:JSON.stringify(link)});await acceptLibrary(result.library);})){settings();report('Sync stopped. Existing tapes stay in the lineup.');}}));body.append(row);}}
    body.append(button('Delete channel',async()=>{if(confirm(`Delete ${c.name}? Your videos stay in the library.`)&&await mutate(()=>change(n=>n.channels=n.channels.filter(x=>x.id!==c.id)))){active=null;close();renderChannels();report('Channel deleted.');}},'mm-danger mm-wide'));
  }
  function renderChannels(){
    const lib=getLibrary();if(!lib)return;root.replaceChildren();root.className='mm-channel-root';
    if(active&&!current()){active=null;lineupSelected.clear();}
    if(!active){
      const grid=el('div',null,'mm-channel-grid');
      for(const c of [...lib.channels].sort((a,b)=>a.number-b.number)){
        const card=button('',()=>{active=c.id;lineupLimit=50;lineupSelected.clear();renderChannels();root.scrollIntoView({block:'start',behavior:'smooth'});},'mm-channel-card');
        const head=el('div',null,'mm-channel-card-head');head.append(el('b',String(c.number).padStart(2,'0')),el('span',c.type==='weather'?'● LOCAL WEATHER':c.seriesSchedules?.length?'◷ SCHEDULED':c.playlist.length?'● ON AIR':'○ READY TO BUILD'));
        const strips=el('div',null,'mm-channel-art');if(c.adult)strips.append(el('span','Hidden channel · Private content'));else{for(const id of c.playlist.slice(0,3))strips.append(poster(lib.media.find(m=>m.id===id)));if(!c.playlist.length)strips.append(el('span',c.type==='weather'?'☀ '+c.weather.location:c.seriesSchedules?.length?'◷ Your scheduled series':'＋ Your next great channel'));}
        const info=el('div',null,'mm-channel-card-info');info.append(el('h3',c.name),el('p',c.type==='weather'?c.weather.location+' · '+c.weather.zip:`${c.playlist.length} tapes${c.seriesSchedules?.length?` · ${c.seriesSchedules.length} TV series`:''}${c.autoBreaks?.enabled?' · Auto breaks on':''}`),el('span',c.type==='weather'?'Watch local weather →':c.playlist.length||c.seriesSchedules?.length?'Manage programming →':'Add your first tapes →'));card.append(head,strips,info);grid.append(card);
      }
      const create=button('',()=>newChannel([],true),'mm-channel-card mm-new-channel');create.append(el('b','＋'),el('h3','Create a channel'),el('p','A name, a few tapes, and you’re on air.'));grid.append(create);const weather=button('',addWeather,'mm-channel-card mm-new-channel');weather.append(el('b','☀'),el('h3','Add weather channel'),el('p','Local conditions and forecasts for your ZIP code.'));grid.append(weather);root.append(grid);return;
    }
    const c=current(),model=compileBroadcast(c,lib.media),media=new Map(lib.media.map(m=>[m.id,m]));
    root.append(button('← All channels',()=>{active=null;lineupSelected.clear();renderChannels();},'mm-back'));
    const head=el('div',null,'mm-channel-detail-head'),info=el('div');info.append(el('h3',c.name),el('p',`${c.playlist.length} tapes${c.seriesSchedules?.length?` · ${c.seriesSchedules.length} TV series`:''}${model.cycle?` · ${length(model.cycle)} rotation`:''}`));head.append(el('b',String(c.number).padStart(2,'0')),info,button('Settings',settings));root.append(head);
    if(c.type==='weather'){info.lastChild.textContent=c.weather.location+' · Updates every '+(c.weather.refreshMinutes===1440?'24 hours':`${c.weather.refreshMinutes||15} minutes`);root.append(button('Watch local weather ↗',()=>watch(c.id),'primary mm-wide'),button('Weather location & updates',()=>weatherStatus(c),'mm-wide'),button('Logo & on-air graphics',()=>brandingControls.open(c.id),'mm-wide'));return;}
    const actions=el('div',null,'mm-channel-primary-actions');actions.append(button(c.adult?'＋ Add private content':'＋ Add tapes',()=>openPicker(c.id),'primary'),button(c.adult?'Link a private folder':'Link a folder',()=>openPicker(c.id,'folders')),button('Watch ↗',()=>watch(c.id)));root.append(actions);
    root.append((c.adult?privateSeriesControls:seriesControls).render(c));
    const branding=button('',()=>brandingControls.open(c.id),'mm-break-summary');branding.append(el('span','Logo & on-air graphics'),el('strong',c.branding?.enabled?'On · Customize network look →':'Off · Add a channel logo →'));root.append(branding);
    const breaks=button('',openBreaks,'mm-break-summary');breaks.append(el('span','Commercials & bumpers'),el('strong',c.autoBreaks?.enabled?'Automatic breaks on · Customize →':'Off · Set up automatic breaks →'));root.append(breaks);
    const heading=el('div',null,'mm-lineup-heading');heading.append(el('h3','Your lineup'),el('span','Plays in this order, then repeats'));root.append(heading);
    const tools=el('div',null,'mm-lineup-tools');
    const remove=button(`Remove selected (${lineupSelected.size})`,()=>updateLineup(c.playlist.filter((id,index)=>lineupSelected.get(index)!==id)));remove.disabled=!lineupSelected.size;
    const undoButton=button('Undo',async()=>{if(!undo||undo.id!==c.id||JSON.stringify(c.playlist)!==JSON.stringify(undo.after))return;const before=undo.before;undo=null;await updateLineup(before);undo=null;renderChannels();});undoButton.disabled=!undo||undo.id!==c.id||JSON.stringify(c.playlist)!==JSON.stringify(undo.after);
    tools.append(remove,undoButton,button('Shuffle',()=>{const next=[...c.playlist];for(let i=next.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[next[i],next[j]]=[next[j],next[i]];}void updateLineup(next);}));root.append(tools);
    const list=el('ol',null,'mm-lineup');let dragging;
    const auto=new Map();for(const entry of model.template)if(!entry.item)auto.set(entry.afterIndex,(auto.get(entry.afterIndex)||0)+1);
    c.playlist.slice(0,lineupLimit).forEach((id,index)=>{
      const item=media.get(id);if(!item)return;const row=el('li');row.draggable=true;
      row.ondragstart=e=>{if(busy){e.preventDefault();return;}dragging=index;e.dataTransfer.setData('text/plain',String(index));};row.ondragend=()=>dragging=undefined;row.ondragover=e=>{if(dragging!==undefined)e.preventDefault();};row.ondrop=e=>{e.preventDefault();if(dragging===undefined||dragging===index)return;const next=[...c.playlist],[moved]=next.splice(dragging,1);next.splice(index,0,moved);void updateLineup(next);};
      const check=el('input');check.type='checkbox';check.checked=lineupSelected.get(index)===id;check.setAttribute('aria-label',`Select lineup item ${index+1}: ${item.title}`);check.onchange=()=>{check.checked?lineupSelected.set(index,id):lineupSelected.delete(index);remove.textContent=`Remove selected (${lineupSelected.size})`;remove.disabled=!lineupSelected.size;};
      const title=el('div',null,'mm-lineup-copy');title.append(el('strong',item.title),el('small',`${index+1} · ${length(item.duration)} · ${item.kind}`));
      const move=delta=>{const next=[...c.playlist];[next[index],next[index+delta]]=[next[index+delta],next[index]];void updateLineup(next);};
      const controls=el('div',null,'mm-lineup-row-actions'),up=button('↑',()=>move(-1)),down=button('↓',()=>move(1)),del=button('✕',()=>updateLineup(c.playlist.filter((_,i)=>i!==index)));
      up.disabled=index===0;down.disabled=index===c.playlist.length-1;up.setAttribute('aria-label',`Move ${item.title} up`);down.setAttribute('aria-label',`Move ${item.title} down`);del.setAttribute('aria-label',`Remove ${item.title} from channel`);controls.append(up,down,del);
      row.append(check,poster(item,'mm-thumb'),title,controls);list.append(row);if(auto.has(index))list.append(el('li',`↳ Automatic break · ${auto.get(index)} clips`,'mm-auto-break'));
    });
    if(!c.playlist.length){const empty=el('li',null,'mm-empty');empty.append(el('span','▤'),el('h3','Let’s put this channel on air'),el('p','Pick a few tapes or link a folder. We’ll keep it playing.'),button('Choose tapes',()=>openPicker(c.id),'primary'));list.append(empty);}
    root.append(list);if(c.playlist.length>lineupLimit)root.append(button('Show more tapes',()=>{lineupLimit+=50;renderChannels();},'mm-show-more'));
    root.inert=busy;
  }
  $('addChannel').onclick=()=>newChannel([],true);
  $('manageFolders').onclick=showLibrarySettings;
  $('selectLibraryResults').onclick=()=>{librarySeries.scope(filteredLibrary()).forEach(m=>selected.add(m.id));renderLibrary();};
  return {renderLibrary,renderChannels,notify,setSection(value){section=value;paintSelection();}};
}
