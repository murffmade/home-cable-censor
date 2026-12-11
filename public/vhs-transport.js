export function tapeTime(value){const n=Math.max(0,Math.floor(Number(value)||0));return [Math.floor(n/3600),Math.floor(n/60)%60,n%60].map(n=>String(n).padStart(2,'0')).join(':');}
export const tapePosition=(value,duration)=>Math.max(0,Math.min(Math.max(0,duration-0.25),value));
export function setupVHSTransport({video,dialog,getPosition,getDuration,seekTo,isReady}){
 const make=(tag,text,cls)=>{const node=document.createElement(tag);if(text)node.textContent=text;if(cls)node.className=cls;return node;};
 const frame=make('div',null,'vhs-player');frame.hidden=true;video.before(frame);const stage=make('div',null,'vhs-stage');stage.hidden=true;frame.append(stage);stage.append(video);
 const overlay=make('div',null,'vhs-overlay');overlay.setAttribute('aria-hidden','true');
 const snow=make('div',null,'vhs-snow'),tracking=make('div',null,'vhs-tracking'),osd=make('div',null,'vhs-osd'),modeLabel=make('strong','FF ▶▶'),osdTime=make('span','00:00:00');
 osd.append(modeLabel,osdTime);overlay.append(snow,tracking,osd);stage.append(overlay);
 const deck=make('section',null,'vhs-deck');deck.hidden=true;deck.setAttribute('aria-label','Movie transport');stage.after(deck);
 const top=make('div',null,'vhs-readout'),badge=make('span','● PLAY','vhs-mode'),elapsed=make('output','00:00:00','vhs-elapsed'),total=make('span','/ 00:00:00','vhs-total'),remaining=make('span','','vhs-remaining');elapsed.setAttribute('aria-label','Current movie position');elapsed.setAttribute('aria-live','off');
 top.append(badge,elapsed,total,remaining);
 const range=make('input');range.type='range';range.min='0';range.max='0';range.step='1';range.value='0';range.setAttribute('aria-label','Movie timeline');
 const controls=make('div',null,'vhs-controls');
 const button=(name,text,action)=>{const b=make('button',text);b.type='button';b.setAttribute('aria-label',name);b.onclick=action;controls.append(b);return b;};
 let scan=0,preview=null,origin=0,wasPaused=true,lastFrame=0,raf=0,pending=false,lastNative=0;
 const duration=()=>Number(getDuration())||0,current=()=>preview??getPosition();
 const paint=()=>{const at=tapePosition(current(),duration());elapsed.textContent=tapeTime(at);total.textContent='/ '+tapeTime(duration());remaining.textContent='−'+tapeTime(Math.max(0,duration()-at))+' LEFT';range.max=String(Math.max(0,duration()-0.25));range.value=String(at);range.setAttribute('aria-valuetext',tapeTime(at)+' of '+tapeTime(duration()));range.style.setProperty('--tape-progress',(duration()?100*at/duration():0)+'%');osdTime.textContent=tapeTime(at);badge.textContent=scan?(scan<0?'◀◀ REW ':'FF ▶▶ ')+Math.abs(scan)+'×':preview!==null?'▥ TRACKING':pending?'▥ CUEING':video.paused?'Ⅱ PAUSE':'● PLAY';toggle.textContent=scan||preview!==null?'▶ PLAY HERE':video.paused?'▶ PLAY':'Ⅱ PAUSE';};
 function effect(direction){stage.classList.add('vhs-search');stage.dataset.direction=direction<0?'reverse':'forward';modeLabel.textContent=direction<0?'◀◀ REW':'FF ▶▶';}
 function stopEffect(){stage.classList.remove('vhs-search');}
 function clear(){cancelAnimationFrame(raf);raf=0;scan=0;preview=null;pending=false;stopEffect();}
 function animate(time){if(!scan)return;const dt=lastFrame?Math.min(0.25,(time-lastFrame)/1000):0;lastFrame=time;preview=tapePosition((preview??getPosition())+dt*scan,duration());modeLabel.textContent=(scan<0?'◀◀ REW ':'FF ▶▶ ')+Math.abs(scan)+'×';snow.style.backgroundImage=`url('/tuning/snow-${Math.floor(time/100)%4}.png')`;paint();if(preview<=0||preview>=duration()-0.25){scan=0;modeLabel.textContent='END OF TAPE';paint();return;}raf=requestAnimationFrame(animate);}
 function search(direction){if(pending)return;if(!isReady()&&!scan)return;if(preview===null){origin=getPosition();preview=origin;wasPaused=video.paused;video.pause();}const next=scan&&Math.sign(scan)===direction?Math.abs(scan)*2:4;scan=direction*(next>32?4:next);effect(direction);lastFrame=0;cancelAnimationFrame(raf);raf=requestAnimationFrame(animate);paint();}
 async function commit(target=current()){
  if(!duration()||pending)return;const at=tapePosition(target,duration()),direction=at>=getPosition()?1:-1;cancelAnimationFrame(raf);scan=0;preview=at;pending=true;effect(direction);modeLabel.textContent='▥ TRACKING';paint();
  try{await seekTo(at);}catch{pending=false;preview=null;stopEffect();paint();}
 }
 function cancel(){const resume=!wasPaused;clear();paint();if(resume)void video.play().catch(()=>{});}
 const rewind=button('Rewind; press again to increase speed','◀◀ REW',()=>search(-1));
 button('Back 10 seconds','−10s',()=>void commit(current()-10));
 const toggle=button('Play or pause movie','▶ PLAY',()=>{if(scan||preview!==null){void commit();return;}if(!isReady())return;if(video.paused)void video.play().catch(()=>{});else video.pause();});
 button('Forward 10 seconds','+10s',()=>void commit(current()+10));
 const forward=button('Fast forward; press again to increase speed','FF ▶▶',()=>search(1));
 button('Fullscreen','⛶',()=>{if(document.fullscreenElement)void document.exitFullscreen();else if(frame.requestFullscreen)void frame.requestFullscreen().catch(()=>video.webkitEnterFullscreen?.());else video.webkitEnterFullscreen?.();});
 const help=make('small','REW / FF: 4× · 8× · 16× · 32×   •   PLAY to watch from here','vhs-help');deck.append(top,range,controls,help);
 const beginDrag=()=>{if(preview===null){origin=getPosition();wasPaused=video.paused;video.pause();}cancelAnimationFrame(raf);scan=0;preview=Number(range.value);effect(preview>=origin?1:-1);paint();};
 range.onpointerdown=beginDrag;range.oninput=()=>{if(preview===null){origin=getPosition();wasPaused=video.paused;video.pause();}preview=Number(range.value);effect(preview>=origin?1:-1);paint();};range.onchange=()=>void commit(Number(range.value));range.onpointercancel=cancel;
 range.onpointerup=()=>{if(preview===origin&&!pending&&!scan){clear();paint();}};
 video.addEventListener('timeupdate',()=>{if(preview===null)paint();});video.addEventListener('pause',paint);video.addEventListener('playing',()=>{if(scan||preview!==null&&!pending){void commit();return;}if(pending){pending=false;preview=null;stopEffect();}paint();});
 dialog.addEventListener('keydown',event=>{if(!deck.hidden&&event.key==='Escape'&&(scan||preview!==null)){if(!pending)cancel();event.preventDefault();event.stopPropagation();return;}if(deck.hidden||event.target.closest('input,select,textarea')||event.ctrlKey||event.metaKey||event.altKey)return;let handled=true;switch(event.key.toLowerCase()){case 'arrowleft':case 'j':void commit(current()-(event.shiftKey?60:10));break;case 'arrowright':case 'l':void commit(current()+(event.shiftKey?60:10));break;case ' ':case 'k':toggle.click();break;case 'home':void commit(0);break;case 'end':void commit(duration()-1);break;case 'escape':if(scan||preview!==null)cancel();else handled=false;break;default:handled=false;}if(handled){event.preventDefault();event.stopPropagation();}});
 document.addEventListener('visibilitychange',()=>{if(document.hidden){clear();paint();}});dialog.addEventListener('close',()=>{if(document.fullscreenElement===frame)void document.exitFullscreen();clear();frame.hidden=true;stage.hidden=true;deck.hidden=true;});
 return {show(){frame.hidden=false;stage.hidden=false;deck.hidden=false;clear();paint();},hide(){clear();frame.hidden=true;stage.hidden=true;deck.hidden=true;},nativeSeek(){if(scan||pending||preview!==null)return;lastNative=getPosition();effect(1);modeLabel.textContent='▥ TRACKING';osdTime.textContent=tapeTime(lastNative);},settled(){if(pending){pending=false;preview=null;}if(!scan&&preview===null)stopEffect();paint();},get stage(){return frame;}};
}
