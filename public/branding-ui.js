import {brandingDefaults,brandingPayload,brandingState} from './channel-branding.js';
const el=(tag,text,cls)=>{const e=document.createElement(tag);if(text!=null)e.textContent=text;if(cls)e.className=cls;return e;};
const button=(text,action,cls)=>{const b=el('button',text,cls);b.type='button';b.onclick=action;return b;};
const label=(text,input)=>{const l=el('label',text);l.append(input);return l;};
function select(name,options,value){const input=el('select');input.setAttribute('aria-label',name);for(const [id,title] of options)input.add(new Option(title,id));input.value=value;return input;}
function numeric(name,value,min,max,step=1){const input=el('input');Object.assign(input,{type:'number',value,min,max,step,required:true});input.setAttribute('aria-label',name);return input;}
export function setupBrandingControls({getLibrary,api,change,mutate,sheet,close,report}){
  function open(channelId){
    const channel=getLibrary().channels.find(c=>c.id===channelId);if(!channel)return;
    const draft={...brandingDefaults(),...channel.branding};
    const body=sheet('Logo & on-air graphics',channel.name+' · Make it feel like your own network.');
    const form=el('form',null,'branding-form'),notice=el('p',null,'mm-series-notice');notice.setAttribute('role','alert');form.append(notice);
    const enabled=el('input');enabled.type='checkbox';enabled.checked=draft.enabled;form.append(label('Enable channel logo',enabled));enabled.parentElement.className='branding-toggle';
    const preview=el('div',null,'branding-preview');preview.append(el('p','LIVE PROGRAM · PREVIEW'));
    const layer=el('div',null,'network-graphics'),logo=el('div',null,'network-logo'),image=el('img'),logoText=el('span'),next=el('div',null,'network-next');image.alt='';logo.append(image,logoText);next.append(el('small','UP NEXT'),el('strong','The next show on this channel'));layer.append(logo,next);preview.append(layer);form.append(preview);
    const timeline=el('input');timeline.type='range';timeline.min=0;timeline.max=120;timeline.step=0.1;timeline.value=5;timeline.setAttribute('aria-label','Preview show position');
    let previewTunedAt=null;
    const timelineText=el('p',null,'branding-timeline'),controls=el('div',null,'branding-controls');
    for(const [name,time] of [['Show begins',2],['Middle of show',60],['Show ending',110]])controls.append(button(name,()=>{previewTunedAt=null;timeline.value=time;paint();}));
    controls.append(button('Tune in mid-show',()=>{previewTunedAt=58;timeline.value=60;paint();}));
    form.append(timeline,timelineText,controls);
    const upload=el('input');upload.type='file';upload.accept='image/png,image/jpeg,image/webp,image/gif';upload.setAttribute('aria-label','Upload channel logo');form.append(label('UPLOAD LOGO',upload),el('p','PNG, JPEG, WebP, or animated GIF · maximum 20 MB. GIFs are optimized to 320 × 180, 12 fps, and up to a 30-second loop for TV playback.','hint'));
    const remove=button('Use text instead of image',()=>{draft.logoUrl='';paint();},'mm-wide');form.append(remove);
    const text=el('input');text.value=draft.text;text.maxLength=40;text.placeholder=channel.name;text.setAttribute('aria-label','Logo text');form.append(label('TEXT LOGO / IMAGE FALLBACK',text));
    const mode=select('Logo timing',[['always','Always on'],['bookends','Show opening + show ending'],['intro','Show opening only'],['ending','Show ending only'],['tune-only','Only when tuning to the channel']],draft.mode);
    const corner=select('Logo corner',[['bottom-right','Bottom right'],['bottom-left','Bottom left'],['top-right','Top right'],['top-left','Top left']],draft.corner);
    form.append(label('LOGO TIMING',mode),label('CORNER',corner));
    const tuneIn=el('input');tuneIn.type='checkbox';tuneIn.checked=draft.tuneIn;form.append(label('Briefly show logo when tuning to this channel',tuneIn));tuneIn.parentElement.className='branding-toggle';
    const tuneDuration=numeric('Tune-in logo duration',draft.tuneInSeconds,3,60);form.append(label('TUNE-IN DURATION (SECONDS)',tuneDuration));
    const size=numeric('Logo size',draft.size,6,20),opacity=numeric('Logo opacity',Math.round(draft.opacity*100),20,100),margin=numeric('Logo edge inset',draft.margin,2,10);
    form.append(label('SIZE (% OF PICTURE WIDTH)',size),label('OPACITY (%)',opacity),label('DISTANCE FROM EDGE (%)',margin));
    const intro=numeric('Opening logo duration',draft.introSeconds,5,300),ending=numeric('Ending logo duration',draft.endSeconds,5,300),fade=numeric('Fade duration',draft.fadeSeconds,0,5,0.5);
    form.append(label('OPENING DURATION (SECONDS)',intro),label('BEFORE SHOW ENDS (SECONDS)',ending),label('FADE IN / OUT (SECONDS)',fade));
    const upNext=select('Up next label',[['off','No Up next label'],['ending','Show Up next near the end'],['with-logo','Show Up next whenever the logo appears']],draft.upNext);form.append(label('UP NEXT',upNext));
    const breaks=el('input');breaks.type='checkbox';breaks.checked=draft.duringBreaks;form.append(label('Also show graphics during commercials & bumpers',breaks));breaks.parentElement.className='branding-toggle';
    form.append(el('p','Timings follow the actual broadcast, including when you join a show halfway through. Up next skips commercials and bumpers. System Picture in Picture shows the video without these overlays. Roku needs the updated Home Cable package.','hint'));
    const submit=el('button','Save channel graphics','primary mm-wide');submit.type='submit';form.append(submit);body.append(form);
    function read(){if(mode.value==='tune-only')tuneIn.checked=true;tuneIn.disabled=mode.value==='tune-only';Object.assign(draft,{enabled:enabled.checked,text:text.value.trim(),mode:mode.value,corner:corner.value,size:Number(size.value),opacity:Number(opacity.value)/100,margin:Number(margin.value),introSeconds:Number(intro.value),endSeconds:Number(ending.value),fadeSeconds:Number(fade.value),upNext:upNext.value,duringBreaks:breaks.checked,tuneIn:tuneIn.checked,tuneInSeconds:Number(tuneDuration.value)});}
    function paint(){
      read();const at=Number(timeline.value),payload=brandingPayload({...channel,branding:draft},[{title:'Current show',kind:'program',start:0,end:120},{title:'Next show',kind:'program',start:120,end:240}]),state=brandingState(payload,at,previewTunedAt);
      layer.dataset.corner=draft.corner;layer.style.setProperty('--logo-size',draft.size);layer.style.setProperty('--logo-margin',draft.margin);logo.style.opacity=state.logo;next.style.opacity=state.next;
      image.hidden=!draft.logoUrl;if(draft.logoUrl)image.src=draft.logoUrl;logoText.hidden=!!draft.logoUrl;logoText.textContent=draft.text||channel.name;
      timelineText.textContent=`Preview · ${Math.round(at)} seconds into a 2-minute show · ${state.logo?'Logo on':'Logo off'}${state.next?' · Up next on':''}`;
      remove.hidden=!draft.logoUrl;
    }
    timeline.oninput=paint;form.oninput=paint;form.onchange=paint;
    upload.onchange=async()=>{
      const file=upload.files[0];if(!file)return;notice.textContent='';if(file.size>20*1024*1024){notice.textContent='Choose an image smaller than 20 MB.';return;}
      submit.disabled=true;upload.disabled=true;
      try{const image=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(Error('Could not read this image.'));reader.readAsDataURL(file);});const result=await api(`/api/channels/${encodeURIComponent(channelId)}/logo`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({image})});draft.logoUrl=result.url;enabled.checked=true;paint();}
      catch(error){notice.textContent=error.message;}
      finally{submit.disabled=false;upload.disabled=false;}
    };
    form.onsubmit=async event=>{event.preventDefault();read();if(await mutate(()=>change(next=>{const c=next.channels.find(c=>c.id===channelId);if(!c)throw Error('This channel was removed.');c.branding={...draft};}))){close();report('Channel graphics saved. Browser playback updates automatically; tune-in logos on Roku need Home Cable build 10 or newer.');}};
    paint();
  }
  return {open};
}
