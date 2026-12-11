import {setupVHSTransport} from './vhs-transport.js';
import {newId} from './ids.js';
const el=(tag,text)=>{const e=document.createElement(tag);if(text!=null)e.textContent=text;return e;};
export function setupOnDemand({api,navigate,beforePlay,returnLive,report}){
 const section=el('section');section.id='onDemand';section.className='tab';section.hidden=true;
 const heading=el('h2','On Demand'),back=el('button','← Channels'),search=el('input'),status=el('p','Choose a channel to explore its movies and shows.'),grid=el('div');
 search.type='search';search.placeholder='Search channels';search.setAttribute('aria-label','Search On Demand');grid.className='od-grid';back.hidden=true;
 section.append(heading,back,search,status,grid);document.querySelector('main').append(section);
 const nav=el('button','On Demand');nav.dataset.tab='onDemand';nav.onclick=()=>{navigate('onDemand');void loadChannels();};document.querySelector('header nav').insertBefore(nav,document.querySelector('[data-tab="library"]'));
 const dialog=el('dialog');dialog.className='od-dialog';const close=el('button','Close'),title=el('h2'),description=el('p'),choices=el('div'),video=el('video'),message=el('p'),live=el('button','Return to Live TV');
 video.controls=true;video.playsInline=true;video.hidden=true;message.setAttribute('role','status');dialog.append(close,title,description,choices,video,message,live);document.body.append(dialog);
 let channels=[],items=[],channel=null,active=null,hls=null,base=0,sequence=0,lastSaved=0,initializing=false,compatibility=false,loading=false,planReady=false,playButton=null,seekTimer=null,requestedOffset=0,skipScenes=[];const clientId=newId();
 const transport=setupVHSTransport({video,dialog,getPosition:()=>initializing?requestedOffset:base+video.currentTime,getDuration:()=>active?.duration||0,seekTo:at=>play(active,at),isReady:()=>planReady&&!loading});
 const position=id=>{try{return Number(JSON.parse(localStorage.getItem('homeCable.onDemandProgress')||'{}')[id])||0;}catch{return 0;}};
 function save(){if(!active||video.hidden||video.readyState<1||initializing)return;void api('/api/watch-progress',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({itemId:active.id,position:base+video.currentTime,completed:video.ended}),keepalive:true}).catch(()=>{});try{const saved=JSON.parse(localStorage.getItem('homeCable.onDemandProgress')||'{}'),at=base+video.currentTime;saved[active.id]=video.ended||at>=active.duration-15?0:at;localStorage.setItem('homeCable.onDemandProgress',JSON.stringify(saved));}catch{}}
 function release(){save();transport.hide();clearTimeout(seekTimer);loading=false;planReady=false;initializing=true;video.hidden=true;sequence++;hls?.destroy();hls=null;video.pause();video.removeAttribute('src');video.load();video.hidden=true;void api('/api/playback/release',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({clientId})}).catch(()=>{});}
 close.onclick=()=>dialog.close();dialog.addEventListener('close',release);live.onclick=()=>{dialog.close();returnLive();};video.addEventListener('pause',save);video.addEventListener('ended',save);video.addEventListener('timeupdate',()=>{if(Date.now()-lastSaved>5000){lastSaved=Date.now();save();}});window.addEventListener('pagehide',save);document.addEventListener('visibilitychange',()=>{if(document.hidden)save();});
 video.addEventListener('timeupdate',()=>{if(initializing||loading||video.hidden)return;const at=base+video.currentTime,scene=skipScenes.find(s=>at>=s.start-.15&&at<s.end+.15);if(scene)video.currentTime=Math.min(video.duration,scene.end+.16-base);});
 video.addEventListener('seeking',()=>{
  clearTimeout(seekTimer);
  if(!compatibility||initializing||loading||!active)return;
  const target=video.currentTime;transport.nativeSeek();
  for(let i=0;i<video.buffered.length;i++)if(target>=video.buffered.start(i)&&target<=video.buffered.end(i))return;
  seekTimer=setTimeout(()=>{if(!initializing&&!loading&&active)void play(active,base+target);},200);
 });video.addEventListener('seeked',()=>{clearTimeout(seekTimer);transport.settled();});dialog.addEventListener('close',()=>{description.hidden=false;});
 const button=(text,action)=>{const b=el('button',text);b.onclick=action;return b;};
 function draw(){grid.replaceChildren();const query=search.value.trim().toLowerCase(),rows=(channel?items:channels).filter(row=>(row.title||row.name).toLowerCase().includes(query));
  status.textContent=rows.length?`${rows.length} ${channel?'movies and series':'channels'}`:channel?'No matching titles. This channel may not have any movies or episodes yet.':'No matching channels.';
  for(const row of rows){const card=el('button');card.className='od-card';if(row.posterUrl){const img=el('img');img.src=row.posterUrl;img.alt='';img.loading='lazy';card.append(img);}else card.append(el('span',channel?'▶':String(row.number)));card.append(el('strong',row.title||row.name));if(row.type==='series')card.append(el('small','TV series'));card.onclick=()=>void(channel?details(row):loadChannel(row));grid.append(card);}}
 async function loadChannels(){channel=null;items=[];grid.replaceChildren();status.textContent='Loading channels…';search.value='';back.hidden=true;heading.textContent='On Demand';search.placeholder='Search channels';try{const catalog=await api('/api/channel-catalog');channels=catalog.channels.filter(c=>!c.adult&&!c.hidden&&c.type!=='weather'&&c.type!=='antenna');draw();}catch(e){status.textContent=e.message;}}
 async function loadChannel(selected){channel=selected;items=[];back.hidden=false;heading.textContent=selected.name;search.value='';search.placeholder='Search movies and shows';grid.replaceChildren();status.textContent='Loading titles…';const selectedId=selected.id;try{const data=await api('/api/on-demand/channels?channelId='+encodeURIComponent(selectedId));if(channel?.id!==selectedId)return;items=data.items;draw();}catch(e){status.textContent=e.message;}}
 back.onclick=()=>{search.value='';void loadChannels();};search.oninput=draw;
 async function details(row){title.textContent=row.title;description.textContent='Loading…';choices.replaceChildren();message.textContent='';dialog.showModal();try{const data=await api('/api/on-demand?id='+encodeURIComponent(row.id)+'&channelId='+encodeURIComponent(channel.id));if(!dialog.open)return;description.textContent=data.description;
   if(data.type==='movie')options(data.item);else{const seasons=el('select');seasons.setAttribute('aria-label','Season');for(const season of data.seasons){const option=el('option',season.title);option.value=season.number;seasons.append(option);}const episodes=el('div');const drawEpisodes=()=>{episodes.replaceChildren();for(const episode of data.seasons.find(s=>String(s.number)===seasons.value).episodes)episodes.append(button(episode.title,()=>options(episode,()=>{choices.replaceChildren(seasons,episodes);drawEpisodes();})));};seasons.onchange=drawEpisodes;choices.append(seasons,episodes);drawEpisodes();}
  }catch(e){description.textContent=e.message;}}
 async function options(item,backAction){
  if(!video.hidden)release();active=item;planReady=false;loading=false;
  title.textContent=item.title;description.hidden=false;description.textContent=item.description||'';choices.hidden=false;choices.replaceChildren();
  if(backAction)choices.append(button('← Episodes',backAction));
  let saved=position(item.id);
  try{const shared=await api('/api/watch-progress?id='+encodeURIComponent(item.id));if(shared.known!==false)saved=shared.position;}catch{}
  if(!dialog.open||active?.id!==item.id)return;
  requestedOffset=saved;playButton=button(saved?'Resume':'Play',()=>{
   if(loading)return;
   if(planReady){if(video.paused)void video.play().catch(playRejected);else video.pause();}
   else void play(item,requestedOffset);
  });
  choices.append(playButton);if(saved>0)choices.append(button('Start Over',()=>{if(!loading)void play(item,0);}));
 }
 function playRejected(error){
  if(error.name==='AbortError')return;
  loading=false;initializing=false;
  if(playButton){playButton.disabled=false;playButton.textContent='Play';}choices.hidden=false;for(const control of choices.children)control.hidden=control!==playButton;
  if(error.name!=='NotAllowedError'){planReady=false;if(playButton)playButton.textContent='Retry';requestedOffset=base+video.currentTime;}message.textContent=error.name==='NotAllowedError'?'Ready. Tap Play to begin.':'Could not start the video. Tap Play to try again.';
 }
 async function play(item,offset){
  if(loading)return;
  requestedOffset=offset;const turn=++sequence;clearTimeout(seekTimer);initializing=true;loading=true;planReady=false;
  if(playButton){playButton.disabled=true;playButton.textContent='Loading…';}
  video.onplaying=null;video.onloadedmetadata=null;video.onerror=null;
  video.pause();hls?.destroy();hls=null;video.removeAttribute('src');video.load();beforePlay();
  video.hidden=false;title.after(transport.stage);if(transport.stage.hidden)transport.show();description.hidden=true;choices.hidden=true;message.textContent='Loading video…';
  const failed=error=>{
   if(turn!==sequence||!dialog.open)return;
   if(!initializing&&video.readyState>=1)requestedOffset=base+video.currentTime;initializing=false;loading=false;planReady=false;
   if(playButton){playButton.disabled=false;playButton.textContent='Retry';}choices.hidden=false;for(const control of choices.children)control.hidden=control!==playButton;
   transport.settled();message.textContent=error.message||'This video could not play. Try again.';
  };
  try{
   let quality;try{quality=localStorage.getItem('homeCable.streamingQuality')||'auto';}catch{}
   const plan=await api('/api/playback',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({itemId:item.id,offset,clientId,quality,onDemand:true})});
   if(turn!==sequence||!dialog.open)return;
   skipScenes=plan.skipScenes||[];active=item;compatibility=plan.mode==='compatibility';base=plan.timestampBase||0;
   video.querySelectorAll('track').forEach(t=>t.remove());
   for(const caption of plan.subtitleTracks||[]){const track=el('track');track.kind='subtitles';track.src=caption.webUrl;track.label=caption.label;track.srclang=caption.language||'en';video.append(track);}
   video.onloadedmetadata=()=>{
    if(turn!==sequence||!dialog.open)return;
    loading=false;planReady=true;
    if(playButton){playButton.disabled=false;playButton.textContent='Play';}choices.hidden=false;for(const control of choices.children)control.hidden=control!==playButton;
    if(Math.abs(video.currentTime-(plan.position||0))>0.1)video.currentTime=plan.position||0;
    void video.play().catch(playRejected);
   };
   video.onplaying=()=>{if(turn!==sequence)return;initializing=false;loading=false;planReady=true;transport.settled();choices.hidden=true;message.textContent=plan.censored?'Censor Mode on':'';if(playButton){playButton.disabled=false;playButton.textContent='Pause';}};
   video.onpause=()=>{if(planReady&&!loading&&playButton)playButton.textContent='Resume';};
   video.onerror=()=>failed(new Error('The video could not load. Try again.'));
   if(plan.format==='hls'&&!video.canPlayType('application/vnd.apple.mpegurl')){
    if(!window.Hls?.isSupported())throw Error('This browser cannot play this video format.');
    hls=new Hls();hls.on(Hls.Events.ERROR,(_event,data)=>{if(data.fatal)failed(new Error(data.response?.code===404?'The video file or stream is no longer available.':data.error?.message||'The video stream stopped. Tap Retry.'));});hls.loadSource(plan.url);hls.attachMedia(video);
   }else{video.src=plan.url;video.load();loading=false;planReady=true;if(playButton){playButton.disabled=false;playButton.textContent='Play';}choices.hidden=false;for(const control of choices.children)control.hidden=control!==playButton;void video.play().catch(playRejected);}
  }catch(error){failed(error);}
 }
}
