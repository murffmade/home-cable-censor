import {newId} from './ids.js';
import { compileBroadcast } from './broadcast.js';
import { setupBreakControls } from './channel-breaks.js';
const el = (tag, text, cls) => { const e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e; };
const btn = (text, action, cls) => { const b = el('button', text, cls); b.type = 'button'; b.onclick = action; return b; };
const duration = seconds => seconds < 60 ? `${Math.round(seconds)}s` : seconds < 3600 ? `${Math.floor(seconds / 60)}m` : `${Math.floor(seconds / 3600)}h ${Math.floor(seconds % 3600 / 60)}m`;
const key = f => JSON.stringify({ sourceId: f.sourceId, folder: f.folder });
const matches = (text, query) => text.toLowerCase().includes(query.toLowerCase().trim());

export function setupChannelUI({ getLibrary, getFolders, change, api, report, acceptLibrary, acceptSources, watch }) {
  const root = document.getElementById('channelList');
  let active, mode = 'folders', query = '', kind = 'all', onlyNew = true, busy = false, undo;
  const selected = new Set(), selectedFolders = new Set(), lineupSelection = new Set();
  const channel = () => getLibrary().channels.find(c => c.id === active);
  async function run(action) {
    if (busy) return;
    busy = true; root.setAttribute('aria-busy', 'true');
    root.querySelectorAll('button,input,select').forEach(b => b.disabled = true);
    try { await action(); } catch (e) { report(e); }
    finally { busy = false; root.removeAttribute('aria-busy'); render(); }
  }
  async function editPlaylist(next) {
    const c = channel(), before = [...c.playlist], id = c.id;
    await change(n => {
      const target = n.channels.find(x => x.id === id);
      if (before.length && next.length > before.length && before.every((value, i) => next[i] === value)) {
        const durations = new Map(n.media.map(m => [m.id, m.duration]));
        const cycle = before.reduce((sum, value) => sum + durations.get(value), 0);
        target.epoch = Math.max(0, target.epoch + Math.floor((Date.now() / 1000 - target.epoch) / cycle) * cycle);
      }
      target.playlist = next;
    });
    if (JSON.stringify(getLibrary().channels.find(x => x.id === id)?.playlist) === JSON.stringify(next)) {
      undo = { id, playlist: before, after: [...next] }; lineupSelection.clear(); return true;
    }
  }
  const renderBreaks = setupBreakControls({
    refresh: render,
    savePromos:async(id,value)=>{await run(()=>change(n=>n.channels.find(c=>c.id===id).autoPromos=value));return JSON.stringify(getLibrary().channels.find(c=>c.id===id)?.autoPromos)===JSON.stringify(value);},
    loadPromoStatus:id=>api(`/api/channels/${encodeURIComponent(id)}/promos`),
    saveSettings: async (id, value) => {
      await run(async () => { await change(n => n.channels.find(c => c.id === id).autoBreaks = value); });
      return JSON.stringify(getLibrary().channels.find(c => c.id === id)?.autoBreaks) === JSON.stringify(value);
    },
    connectFolder: (value, kind) => run(async () => {
      const path = value.trim().replace(/^"|"$/g, '');
      if (!path) throw Error('Enter a folder path for your break clips.');
      const sources = await api('/api/sources', {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({path,kind})});
      acceptSources?.(sources); report('Break folder connected. Clips are importing automatically. Rotations using All clips will pick them up.');
    })
  });
  function choose(id) { active = id; selected.clear(); selectedFolders.clear(); lineupSelection.clear(); query = ''; render(); }
  function input(placeholder, value, action) {
    const e = el('input'); e.placeholder = placeholder; e.setAttribute('aria-label', placeholder); e.value = value;
    e.oninput = () => action(e.value); return e;
  }
  function checkbox(label, checked, action) {
    const l = el('label', null, 'cc-check'), c = el('input'); c.type = 'checkbox'; c.checked = checked; c.onchange = () => action(c.checked); l.append(c, el('span', label)); return l;
  }
  function render() {
    if (!getLibrary()) return;
    const lib = getLibrary(), media = new Map(lib.media.map(m => [m.id, m]));
    if (!channel()) { active = lib.channels[0]?.id; selected.clear(); selectedFolders.clear(); lineupSelection.clear(); }
    root.replaceChildren(); root.className = 'channel-workspace';
    const rail = el('aside', null, 'cc-rail'); rail.append(el('h3', 'Your channels'));
    for (const c of [...lib.channels].sort((a,b) => a.number-b.number)) {
      const b = btn('', () => choose(c.id), 'cc-station'); b.setAttribute('aria-pressed', c.id === active);
      b.append(el('strong', String(c.number).padStart(2,'0')), el('span', c.name), el('small', `${c.playlist.length} videos`)); rail.append(b);
    }
    root.append(rail);
    const c = channel(); if (!c) { root.append(el('div', 'Create a channel to start building your broadcast.', 'empty')); return; }
    const main = el('div', null, 'cc-main'), header = el('div', null, 'cc-header');
    const number = input('Channel number', c.number, () => {}); number.type = 'number'; number.min = 1; number.max = 999;
    number.onchange = () => run(() => change(n => n.channels.find(x=>x.id===c.id).number = Number(number.value)));
    const name = input('Channel name', c.name, () => {}); name.maxLength = 80;
    name.onchange = () => run(() => change(n => n.channels.find(x=>x.id===c.id).name = name.value.trim()));
    header.append(number, name, btn('Watch channel ↗', () => watch(c.id))); main.append(header);
    const broadcast = compileBroadcast(c, lib.media);
    main.append(el('p', `${c.playlist.length} lineup videos · ${duration(broadcast.cycle)} rotation · Changes save automatically`, 'hint'), renderBreaks(c, lib.media));
    const split = el('div', null, 'cc-split'), browser = el('section', null, 'cc-browser');
    const tabs = el('div', null, 'cc-tabs');
    for (const [value,label] of [['folders','Folders'],['videos','Videos']]) { const b = btn(label, () => { mode=value; query=''; render(); }); b.setAttribute('aria-pressed',mode===value); tabs.append(b); }
    browser.append(el('h3', '1. Choose content'), tabs);
    const search = input(mode==='folders'?'Search folders…':'Search titles, genres, filenames…', query, value => { query=value; drawResults(); }); search.type = 'search'; browser.append(search);
    const filters = el('div', null, 'cc-filters');
    if (mode === 'videos') {
      const select = el('select'); select.setAttribute('aria-label','Content type');
      for (const [v,t] of [['all','All types'],['program','Programs'],['commercial','Commercials'],['bumper','Bumpers']]) select.add(new Option(t,v));
      select.value=kind; select.onchange=()=>{kind=select.value;drawResults();};
      filters.append(select, checkbox('Hide videos already in channel',onlyNew,v=>{onlyNew=v;drawResults();}));
    } else browser.append(el('p','Link a folder once. Its videos and new arrivals join this channel automatically, including subfolders.','hint'));
    browser.append(filters);
    const selectionBar = el('div', null, 'cc-selection'), results = el('div', null, 'cc-results');
    browser.append(selectionBar, results);
    function drawResults(rebuild = true) {
      selectionBar.replaceChildren(); if (rebuild) results.replaceChildren();
      const linked = new Set((c.folderLinks || []).map(key)), inChannel = new Set(c.playlist);
      const all = mode === 'folders' ? getFolders().filter(f=>matches(f.name,query)) : lib.media.filter(m => (kind==='all'||m.kind===kind) && (!onlyNew||!inChannel.has(m.id)) && matches([m.title,m.year,m.originalFilename,...(m.genres||[])].join(' '),query));
      const choice = mode==='folders'?selectedFolders:selected;
      const selectable = all.filter(x=>mode!=='folders'||!linked.has(key(x)));
      const identifiers = selectable.map(x=>mode==='folders'?key(x):x.id);
      selectionBar.append(el('small',`${all.length} results · ${choice.size} selected`),btn('Select results',()=>{identifiers.forEach(id=>choice.add(id));drawResults();}),btn('Clear',()=>{choice.clear();drawResults();}));
      if (rebuild && !all.length) results.append(el('p',mode==='folders'?'No folders found. Connect a folder below.':'No matching videos. Try another filter or connect a folder.','empty'));
      for (const item of rebuild ? all : []) {
        const isFolder=mode==='folders', id=isFolder?key(item):item.id, row=el('label',null,'cc-content-row');
        const check=el('input');check.type='checkbox';check.checked=choice.has(id);check.disabled=isFolder&&linked.has(id);check.setAttribute('aria-label',`Select ${isFolder?item.name:item.title}`);
        check.onchange=()=>{check.checked?choice.add(id):choice.delete(id);drawResults(false);};row.append(check);
        const info=el('span',null,'cc-content-info');info.append(el('strong',isFolder?item.name:item.title),el('small',isFolder?`${item.count} videos · ${linked.has(id)?'Auto-sync on':item.path}`:`${item.kind} · ${duration(item.duration)}${item.year?' · '+item.year:''}${inChannel.has(id)?' · Already in channel':''}`));row.append(info);results.append(row);
      }
      const add=btn(mode==='folders'?`Link ${choice.size || ''} selected folder${choice.size===1?'':'s'}`:`Add ${choice.size || ''} selected video${choice.size===1?'':'s'}`,()=>run(async()=>{
        if (mode==='folders') {
          let count=0;
          for (const id of [...choice]) {
            const result=await api(`/api/channels/${encodeURIComponent(c.id)}/folder`,{method:'POST',headers:{'Content-Type':'application/json'},body:id});
            await acceptLibrary(result.library); count+=result.added; choice.delete(id);
          }
          report(`Folders linked. ${count} videos added; new arrivals will join automatically.`);
        } else {
          const ids=lib.media.filter(m=>choice.has(m.id)).map(m=>m.id);
          if (await editPlaylist([...c.playlist,...ids])) choice.clear();
        }
      }),'primary cc-add');add.disabled=!choice.size||busy;selectionBar.append(add);
    }
    drawResults();
    const connect=el('details',null,'cc-connect');connect.append(el('summary','+ Connect another video folder'));
    const path=input('Folder path on this PC','',()=>{}), type=el('select'); type.setAttribute('aria-label','Import folder videos as');
    for(const v of ['program','commercial','bumper'])type.add(new Option(`Import as ${v}s`,v));
    connect.append(path,type,btn('Connect and link folder',()=>run(async()=>{
      const value=path.value.trim().replace(/^"|"$/g,'');if(!value)throw Error('Enter a folder path first.');
      const sources = await api('/api/sources',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({path:value,kind:type.value})});
      acceptSources?.(sources);
      const source = sources.at(-1);
      const result = await api(`/api/channels/${encodeURIComponent(c.id)}/folder`, {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({sourceId:source.id,folder:''})});
      await acceptLibrary(result.library);
      report('Folder connected and linked. Its videos will join this channel automatically as they import.'); connect.open=false;
    })));browser.append(connect);
    const lineup=el('section',null,'cc-lineup');lineup.append(el('h3','2. Your broadcast order'),el('p','Drag to reorder, or use the arrows. The lineup repeats continuously.','hint'));
    const tools=el('div',null,'cc-lineup-tools');
    const remove=btn('Remove selected',()=>run(()=>editPlaylist(c.playlist.filter((_,i)=>!lineupSelection.has(i)))));remove.disabled=!lineupSelection.size;
    const undoButton=btn('Undo last lineup edit',()=>run(async()=>{
      if(!undo||undo.id!==c.id)return;
      if(JSON.stringify(c.playlist)!==JSON.stringify(undo.after))throw Error('The lineup has changed since this edit. Undo is no longer available.');
      const previous=undo.playlist;undo=null;await editPlaylist(previous);undo=null;
    }));undoButton.disabled=!undo||undo.id!==c.id||JSON.stringify(c.playlist)!==JSON.stringify(undo.after);
    tools.append(remove,btn('Shuffle',()=>run(async()=>{const next=[...c.playlist];for(let i=next.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[next[i],next[j]]=[next[j],next[i]];}await editPlaylist(next);})),undoButton);lineup.append(tools);
    const list=el('ol',null,'cc-order');let dragging;
    const automaticByIndex = new Map();
    for(const entry of broadcast.template)if(!entry.item){if(!automaticByIndex.has(entry.afterIndex))automaticByIndex.set(entry.afterIndex,[]);automaticByIndex.get(entry.afterIndex).push(entry);}
    c.playlist.forEach((id,i)=>{
      const m=media.get(id);if(!m)return;
      const row=el('li');row.draggable=true;
      row.ondragstart=e=>{if(busy){e.preventDefault();return;}dragging=i;e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain',String(i));row.classList.add('dragging');};
      row.ondragend=()=>{dragging=undefined;row.classList.remove('dragging');};row.ondragover=e=>{if(dragging!==undefined)e.preventDefault();};
      row.ondrop=e=>{e.preventDefault();if(dragging===undefined||dragging===i)return;const next=[...c.playlist];const [moved]=next.splice(dragging,1);next.splice(i,0,moved);run(()=>editPlaylist(next));};
      const check=el('input');check.type='checkbox';check.checked=lineupSelection.has(i);check.setAttribute('aria-label',`Select lineup item ${i+1}: ${m.title}`);check.onchange=()=>{check.checked?lineupSelection.add(i):lineupSelection.delete(i);remove.disabled=!lineupSelection.size;};
      const info=el('div');info.append(el('strong',m.title),el('small',`${m.kind} · ${duration(m.duration)}`));row.append(check,el('span',String(i+1).padStart(2,'0'),'cc-position'),info);
      const move=delta=>run(()=>{const next=[...c.playlist];[next[i],next[i+delta]]=[next[i+delta],next[i]];return editPlaylist(next);});
      const up=btn('↑',()=>move(-1)),down=btn('↓',()=>move(1));up.disabled=i===0;down.disabled=i===c.playlist.length-1;up.setAttribute('aria-label',`Move ${m.title} up`);down.setAttribute('aria-label',`Move ${m.title} down`);
      const del=btn('×',()=>run(()=>editPlaylist(c.playlist.filter((_,index)=>index!==i))));del.setAttribute('aria-label',`Remove ${m.title} from channel`);row.append(up,down,del);list.append(row);
      const auto = automaticByIndex.get(i) || [];
      if(auto.length){const marker=el('li',`AUTO BREAK · ${auto.filter(e=>e.pool==='commercial').length} commercials · ${auto.filter(e=>e.pool==='bumper').length} bumpers`,'cc-auto-gap');list.append(marker);}
    });
    if(!c.playlist.length)list.append(el('li','This channel is off air. Choose content on the left to start broadcasting.','empty'));
    lineup.append(list);
    const links=el('div',null,'cc-links');links.append(el('h4','Automatic folder sync'));
    if(!c.folderLinks?.length)links.append(el('p','No linked folders yet. Link folders to grow this channel automatically.','hint'));
    for(const link of c.folderLinks||[]){const folder=getFolders().find(f=>key(f)===key(link)),row=el('div');row.append(el('span',folder?.name||link.folder||'Connected folder'),btn('Stop sync',()=>run(async()=>{
      const result=await api(`/api/channels/${encodeURIComponent(c.id)}/folder`,{method:'DELETE',headers:{'Content-Type':'application/json'},body:JSON.stringify(link)});await acceptLibrary(result.library);report('Folder sync stopped. Existing videos remain in the lineup.');
    })));links.append(row);}lineup.append(links);
    split.append(browser,lineup);main.append(split,btn('Delete channel',()=>{if(confirm(`Delete ${c.name}? Videos stay in your library.`))run(()=>change(n=>n.channels=n.channels.filter(x=>x.id!==c.id)));},'cc-delete'));root.append(main);
    if(busy)root.querySelectorAll('button,input,select').forEach(b=>b.disabled=true);
  }
  document.getElementById('addChannel').onclick=()=>run(async()=>{
    const id=newId();await change(n=>{let number=2;while(n.channels.some(c=>c.number===number))number++;n.channels.push({id,number,name:'NEW CHANNEL',epoch:Math.floor(Date.now()/1000),playlist:[]});});choose(id);
  });
  return { render };
}
