const $ = id => document.getElementById(id);
const element = (tag, text, cls) => { const e=document.createElement(tag);if(text!=null)e.textContent=text;if(cls)e.className=cls;return e; };
const time = value => new Date(value*1000).toLocaleTimeString([], {hour:'numeric',minute:'2-digit'});
const day = value => new Date(value*1000).toLocaleDateString([], {month:'short',day:'numeric'});
const stamp = slot => `${slot.id}:${slot.start}`;
const liveWindow = now => Math.floor(now/1800)*1800;
const readable = value => String(value || '').replace(/&(#x[0-9a-f]+|#\d+|amp|quot|apos|lt|gt|nbsp);/gi, (match, entity) => {
  const named={amp:'&',quot:'"',apos:"'",lt:'<',gt:'>',nbsp:' '};
  if(!entity.startsWith('#'))return named[entity.toLowerCase()];
  const code=entity[1].toLowerCase()==='x'?parseInt(entity.slice(2),16):Number(entity.slice(1));
  return code>0&&code<=0x10ffff?String.fromCodePoint(code):match;
});

export function setupBrowserGuide({api,getTuned,watch,expand,report}) {
  const grid=$('epgGrid'), screen=$('screen');
  const mobileTV=()=>matchMedia('(max-width:700px), (orientation:landscape) and (max-height:540px) and (max-width:1000px)').matches;
  const previewButton=element('button','Watch TV ↗','epg-mobile-watch');
  previewButton.type='button';previewButton.setAttribute('aria-label','Watch current channel');
  previewButton.onclick=()=>{const id=getTuned();if(id)watch(id);};
  $('epgPreview').append(previewButton);
  let data, opened=false, busy=false, start=null, channelId, selectedTime=0, followNow=true, receivedAt=0, signature='', futureChannel;
  const now=()=>data ? data.now+(performance.now()-receivedAt)/1000 : Date.now()/1000;
  const channel=()=>data?.channels.find(c=>c.id===channelId);
  const program=()=>channel()?.listings.find(s=>s.start<=selectedTime&&s.end>selectedTime);
  function previewLayout() {
    if(!opened)return;
    const r=$('epgPreview').getBoundingClientRect(),p=screen.getBoundingClientRect();
    for(const [key,value] of Object.entries({left:r.left-p.left-screen.clientLeft,top:r.top-p.top-screen.clientTop,width:r.width,height:r.height}))screen.style.setProperty(`--preview-${key}`,`${value}px`);
  }
  new ResizeObserver(previewLayout).observe($('epgPreview'));
  window.addEventListener('resize',previewLayout);
  document.addEventListener('fullscreenchange',previewLayout);
  function paintDetails() {
    const c=channel(),s=program(),current=now();
    $('epgClock').textContent=`${day(current)} / ${time(current)}`;
    const tuned=data?.channels.find(c=>c.id===getTuned());
    $('epgPreviewCaption').textContent=tuned?`WATCHING ${String(tuned.number).padStart(2,'0')} / ${tuned.name}`:'LIVE PREVIEW / CHOOSE A CHANNEL';
    $('epgTitle').textContent=s?.title || (c?'This channel is off air':'Your cable system is ready');
    $('epgTag').textContent=c?`${s?(s.start>current?'UPCOMING':'ON NOW'):'OFF AIR'} / ${String(c.number).padStart(2,'0')} ${c.name}`:'HOME CABLE';
    $('epgMeta').textContent=s?[`${day(s.start)} · ${time(s.start)} – ${time(s.end)}`,s.year,s.duration<60?`${Math.round(s.duration)} sec`:`${Math.ceil(s.duration/60)} min`,s.contentRating,s.hasSubtitles?'CC':null].filter(Boolean).join(' · '):'';
    $('epgDescription').textContent=s?readable([s.genres?.slice(0,2).join(' / '),s.description || (s.start>current?'This program is coming up. You can tune to the channel’s current live broadcast.':'Join the broadcast in progress. Your channels keep running while you browse.')].filter(Boolean).join(' · ')):c?'Add videos or link a folder to this channel in Channel Control.':'Create a channel in Channel Control to start broadcasting.';
    $('epgWatch').disabled=!c?.slots.length;
    $('epgWatch').textContent=s?.start>current?'Watch this channel live ↗':'Watch channel live ↗';
    const poster=$('epgPoster'),url=s?.posterUrl || '';
    if(poster.dataset.url!==url){poster.dataset.url=url;poster.hidden=!url;if(url)poster.src=url;else poster.removeAttribute('src');}
    poster.onerror=()=>poster.hidden=true;
    $('epgPrevious').disabled=start<=liveWindow(current);
    $('epgNext').disabled=start>=liveWindow(current)+81000;
    const line=grid.querySelector('.epg-now-line');
    if(line){line.style.left=`${(current-start)/5400*100}%`;line.hidden=current<start||current>=start+5400;}
    for(const cell of grid.querySelectorAll('[data-start]')){
      const chosen=cell.dataset.channel===channelId&&Number(cell.dataset.start)<=selectedTime&&Number(cell.dataset.end)>selectedTime;
      cell.classList.toggle('selected',chosen);cell.setAttribute('aria-selected',String(chosen));cell.querySelector('button').tabIndex=chosen?0:-1;
      const from=Number(cell.dataset.start),until=Number(cell.dataset.end);
      cell.querySelector('small').textContent=from<=current&&until>current?`ON NOW · ${Math.max(1,Math.ceil((until-current)/60))} MIN LEFT`:time(from);
    }
    for(const row of grid.querySelectorAll('.epg-row'))row.classList.toggle('selected-channel',row.dataset.channel===channelId);
  }
  function focusSelection() {
    const target=grid.querySelector('.epg-cell.selected button')||grid.querySelector(`.epg-row[data-channel="${CSS.escape(channelId||'')}"] .epg-station`)||grid;
    target.focus({preventScroll:true});
    const r=target.getBoundingClientRect(),g=grid.getBoundingClientRect();
    if(r.top<g.top+40)grid.scrollTop-=g.top+40-r.top;
    else if(r.bottom>g.bottom)grid.scrollTop+=r.bottom-g.bottom;
    if(target.closest('.epg-cell')){
      const stationWidth=parseFloat(getComputedStyle(grid).getPropertyValue('--station-width'))+4;
      if(r.left<g.left+stationWidth)grid.scrollLeft-=g.left+stationWidth-r.left;
      else if(r.right>g.right&&r.width<g.width-stationWidth)grid.scrollLeft+=r.right-g.right;
    }
  }
  function select(c,s,focus=false) {
    channelId=c.id;
    if(s){selectedTime=Math.max(now(),s.start+0.01);followNow=s.start<=now();}
    else if(followNow)selectedTime=now();
    paintDetails();if(focus)focusSelection();
  }
  function activate(c=channel(),s=program()) {
    if(data?.windowStart!==start)return;
    if(!c?.slots.length)return;
    if(s?.start>now()){
      futureChannel=c.id;$('epgFutureTitle').textContent=s.title;
      $('epgFutureDescription').textContent=`Starts ${day(s.start)} at ${time(s.start)}. This is a live channel. Watch what’s on this channel now?`;
      $('epgFuture').showModal();return;
    }
    watch(c.id);
  }
  function draw() {
    if(!data)return;
    if(!channel())channelId=data.channels.find(c=>c.id===getTuned())?.id||data.channels[0]?.id;
    if(followNow)selectedTime=now();
    const nextSignature=JSON.stringify([data.windowStart,data.channels.map(c=>[c.id,c.name,c.number,c.listings,c.slots.length]),getTuned()]);
    if(nextSignature===signature){paintDetails();return;}
    signature=nextSignature;
    const hadFocus=grid.contains(document.activeElement),top=grid.scrollTop,left=grid.scrollLeft;
    grid.replaceChildren();grid.setAttribute('aria-rowcount',data.channels.length+1);
    const header=element('div',null,'epg-grid-header');header.setAttribute('role','row');
    const stationHeader=element('div','CHANNEL','epg-station-header');stationHeader.setAttribute('role','columnheader');
    const times=element('div',null,'epg-times');
    for(let i=0;i<3;i++){const t=element('span',time(start+i*1800));t.setAttribute('role','columnheader');times.append(t);}
    header.append(stationHeader,times);grid.append(header);
    const rows=element('div',null,'epg-rows');
    for(const c of data.channels){
      const row=element('div',null,'epg-row');row.setAttribute('role','row');row.dataset.channel=c.id;
      const station=element('button',null,'epg-station');station.type='button';station.tabIndex=-1;
      station.setAttribute('aria-label',`Channel ${c.number} ${c.name}${c.id===getTuned()?' currently watching':''}`);
      station.append(element('strong',String(c.number).padStart(2,'0')),element('span',c.name),element('small',c.slots.length?(c.id===getTuned()?'▶ WATCHING':'LIVE CHANNEL'):'OFF AIR'));
      station.onclick=()=>{select(c,undefined,!mobileTV());if(mobileTV())activate(c,c.slots[0]);};station.ondblclick=()=>{if(!mobileTV())activate(c,c.slots[0]);};
      const stationCell=element('div',null,'epg-station-cell');stationCell.setAttribute('role','rowheader');stationCell.append(station);
      const track=element('div',null,'epg-track');track.setAttribute('role','presentation');
      for(const s of c.listings){
        const lo=Math.max(start,s.start),hi=Math.min(start+5400,s.end);if(hi<=lo)continue;
        const cell=element('div',null,'epg-cell');cell.setAttribute('role','gridcell');cell.dataset.channel=c.id;cell.dataset.start=s.start;cell.dataset.end=s.end;
        cell.style.left=`${(lo-start)/5400*100}%`;cell.style.width=`${(hi-lo)/5400*100}%`;cell.dataset.kind=s.kind;
        const b=element('button');b.type='button';b.tabIndex=-1;b.dataset.slot=stamp(s);
        b.setAttribute('aria-label',`${s.title}, ${time(s.start)} to ${time(s.end)}, channel ${c.number}`);b.title=`${s.title} · ${time(s.start)} – ${time(s.end)}`;
        b.append(element('strong',s.title),element('small',s.start<=now()&&s.end>now()?`ON NOW · ${Math.max(1,Math.ceil((s.end-now())/60))} MIN LEFT`:time(s.start)));
        b.onclick=()=>{select(c,s);if(mobileTV())activate(c,s);};b.ondblclick=()=>{if(!mobileTV())activate(c,s);};b.onfocus=()=>{channelId=c.id;selectedTime=followNow?now():Math.min(s.end-0.01,Math.max(s.start+0.01,selectedTime));paintDetails();};
        cell.append(b);track.append(cell);
      }
      if(!c.listings.length){const empty=element('button','Off air · Add content in Channel Control','epg-off-air');empty.type='button';empty.onclick=()=>select(c);empty.tabIndex=-1;track.append(empty);}
      row.append(stationCell,track);rows.append(row);
    }
    const marker=element('div',null,'epg-now-track'),line=element('span',null,'epg-now-line');marker.append(line);rows.append(marker);grid.append(rows);
    if(!data.channels.length)grid.append(element('p','No channels yet. Create your first channel in Channel Control.','epg-empty'));
    grid.scrollTop=top;grid.scrollLeft=left;paintDetails();if(hadFocus)focusSelection();requestAnimationFrame(previewLayout);
  }
  async function refresh() {
    if(!opened||busy)return;
    const clock=now();if(followNow)start=liveWindow(clock);
    const requested=start??liveWindow(clock);busy=true;
    grid.setAttribute('aria-busy','true');
    try{
      const result=await api(`/api/guide?grid=1&start=${requested}`);
      if(!opened||requested!==start)return;
      data={...result,channels:result.channels.filter(c=>c.adult!==true)};receivedAt=performance.now();
      if(!followNow&&selectedTime<result.now){followNow=true;selectedTime=result.now;start=liveWindow(result.now);}
      if(result.windowStart!==start)return;
      draw();$('epgStatus').textContent=followNow?'LIVE TV / SELECT A PROGRAM TO EXPLORE':`BROWSING ${day(selectedTime)} · ${time(selectedTime)} / HOME RETURNS TO NOW`;
    }catch(e){$('epgStatus').textContent=`Guide unavailable: ${e.message}. Retrying…`;report(e);}
    finally{busy=false;grid.setAttribute('aria-busy','false');if(opened&&requested!==start)void refresh();}
  }
  async function moveWindow(value,focus=true) {
    const base=liveWindow(now());start=Math.max(base,Math.min(base+81000,value));followNow=start===base;selectedTime=followNow?now():start;
    await refresh();if(focus&&opened)focusSelection();
  }
  function key(event) {
    const name=event.key.toLowerCase();
    if(!['arrowup','arrowdown','arrowleft','arrowright','pageup','pagedown','home','enter'].includes(name))return false;
    if(name==='enter'&&!event.target.closest('.epg-cell,.epg-station,.epg-off-air')&&event.target!==grid)return false;
    event.preventDefault();if(!data)return true;
    if(name==='enter'){activate();return true;}
    if(name==='home'){void moveWindow(liveWindow(now()));return true;}
    const index=data.channels.findIndex(c=>c.id===channelId),c=channel();if(!c)return true;
    if(['arrowup','arrowdown','pageup','pagedown'].includes(name)){
      const delta=(name==='arrowup'||name==='pageup'?-1:1)*(name.startsWith('page')?5:1);
      channelId=data.channels[(index+delta%data.channels.length+data.channels.length)%data.channels.length].id;paintDetails();focusSelection();return true;
    }
    const s=program();if(!s)return true;
    const target=name==='arrowright'?s.end+0.01:s.start-0.01;
    selectedTime=Math.min(now()+82800,Math.max(now(),target));followNow=selectedTime<=now();
    if(selectedTime<start||selectedTime>=start+5400){start=liveWindow(selectedTime);void refresh().then(focusSelection);}else{paintDetails();focusSelection();}
    return true;
  }
  $('epgWatch').onclick=()=>{const c=channel();if(c?.slots.length)watch(c.id);};
  $('epgNext').onclick=()=>moveWindow(start+5400,false);$('epgPrevious').onclick=()=>moveWindow(start-5400,false);$('epgNow').onclick=()=>moveWindow(liveWindow(now()),false);
  $('epgExpand').onclick=()=>{expand();previewLayout();};
  $('epgFutureWatch').onclick=()=>{const id=futureChannel;$('epgFuture').close();if(data?.channels.some(c=>c.id===id))watch(id);};
  $('epgFutureCancel').onclick=()=>$('epgFuture').close();$('epgFuture').addEventListener('close',()=>{if(opened)focusSelection();});
  return {
    async open(){opened=true;followNow=true;selectedTime=now();start=liveWindow(now());channelId=getTuned()||channelId;await refresh();previewLayout();if(opened)focusSelection();},
    close(){opened=false;if($('epgFuture').open)$('epgFuture').close();},refresh,key
  };
}
