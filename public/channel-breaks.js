import {compileBroadcast,broadcastSlots} from './broadcast.js';
const el=(tag,text,cls)=>{const e=document.createElement(tag);if(text!=null)e.textContent=text;if(cls)e.className=cls;return e;};
const button=(text,action)=>{const b=el('button',text);b.type='button';b.onclick=action;return b;};
const defaults=()=>({enabled:false,commercialCount:2,bumperPlacement:'after',commercialIds:null,bumperIds:null});
export function setupBreakControls({saveSettings,savePromos,loadPromoStatus,connectFolder,refresh}) {
  const drafts=new Map();
  return function renderBreaks(channel,media) {
    const saved={...defaults(),...channel.autoBreaks},serialized=JSON.stringify(saved);
    let state=drafts.get(channel.id);
    if(!state||!state.dirty&&state.base!==serialized){state={value:structuredClone(saved),base:serialized,dirty:false};drafts.set(channel.id,state);}
    const config=state.value,root=el('section',null,'cc-breaks');root.setAttribute('aria-label','Automatic commercial breaks');
    if(channel.autoPromos){
      const section=el('section',null,'cc-auto-promos');section.append(el('h3','Up next promos'),el('p',`Clips from the next show or movie, announced by ${channel.autoPromos.voiceName}. Prepared ahead of time and reused across viewers.`,'hint'));
      const toggle=el('input');toggle.type='checkbox';toggle.checked=channel.autoPromos.enabled;
      const label=el('label',null,'cc-break-toggle');label.append(toggle,el('span','Automatically announce the next program'));section.append(label);
      toggle.onchange=async()=>{toggle.disabled=true;const ok=await savePromos(channel.id,{...channel.autoPromos,enabled:toggle.checked});if(!ok)toggle.checked=channel.autoPromos.enabled;toggle.disabled=false;refresh();};
      const status=el('p','Checking promo generator…','hint');section.append(status,el('p','Narration uses your ElevenLabs credits. Cached promos are reused. If generation is unavailable, a station bumper plays instead.','hint'));root.append(section);
      loadPromoStatus(channel.id).then(value=>{status.textContent=value.error||`${value.preparing?'Preparing the next promo · ':''}${value.generated||0} promos prepared this session · ${value.dailyCharacters||0} / ${value.dailyLimit} narration characters today`;}).catch(()=>{status.textContent='Promo status is temporarily unavailable.';});
    }
    const top=el('div',null,'cc-breaks-heading');top.append(el('div'));
    top.firstChild.append(el('span','LET THE STATION RUN ITSELF','eyebrow'),el('h3','Automatic breaks'),el('p','Keep shows in your lineup. We’ll rotate commercials and bumpers between them, including when the channel loops.','hint'));
    const enabled=el('input');enabled.type='checkbox';enabled.checked=config.enabled;
    const toggle=el('label',null,'cc-break-toggle');toggle.append(enabled,el('span','Enable automatic breaks'));top.append(toggle);root.append(top);
    const fields=el('div',null,'cc-break-fields'),preview=el('div',null,'cc-break-preview');
    const count=el('select');count.setAttribute('aria-label','Commercials per break');for(let i=0;i<=6;i++)count.add(new Option(i?`${i} commercial${i===1?'':'s'} per break`:'No commercials',i));count.value=config.commercialCount;
    const placement=el('select');placement.setAttribute('aria-label','Bumper placement');for(const [value,label] of [['after','Bumper before next show'],['before','Bumper before commercials'],['both','Bumpers before and after commercials'],['none','No bumpers']])placement.add(new Option(label,value));placement.value=config.bumperPlacement;
    const countLabel=el('label','COMMERCIAL BREAK');countLabel.append(count);const bumperLabel=el('label','STATION BUMPERS');bumperLabel.append(placement);fields.append(countLabel,bumperLabel);root.append(fields);
    const pools=el('div',null,'cc-break-pools');root.append(pools);
    const apply=button('Apply automatic breaks',async()=>{
      const value=structuredClone(config);
      if(await saveSettings(channel.id,value)){state.dirty=false;state.base=JSON.stringify(value);refresh();}
    });apply.className='primary';
    const savedNote=el('span',null,'hint');
    function changed(){state.dirty=true;drawPreview();}
    enabled.onchange=()=>{config.enabled=enabled.checked;changed();};count.onchange=()=>{config.commercialCount=Number(count.value);changed();};placement.onchange=()=>{config.bumperPlacement=placement.value;changed();};
    for(const [kind,field,title] of [['commercial','commercialIds','Commercial rotation'],['bumper','bumperIds','Bumper rotation']]){
      const available=media.filter(m=>m.kind===kind),group=el('div',null,'cc-break-pool');
      const label=el('label',title.toUpperCase()),select=el('select');select.setAttribute('aria-label',title);
      select.add(new Option(`All ${kind}s in library (${available.length})`,'all'));select.add(new Option(`Choose ${kind}s for this channel`,'selected'));select.value=config[field]==null?'all':'selected';label.append(select);group.append(label);
      const list=el('div',null,'cc-break-clips');
      function drawClips(){
        list.replaceChildren();list.hidden=config[field]==null;
        if(config[field]==null)return;
        const actions=el('div',null,'cc-break-clip-actions');actions.append(button('Select all',()=>{config[field]=available.map(m=>m.id);changed();drawClips();}),button('Clear',()=>{config[field]=[];changed();drawClips();}));list.append(actions);
        if(!available.length)list.append(el('p',`No ${kind}s yet. Connect a folder below or set video types in Tape Library.`,'hint'));
        for(const item of available){const row=el('label',null,'cc-check'),check=el('input');check.type='checkbox';check.checked=config[field].includes(item.id);check.disabled=!config.enabled;
          check.onchange=()=>{config[field]=check.checked?[...config[field],item.id]:config[field].filter(id=>id!==item.id);changed();};row.append(check,el('span',item.title));list.append(row);}
      }
      select.onchange=()=>{config[field]=select.value==='all'?null:[];changed();drawClips();};drawClips();group.append(list);pools.append(group);
    }
    function drawPreview(){
      for(const control of root.querySelectorAll('.cc-break-fields select,.cc-break-pools select,.cc-break-pools input,.cc-break-pools button'))control.disabled=!config.enabled;
      apply.disabled=!state.dirty;
      savedNote.textContent=state.dirty?'Unsaved changes':saved.enabled?'Automatic breaks are on':'Automatic breaks are off';
      preview.replaceChildren();const draft={...channel,epoch:0,autoBreaks:{...config}},model=compileBroadcast(draft,media);
      if(!config.enabled){preview.append(el('p','Turn this on to add breaks automatically. Your manually arranged lineup stays saved.','hint'));return;}
      const pattern=el('div',null,'cc-break-pattern');pattern.append(el('span','SHOW'));
      if(model.pools.bumper.length&&['before','both'].includes(config.bumperPlacement))pattern.append(el('i','→'),el('span','BUMPER'));
      if(model.commercialCount)pattern.append(el('i','→'),el('span',`${model.commercialCount} COMMERCIAL${model.commercialCount===1?'':'S'}`));
      if(model.pools.bumper.length&&['after','both'].includes(config.bumperPlacement))pattern.append(el('i','→'),el('span','BUMPER'));
      if(draft.autoPromos?.enabled)pattern.append(el('i','→'),el('span','UP NEXT PROMO'));
      pattern.append(el('i','→'),el('span','NEXT SHOW'));preview.append(pattern);
      for(const warning of model.warnings)preview.append(el('p',warning,'cc-break-warning'));
      if(!channel.playlist.length)preview.append(el('p','Add a show or link a program folder to start this channel. Breaks will follow automatically.','hint'));
      if(model.counts.commercial||model.counts.bumper||draft.autoPromos?.enabled){
        const sample=el('details');sample.append(el('summary','Preview the broadcast order'));
        const list=el('ol');for(const slot of broadcastSlots(draft,media,0,Math.min(12,model.template.length*model.rounds))){const row=el('li');row.append(el('span',slot.title),el('small',slot.automaticBreak?`AUTO ${slot.kind.toUpperCase()}`:slot.kind.toUpperCase()));list.append(row);}sample.append(list);preview.append(sample);
      }
    }
    root.append(preview);
    const footer=el('div',null,'cc-break-actions');footer.append(apply,savedNote);root.append(footer);
    const connect=el('details',null,'cc-break-connect');connect.append(el('summary','+ Add a commercials or bumpers folder'));
    connect.append(el('p','Videos stay in their folder. New clips import automatically and join rotations that use “All” clips. This folder won’t be added to the show lineup.','hint'));
    const path=el('input');path.placeholder='Folder path on this PC';path.setAttribute('aria-label','Break clips folder path');
    const type=el('select');type.setAttribute('aria-label','Break folder type');type.add(new Option('Commercials','commercial'));type.add(new Option('Bumpers','bumper'));
    connect.append(path,type,button('Connect break folder',()=>connectFolder(path.value,type.value)));root.append(connect);drawPreview();return root;
  };
}
