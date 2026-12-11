import {brandingState} from './channel-branding.js';
export function setupOnAirGraphics({video,stage}){
  const layer=document.createElement('div');layer.className='network-graphics';layer.setAttribute('aria-hidden','true');
  const logo=document.createElement('div');logo.className='network-logo';
  const image=document.createElement('img'),text=document.createElement('span');image.alt='';logo.append(image,text);
  const next=document.createElement('div');next.className='network-next';const heading=document.createElement('small'),title=document.createElement('strong');heading.textContent='UP NEXT';next.append(heading,title);layer.append(logo,next);stage.append(layer);
  let payload=null,serverNow=0,received=0,tunedAt=null,pendingTune=false;
  video.addEventListener('playing',()=>{if(pendingTune){tunedAt=serverNow+(performance.now()-received)/1000;pendingTune=false;paint();}});
  function layout(){
    let width=video.clientWidth,height=video.clientHeight,left=video.offsetLeft,top=video.offsetTop;
    if(video.videoWidth&&video.videoHeight){const scale=Math.min(width/video.videoWidth,height/video.videoHeight),w=video.videoWidth*scale,h=video.videoHeight*scale;left+=(width-w)/2;top+=(height-h)/2;width=w;height=h;}
    Object.assign(layer.style,{left:left+'px',top:top+'px',width:width+'px',height:height+'px'});
  }
  function paint(){const state=brandingState(payload,serverNow+(performance.now()-received)/1000,tunedAt);logo.style.opacity=state.logo;next.style.opacity=state.next;}
  new ResizeObserver(layout).observe(video);video.addEventListener('loadedmetadata',layout);video.addEventListener('resize',layout);
  setInterval(paint,100);
  return {tuned(){tunedAt=null;pendingTune=true;},update(value,now){payload=value;serverNow=now;received=performance.now();layer.hidden=!payload;
    if(!payload)return;layer.dataset.corner=payload.corner;layer.style.setProperty('--logo-size',payload.size);layer.style.setProperty('--logo-margin',payload.margin);
    image.hidden=!payload.logoUrl;if(payload.logoUrl&&image.getAttribute('src')!==payload.logoUrl)image.src=payload.logoUrl;
    text.hidden=!!payload.logoUrl;text.textContent=payload.text;title.textContent=payload.nextTitle;
    image.onerror=()=>{image.hidden=true;text.hidden=false;};layout();paint();
  },clear(){payload=null;tunedAt=null;pendingTune=false;layer.hidden=true;}};
}
