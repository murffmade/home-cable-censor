const el=(tag,text,cls)=>{const node=document.createElement(tag);if(text)node.textContent=text;if(cls)node.className=cls;return node;};
export function setupFolderConnector({api,channelId,privateOnly,connect}){
 const root=el('section',null,'mm-folder-connector'),toggle=el('button',privateOnly?'＋ Add a private folder from this PC':'＋ Add folder from this PC','primary mm-wide');toggle.type='button';toggle.setAttribute('aria-expanded','false');
 const form=el('form',null,'mm-form');form.hidden=true;
 const hint=el('p',privateOnly?'Choose a separate private folder on the server PC. Videos stay out of the shared Tape Library.':'Choose a folder on the server PC. Videos stay where they are and new files join this channel automatically.','hint');
 const input=el('input');input.required=true;input.placeholder='e.g. F:\\Videos\\Holidays';input.setAttribute('aria-label','New folder path on server PC');
 const browse=el('button','Browse folders','mm-wide');browse.type='button';
 const kind=el('select');kind.setAttribute('aria-label','New folder videos type');for(const [value,label]of [['program','Shows & movies'],['commercial','Commercials'],['bumper','Bumpers']])kind.add(new Option(label,value));
 const browser=el('div',null,'mm-folder-browser');browser.hidden=true;
 const heading=el('p',null,'hint'),navigation=el('div',null,'mm-folder-browser-nav'),list=el('div',null,'mm-folder-browser-list');browser.append(heading,navigation,list);
 const error=el('p',null,'mm-folder-status');error.setAttribute('role','status');error.setAttribute('aria-live','polite');
 const submit=el('button','Connect & link folder','primary mm-wide');submit.type='submit';form.append(hint,input,browse,browser,kind,error,submit);root.append(toggle,form);
 toggle.onclick=()=>{form.hidden=!form.hidden;toggle.setAttribute('aria-expanded',String(!form.hidden));if(!form.hidden)input.focus();};
 let generation=0;
 async function open(folder=''){
  const request=++generation;browser.hidden=false;heading.textContent='Loading folders…';list.replaceChildren();navigation.replaceChildren();error.textContent='';
  try{
   const data=await api(`/api/folders/browse?channelId=${encodeURIComponent(channelId)}&path=${encodeURIComponent(folder)}`);if(request!==generation)return;
   heading.textContent=data.path||'Choose a drive on your server PC';
   const up=el('button',data.path?'↑ Up one folder':'Drives');up.type='button';up.disabled=data.parent===null;up.onclick=()=>open(data.parent);navigation.append(up);
   if(data.path){const choose=el('button','Use this folder','primary');choose.type='button';choose.onclick=()=>{input.value=data.path;input.oninput?.();browser.hidden=true;input.focus();};navigation.append(choose);}
   for(const folder of data.folders){const button=el('button','▰ '+folder.name);button.type='button';button.onclick=()=>open(folder.path);list.append(button);}
   if(!data.folders.length)list.append(el('p','No subfolders. Choose “Use this folder” to select it.','hint'));
  }catch(e){if(request===generation){heading.textContent='Could not open this folder';error.textContent=e.message;}}
 }
 browse.onclick=()=>open(input.value.trim().replace(/^"|"$/g,''));
 let linked=null,timer;
 async function progress(){
  if(!linked||!root.isConnected||!root.closest('dialog')?.open)return;
  try{
   const [folders,state]=await Promise.all([api('/api/channel-folders'),api('/api/import')]);
   const count=folders.find(f=>f.sourceId===linked.link.sourceId&&f.folder===linked.link.folder)?.count||0;
   error.textContent=state.status==='running'?`✓ ${linked.name} is linked. Scanning connected folders… ${count} video${count===1?'': 's'} found here so far. You can close this window; importing continues.`:state.status==='error'?`✓ Folder linked, but importing stopped: ${state.error}. Retry the scan in Tape Library → Folder settings.`:count?`✓ ${linked.name} is linked · ${count} video${count===1?'': 's'} found. The channel updates automatically as new videos are added.`:`✓ ${linked.name} is linked, but no playable videos were found. Check that the folder contains videos, or check import notes in Tape Library → Folder settings.`;
   if(state.status==='running')timer=setTimeout(progress,1500);
  }catch(e){error.textContent=`✓ Folder linked. Could not check import progress: ${e.message}`;timer=setTimeout(progress,3000);}
 }
 input.oninput=()=>{linked=null;clearTimeout(timer);submit.disabled=false;submit.textContent='Connect & link folder';error.textContent='';};
 form.onsubmit=async event=>{
  event.preventDefault();if(linked)return;clearTimeout(timer);error.textContent='Connecting folder and linking it to this channel…';submit.disabled=true;submit.textContent='Connecting…';browse.disabled=true;input.readOnly=true;kind.disabled=true;form.setAttribute('aria-busy','true');
  try{linked=await connect(input.value.trim().replace(/^"|"$/g,''),kind.value);submit.textContent='✓ Folder linked';error.textContent=`✓ ${linked.name} is linked. Checking for videos…`;void progress();}
  catch(e){error.textContent=e.message;submit.disabled=false;submit.textContent='Try connecting again';error.scrollIntoView({block:'nearest'});}
  finally{browse.disabled=false;input.readOnly=false;kind.disabled=false;form.setAttribute('aria-busy','false');}
 };
 return root;
}
