export const brandingDefaults=()=>({enabled:false,logoUrl:'',text:'',corner:'bottom-right',size:12,margin:4,opacity:0.8,mode:'bookends',introSeconds:15,endSeconds:45,fadeSeconds:1.5,upNext:'ending',duringBreaks:false,tuneIn:false,tuneInSeconds:10});
export function validateBranding(value){
  if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Invalid channel branding settings.');
  if(typeof value.enabled!=='boolean'||typeof value.duringBreaks!=='boolean'||!['top-left','top-right','bottom-left','bottom-right'].includes(value.corner)||!['always','bookends','intro','ending','tune-only'].includes(value.mode)||!['off','ending','with-logo'].includes(value.upNext))throw Error('Choose valid logo placement and timing options.');
  if(typeof value.logoUrl!=='string'||value.logoUrl&&!/^\/api\/channel-logos\/[a-f0-9-]{36}\.(?:png|gif)$/.test(value.logoUrl)||typeof value.text!=='string'||value.text.length>40)throw Error('Choose an uploaded channel logo or up to 40 characters of logo text.');
  if(value.tuneIn!==undefined&&typeof value.tuneIn!=='boolean'||value.tuneInSeconds!==undefined&&(!Number.isFinite(value.tuneInSeconds)||value.tuneInSeconds<3||value.tuneInSeconds>60))throw Error('Choose a tune-in logo duration between 3 and 60 seconds.');
  for(const [key,min,max] of [['size',6,20],['margin',2,10],['opacity',0.2,1],['introSeconds',5,300],['endSeconds',5,300],['fadeSeconds',0,5]])if(!Number.isFinite(value[key])||value[key]<min||value[key]>max)throw Error(`Invalid logo ${key}.`);
  return value;
}
export function brandingPayload(channel,slots){
  const config={...brandingDefaults(),...channel.branding},current=slots[0];
  if(!config.enabled||!current)return null;
  const suppressed=current.kind!=='program'&&!config.duringBreaks;
  if(suppressed&&!config.tuneIn)return null;
  const start=current.start,end=current.end;
  let windows=config.mode==='always'?[[start,end]]:[];
  if(['intro','bookends'].includes(config.mode))windows.push([start,Math.min(end,start+config.introSeconds)]);
  if(['ending','bookends'].includes(config.mode))windows.push([Math.max(start,end-config.endSeconds),end]);
  if(suppressed)windows=[];
  windows.sort((a,b)=>a[0]-b[0]);
  if(windows.length===2&&windows[1][0]<=windows[0][1])windows=[[windows[0][0],Math.max(windows[0][1],windows[1][1])]];
  const next=slots.find(s=>s.kind==='program'&&s.start>=end);
  return {...config,...(config.logoUrl.endsWith('.gif')?{logoStillUrl:config.logoUrl.replace(/\.gif$/,'.png'),logoAnimationUrl:config.logoUrl.replace(/\.gif$/,'.webp')}:{}),text:config.text||channel.name,windows,nextTitle:next?.title||'',nextStart:next?.start??null,nextWindows:config.upNext==='off'||!next?[]:config.upNext==='with-logo'?windows:[[Math.max(start,end-config.endSeconds),end]]};
}
export function windowOpacity(windows,now,fade){
  let opacity=0;for(const [start,end] of windows||[])if(now>=start&&now<end)opacity=Math.max(opacity,fade?Math.max(0,Math.min(1,(now-start)/fade,(end-now)/fade)):1);return opacity;
}
export function brandingState(payload,now,tunedAt=null){
  if(!payload)return {logo:0,next:0};
  const tune=payload.tuneIn&&tunedAt!==null?windowOpacity([[tunedAt,tunedAt+payload.tuneInSeconds]],now,payload.fadeSeconds):0;
  const logo=Math.max(tune,windowOpacity(payload.windows,now,payload.fadeSeconds))*payload.opacity;
  const next=Math.max(payload.upNext==='with-logo'&&payload.nextTitle?tune:0,windowOpacity(payload.nextWindows,now,payload.fadeSeconds))*payload.opacity;
  return {logo,next:Math.min(logo,next)};
}
