import {setupCensorEditor} from './censor-editor.js';
import { setupBrowserGuide } from './browser-guide.js';
import { setupMobileManager } from './mobile-manager.js';
import { setupMovieUI } from './movie-ui.js';
import { newId } from './ids.js';
import { setupTVGestures } from './tv-gestures.js';
import { setupFloatingPlayer } from './floating-player.js';
import { setupPictureInPicture } from './picture-in-picture.js';
import {setupOnAirGraphics} from './on-air-graphics.js';
import {createLoadingEffect} from './loading-effect.js';
import {sharedMedia} from './content-visibility.js';
import {setupRemoteSession} from './remote-session.js';
import {setupOnDemand} from './on-demand.js';
void setupRemoteSession();
const $ = id => document.getElementById(id);
const loadingEffect=createLoadingEffect($('slate'));
let library, guide, tuned = null, activeSlot = null, tuning = false;
let tvOn = true, currentSlot = null, tuneSequence = 0, hideControlsTimer, nextSlotTimer, numberTimer, numberEntry = '', selectedSection = 'guide';
let channelFolderOptions = [];
let movieUI, guideUI, manager;
let controlsHiddenByTouch=false;
let landscapeLocked=false,fullscreenGeneration=0,fullscreenBusy=false;
const mobileFullscreen=()=>matchMedia('(max-width:700px), (pointer:coarse), (max-width:1000px) and (max-height:540px)').matches;
function releaseLandscape(){
  ++fullscreenGeneration;
  $('screen').classList.remove('mobile-fullscreen');
  if(landscapeLocked){try{window.screen.orientation?.unlock();}catch{}landscapeLocked=false;}
}
async function requestLandscape(){
  if(!mobileFullscreen()||selectedSection!=='guide'||(!document.fullscreenElement&&!document.body.classList.contains('theater')))return;
  const generation=++fullscreenGeneration;
  $('screen').classList.add('mobile-fullscreen');
  try{
    await window.screen.orientation?.lock?.('landscape');
    if(generation===fullscreenGeneration)landscapeLocked=typeof window.screen.orientation?.lock==='function';
    else if(!document.fullscreenElement&&!document.body.classList.contains('theater'))window.screen.orientation?.unlock();
  }catch{ /* Unsupported phones follow their natural orientation. */ }
}
const playbackClientId = newId();
let hlsPlayer = null, playbackBase = 0, playbackPlan = null, forceCompatibility = false;
const node = (tag, text, className) => { const e = document.createElement(tag); if (text != null) e.textContent = text; if (className) e.className = className; return e; };
const button = (text, action) => { const b = node('button', text); b.type = 'button'; b.onclick = action; return b; };
const report = e => { const message = e.message || e; $('notice').textContent = message; manager?.notify(message); };
async function api(url, options) { if(url==='/api/library'){if(options?.method==='PUT')options={...options,headers:{...options.headers,'X-Home-Cable-Catalog':'management'}};else url='/api/channel-catalog';}const res = await fetch(url, options); const data = await res.json(); if(res.status===401&&url.startsWith('/api/censor/'))throw Error('Use Parent sign-in to unlock Censor Mode settings.'); if(res.status===401){location.assign('/remote/login');throw Error('Please sign in again.');} if (!res.ok) throw Error(data.error); return data; }
async function save(next) {
  try { library = await api('/api/library', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(next) }); report('Saved. Your broadcast lineup is up to date.'); renderLibrary(); renderChannels(); await refreshGuide(); return true; }
  catch(e) { report(e); library = await api('/api/library'); renderLibrary(); renderChannels(); return false; }
}
let editQueue = Promise.resolve();
const change = action => { const operation = editQueue.then(() => { const next = structuredClone(library); action(next); return save(next); }); editQueue = operation.catch(() => {}); return operation; };
const time = seconds => new Date(seconds * 1000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const length = seconds => `${Math.floor(seconds / 60)}m ${Math.round(seconds % 60)}s`;
function setSection(section) {
  selectedSection = section;
  manager?.setSection(section);
  if (section === 'guide') $('notice').textContent = '';
  document.querySelectorAll('.tab').forEach(e => e.hidden = e.id !== section);
  document.querySelectorAll('[data-tab]').forEach(e => { e.classList.toggle('active', e.dataset.tab === section); e.setAttribute('aria-current', e.dataset.tab === section ? 'page' : 'false'); });
  document.body.classList.toggle('managing', section !== 'guide'); $('backToTV').hidden = section === 'guide';
  document.body.classList.toggle('mini-tv-open',tvOn);
  if (section !== 'guide') { closeGuide(false); document.body.classList.remove('theater'); releaseLandscape(); }
  showControls();
  if(section!=='guide')void pollImport();
}
document.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => setSection(b.dataset.tab));
const demandStyle=document.createElement('link');demandStyle.rel='stylesheet';demandStyle.href='/on-demand.css';document.head.append(demandStyle);
setupCensorEditor({api,navigate:setSection});
setupOnDemand({api,navigate:setSection,beforePlay:stop,returnLive:()=>{setSection('guide');playLive();},report});
function renderGuide() {
  const focusChannel = document.activeElement?.dataset.channel;
  const railScroll = $('channelRail').scrollTop;
  const railFocused = document.activeElement?.parentElement?.id === 'channelRail';
  $('channelRail').replaceChildren();
  $('channelCount').textContent = `${guide.channels.length} CHANNEL${guide.channels.length === 1 ? '' : 'S'}`;
  for (const c of guide.channels) {
    const rail = button('', () => tune(c.id)); rail.className = 'rail-channel'; rail.dataset.channel = c.id; rail.setAttribute('aria-current', c.id === tuned ? 'true' : 'false');
    rail.setAttribute('aria-label', `Watch channel ${c.number} ${c.name}`);
    const badge = node('span', String(c.number).padStart(2,'0'), 'channel-badge'), info = node('div', null, 'rail-info');
    info.append(node('strong', c.name), node('span', c.slots[0]?.title || 'Off air'), node('small', c.slots[1] ? `Next · ${c.slots[1].title}` : 'Standing by'));
    rail.append(badge, info); $('channelRail').append(rail);
  }
  if (!guide.channels.length) $('channelRail').append(node('p', 'Create your first channel in Channel Control.', 'hint'));
  $('channelRail').scrollTop = railScroll;
  if (focusChannel && railFocused) [...$('channelRail').children].find(e => e.dataset.channel === focusChannel)?.focus({ preventScroll: true });
}
async function refreshGuide() { guide = await api('/api/guide');guide.channels=guide.channels.filter(c=>c.adult!==true); renderGuide(); updateNowInfo(); await guideUI?.refresh(); }
async function scan() {
  const selected = $('file').value;
  $('refreshFiles').disabled = true;
  $('folderStatus').textContent = 'Scanning video folders…';
  try {
    const { files, warnings } = await api('/api/files');
    $('file').replaceChildren(new Option(files.length ? 'Choose a local tape…' : 'No videos found — connect a folder above', ''));
    const groups = new Map();
    for (const f of files) {
      if (!groups.has(f.sourceId)) { const group = node('optgroup'); group.label = f.source; groups.set(f.sourceId, group); $('file').append(group); }
      const option = new Option(f.name, f.url); option.dataset.title = f.name.split('/').pop(); option.dataset.format = f.format || 'mp4'; groups.get(f.sourceId).append(option);
    }
    $('file').value = files.some(f => f.url === selected) ? selected : '';
    $('folderStatus').textContent = `${files.length} video${files.length === 1 ? '' : 's'} found. ${warnings.join(' ')}`;
  } catch (e) { $('folderStatus').textContent = `Scan failed: ${e.message}`; throw e; }
  finally { $('refreshFiles').disabled = false; }
}
function renderSources(sources) {
  $('sourceList').replaceChildren();
  for (const source of sources) {
    if(source.private===true)continue;
    const row = node('div', null, 'source-row'), info = node('div');
    info.append(node('strong', source.name), node('p', source.path, 'source-path'), node('p', `New videos import as ${source.kind || 'program'}s`, 'hint'));
    row.append(info);
    if (source.id === 'default') row.append(node('span', 'DEFAULT', 'tag'));
    else row.append(button('Disconnect', async () => {
      if (!confirm(`Disconnect “${source.name}”? Your videos will stay where they are.`)) return;
      try { renderSources(await api(`/api/sources/${source.id}`, { method: 'DELETE' })); await scan(); report('Folder disconnected.'); } catch(e) { report(e); }
    }));
    $('sourceList').append(row);
  }
}
$('sourceForm').onsubmit = async e => {
  e.preventDefault(); $('connectFolder').disabled = true;
  try {
    let folder = $('folderPath').value.trim();
    if (folder.startsWith('"') && folder.endsWith('"')) folder = folder.slice(1, -1);
    renderSources(await api('/api/sources', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path: folder, kind: $('sourceKind').value }) }));
    $('folderPath').value = ''; report('Folder connected. Its videos are being added automatically.'); await scan(); await pollImport();
  } catch(e) { report(e); } finally { $('connectFolder').disabled = false; }
};
$('refreshFiles').onclick = async () => { try { await api('/api/import', { method: 'POST' }); await scan(); await pollImport(); } catch(e) { report(e); } };
$('file').onchange = () => { if (!$('file').value) return; $('url').value = $('file').value; $('title').value = $('file').selectedOptions[0].dataset.title.replace(/\.[^.]+$/, '').replaceAll('_',' '); $('duration').value = ''; $('format').value = $('file').selectedOptions[0].dataset.format; probe(); };
function probe() { if ($('format').value !== 'mp4') return; const v = document.createElement('video'); v.preload = 'metadata'; v.src = $('url').value; v.onloadedmetadata = () => { if (Number.isFinite(v.duration)) $('duration').value = v.duration.toFixed(2); v.removeAttribute('src'); v.load(); }; }
$('url').onchange = probe;
$('mediaForm').onsubmit = async e => { e.preventDefault(); if (library.media.some(m => m.url === $('url').value.trim())) { report('This video is already in your tape library.'); return; } await change(next => next.media.push({ id: newId(), title: $('title').value.trim(), url: $('url').value.trim(), kind: $('kind').value, duration: Number($('duration').value), format: $('format').value })); };
let pollingImport = false;
async function pollImport() {
  if (pollingImport||document.hidden||(selectedSection==='guide'&&!$('managerDialog').open)) return;
  pollingImport = true;
  try {
    const [state, folders] = await Promise.all([api('/api/import'), api('/api/channel-folders')]);
    const running = state.status === 'running';
    $('importStatus').textContent = running
      ? `Importing ${state.processed} / ${state.total} videos · ${state.added} added. ${state.current || 'Scanning folders…'}`
      : state.status === 'error' ? `Import failed: ${state.error}`
      : state.status === 'idle' ? 'Connect a folder or rescan to import videos automatically.'
      : `Import complete · ${state.added} added · ${state.channelAdded || 0} added to linked channel lineups · ${state.existing} already in library · ${state.ignored} previously removed · ${state.failed.length} need attention. Folders are checked automatically every minute.`;
    $('importProgress').hidden = !running;
    $('importProgress').max = Math.max(1, state.total); $('importProgress').value = state.processed;
    const issues = [...(state.warnings || []), ...state.failed.map(f => `${f.name}: ${f.error}`)];
    $('importIssues').hidden = !issues.length;
    $('importIssuesSummary').textContent = `Import notes (${issues.length})`;
    $('importIssueList').replaceChildren(...issues.slice(0, 50).map(message => node('li', message)));
    if (issues.length > 50) $('importIssueList').append(node('li', `Showing the first 50 of ${issues.length} notes.`));
    const version = await api('/api/catalog-revision');
    const latest = version.revision===library.revision?library:await api('/api/library');
    const folderOptionsChanged = JSON.stringify(folders) !== JSON.stringify(channelFolderOptions);
    if (!document.activeElement?.matches('#channelList input')) {
      const libraryChanged = latest.revision !== library.revision;
      channelFolderOptions = folders;
      if (libraryChanged) { library = latest; renderLibrary(); }
      if (libraryChanged || folderOptionsChanged) renderChannels();
    }
  } catch(e) { $('importStatus').textContent = `Could not check import: ${e.message}`; }
  finally { pollingImport = false; }
}
function renderLibrary() { manager?.renderLibrary(); }
function renderChannels() { manager?.renderChannels(); }
function remember(key, value) { try { localStorage.setItem(`homeCable.${key}`, value); } catch { /* Playback also works without browser storage. */ } }
function recalled(key) { try { return localStorage.getItem(`homeCable.${key}`); } catch { return null; } }
function slate(title, message, playable = false) {
  loadingEffect(!playable&&/connecting|tuning|preparing|buffering|next on/i.test(title));
  if(playable)controlsHiddenByTouch=false;
  $('slate').hidden = false; $('slateTitle').textContent = title; $('playbackStatus').textContent = message; $('playLive').hidden = !playable;
  showControls();
}
function showControls() {
  if(controlsHiddenByTouch&&fullscreenGesturesEnabled())return;
  clearTimeout(hideControlsTimer); $('screen').classList.remove('controls-hidden');
  hideControlsTimer = setTimeout(() => {
    if (!$('video').paused && $('guidePanel').hidden && $('slate').hidden && !$('movieEditor').open) $('screen').classList.add('controls-hidden');
  }, 4500);
}
function updateNowInfo() {
  const c = guide?.channels.find(c => c.id === tuned), s = c?.slots[0];
  if (!c) return;
  $('tuned').textContent = `${String(c.number).padStart(2,'0')} / ${c.name}`;
  $('nowTitle').textContent = s?.title || 'Off air'; $('nowTiming').textContent = s ? `${time(s.start)} — ${time(s.end)}${s.year ? ' · ' + s.year : ''}${s.contentRating ? ' · ' + s.contentRating : ''}` : 'THIS CHANNEL IS STANDING BY';
  $('nextTitle').textContent = c.slots[1] ? `Up next · ${c.slots[1].title}` : 'Add a lineup in Channel Control.';
  $('liveProgress').max = s?.duration || 1; $('liveProgress').value = s?.offset || 0;
  $('movieInfo').disabled = !s;
  if (s && currentSlot?.id === s.id) { currentSlot = { ...currentSlot, ...s, subtitleTracks:streamSubtitles(s.subtitleTracks || []) }; movieUI?.applySubtitles(currentSlot); }
}
function streamSubtitles(tracks) { return playbackBase ? tracks.map(t=>({...t,webUrl:t.webUrl+`?offset=${playbackBase}`,rokuUrl:t.rokuUrl+`?offset=${playbackBase}`})) : tracks; }
function clearHls() { if(hlsPlayer){hlsPlayer.destroy();hlsPlayer=null;} }
function releasePlayback() { return api('/api/playback/release',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({clientId:playbackClientId})}).catch(()=>{}); }
function loadPlayback(plan) {
  const v=$('video');clearHls();
  if(plan.format==='hls'&&!v.canPlayType('application/vnd.apple.mpegurl')) {
    if(!window.Hls?.isSupported())throw Error('This browser cannot play compatibility streams. Try a current Chrome, Edge, Safari, or Firefox.');
    hlsPlayer=new window.Hls({startPosition:plan.position,maxBufferLength:12,backBufferLength:8,manifestLoadingTimeOut:30000,fragLoadingTimeOut:45000,enableWorker:true});
    hlsPlayer.on(window.Hls.Events.ERROR,(_event,data)=>{if(data.fatal)slate('Playback interrupted',data.type==='networkError'?'The local video stream stopped responding. Press Watch live to reconnect.':'This video could not be decoded. Try reconnecting to the channel.',true);});
    hlsPlayer.attachMedia(v);hlsPlayer.loadSource(plan.url);
  } else { v.src=plan.url;v.load(); }
}
async function tune(id, quiet = false, force = false) {
  if (quiet && (tuning || !tvOn)) return;
  if(!quiet&&(id!==tuned||!tvOn))onAirGraphics.tuned();
  const sequence = ++tuneSequence;
  tuning = true;
  if (!quiet) { if(id!==tuned)forceCompatibility=false;tvOn = true; tuned = id; setSection('guide'); closeGuide(false); showControls(); renderGuide(); }
  try {
    const data = await api(`/api/tune?channel=${encodeURIComponent(id)}`);
    if (sequence !== tuneSequence || !tvOn) return;
    const receivedAt = performance.now(), s = data.current, v = $('video');
    onAirGraphics.update(data.channel.graphics,data.now);
    tuned = id; remember('channel', id);
    $('tuned').textContent = `${String(data.channel.number).padStart(2,'0')} / ${data.channel.name}`;
    if (!s) {
      clearTimeout(nextSlotTimer); activeSlot = null; currentSlot = null; v.pause(); clearHls();await releasePlayback();v.removeAttribute('src');v.load();
      $('nowTitle').textContent = 'Off air'; $('nextTitle').textContent = 'Choose another channel, or build a lineup in Channel Control.';
      slate('This channel is off air', 'Use CH + / − or open the guide to find something to watch.'); return;
    }
    const key = `${id}:${s.id}:${s.start}:${s.url}`;
    if (quiet && key === activeSlot && !force) return;
    if (!force && key === activeSlot && !v.paused) { $('slate').hidden = true; return; }
    clearTimeout(nextSlotTimer); activeSlot = key; currentSlot = s;
    slate('Tuning in…', s.title);
    loadingEffect(false);loadingEffect(true);
    v.pause();
    const plan=await api('/api/playback',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({itemId:s.id,offset:s.offset,clientId:playbackClientId,force:forceCompatibility,quality:recalled('streamingQuality')||undefined})});
    if(sequence!==tuneSequence||!tvOn){if(!tvOn)await releasePlayback();return;}
    playbackPlan=plan;playbackBase=plan.timestampBase || 0;currentSlot={...s,subtitleTracks:plan.subtitleTracks};
    if(plan.mode==='compatibility')slate('Preparing compatible playback…','This video is being converted locally. Your original file stays unchanged.');
    $('nowTitle').textContent = s.title; updateNowInfo();
    v.onloadedmetadata = () => {
      if (activeSlot !== key || !tvOn) return;
      const offset = plan.position + (performance.now() - receivedAt) / 1000;
      v.currentTime = Math.min(offset, Number.isFinite(v.duration) ? Math.max(0, v.duration - 0.1) : offset);
      v.play().catch(error => {
        if (activeSlot !== key) return;
        if (error.name === 'NotAllowedError') slate('Your channel is ready', 'Press Watch live to turn on the sound and join the broadcast.', true);
        else if (error.name !== 'AbortError') slate('This tape could not play', 'This browser may not support its video format. Try another channel or play it on Roku.', true);
      });
    };
    loadPlayback(plan);movieUI.applySubtitles(currentSlot);
    nextSlotTimer = setTimeout(() => { if (tvOn && tuned === id) tune(id, true, true); }, Math.max(500, (s.end - data.now) * 1000));
  } catch(e) {
    if (sequence === tuneSequence) slate('No signal', `${e.message}. Check that the Windows server is running.`, true);
  } finally { if (sequence === tuneSequence) tuning = false; }
}
function stop() {
  onAirGraphics.clear();
  if(pictureInPicture.active())void pictureInPicture.exit().catch(()=>{});
  document.body.classList.remove('mini-tv-open');
  tvOn = false; ++tuneSequence; tuning = false; clearTimeout(nextSlotTimer); activeSlot = null; currentSlot = null;
  const v = $('video'); v.pause();clearHls();void releasePlayback();v.removeAttribute('src');v.load();closeGuide(false);$('captionOverlay').hidden=true;
  slate('See you on the other side', 'Your channels keep running while the television is off.', true);
}
function surf(delta) {
  if (!guide?.channels.length) return;
  const index = guide.channels.findIndex(c => c.id === tuned);
  const next = guide.channels[(Math.max(0, index) + delta + guide.channels.length) % guide.channels.length];
  tune(next.id);
}
function openGuide() {
  controlsHiddenByTouch=false;
  setSection('guide'); $('guidePanel').hidden = false; $('screen').classList.add('guide-open'); $('toggleGuide').setAttribute('aria-expanded', 'true'); showControls();
  void guideUI?.open();
}
function closeGuide(focus = true) {
  const wasOpen = !$('guidePanel').hidden; $('guidePanel').hidden = true; $('screen').classList.remove('guide-open'); $('toggleGuide').setAttribute('aria-expanded', 'false');
  guideUI?.close();
  if (wasOpen && focus) $('toggleGuide').focus({ preventScroll: true }); showControls();
}
function toggleGuide() { if ($('guidePanel').hidden) openGuide(); else closeGuide(); }
function toggleTheater() {
  setSection('guide'); document.body.classList.toggle('theater'); $('theater').textContent = document.body.classList.contains('theater') ? 'Windowed ↙' : 'Expand ↗'; showControls();
  if(!document.body.classList.contains('theater'))releaseLandscape();
}
async function toggleFullscreen() {
  if(fullscreenBusy)return;
  fullscreenBusy=true;
  setSection('guide'); showControls();
  try {
    if (document.fullscreenElement) {await document.exitFullscreen();releaseLandscape();}
    else if(document.body.classList.contains('theater')&&$('screen').classList.contains('mobile-fullscreen')){toggleTheater();$('fullscreen').textContent='Fullscreen ⛶';}
    else if ($('screen').requestFullscreen) {
      document.body.classList.remove('theater'); $('theater').textContent = 'Expand ↗';
      await $('screen').requestFullscreen();
      void requestLandscape();
    }
    else if (mobileFullscreen()) {toggleTheater();void requestLandscape();$('fullscreen').textContent='Windowed ↙';}
    else if ($('video').webkitEnterFullscreen) $('video').webkitEnterFullscreen();
    else toggleTheater();
  } catch {
    if(mobileFullscreen()){if(!document.body.classList.contains('theater'))toggleTheater();void requestLandscape();$('fullscreen').textContent='Windowed ↙';return;}
    if ($('video').webkitEnterFullscreen) {
      try { $('video').webkitEnterFullscreen(); return; } catch { /* Fall back to the expanded player. */ }
    }
    toggleTheater(); report('Fullscreen is unavailable here; the player has been expanded within this window.');
  }finally{fullscreenBusy=false;}
}
function playLive() {
  const id = tuned || guide?.channels.find(c => c.slots.length)?.id;
  if (!id) { setSection('channels'); report('Add a lineup to a channel, then return to Watch TV.'); return; }
  if ($('video').src && tvOn) $('video').play().catch(() => {});
  tune(id, false, true);
}
function pauseLive() {
  if ($('video').paused || !tvOn) playLive();
  else { $('video').pause(); slate('Broadcast paused', 'Press Watch live to rejoin the channel at the current time.', true); }
}
function audioUI() {
  const v = $('video'), muted = v.muted || v.volume === 0;
  $('mute').textContent = muted ? 'Sound off' : 'Sound on'; $('mute').setAttribute('aria-label', muted ? 'Unmute audio' : 'Mute audio'); $('volume').value = v.volume;
  remember('volume', String(v.volume)); remember('muted', String(v.muted));
}
$('playLive').onclick = playLive; $('stop').onclick = stop; $('previousChannel').onclick = () => surf(-1); $('nextChannel').onclick = () => surf(1);
$('toggleGuide').onclick = toggleGuide; $('closeGuide').onclick = () => closeGuide(); $('goLive').onclick = playLive; $('pauseLive').onclick = pauseLive;
$('theater').onclick = toggleTheater; $('fullscreen').onclick = toggleFullscreen; $('backToTV').onclick = () => setSection('guide');
$('miniTVReturn').onclick=()=>setSection('guide');
$('miniTVClose').onclick=stop;
$('mute').onclick = () => { $('video').muted = !$('video').muted; audioUI(); };
$('volume').oninput = () => { $('video').volume = Number($('volume').value); $('video').muted = false; audioUI(); };
const fullscreenGesturesEnabled=()=>!$('screen').classList.contains('guide-open')&&selectedSection==='guide'&&(document.fullscreenElement===$('screen')||document.body.classList.contains('theater'));
$('screen').onpointermove = event=>{if(event.pointerType==='mouse'){controlsHiddenByTouch=false;showControls();}};
$('screen').onpointerdown = event=>{if(!fullscreenGesturesEnabled()||event.target.closest('button,input,select,label,a,dialog')){controlsHiddenByTouch=false;showControls();}};
$('screen').onfocusin = ()=>{controlsHiddenByTouch=false;showControls();};
setupTVGestures({surface:$('screen'),stage:$('tvStage'),enabled:fullscreenGesturesEnabled,changeChannel:delta=>{
  if($('screen').classList.contains('controls-hidden'))controlsHiddenByTouch=true;
  surf(delta);
},toggleControls:()=>{
  if(!$('slate').hidden)return;
  if($('screen').classList.contains('controls-hidden')){controlsHiddenByTouch=false;showControls();}
  else{controlsHiddenByTouch=true;clearTimeout(hideControlsTimer);$('screen').classList.add('controls-hidden');}
}});
document.addEventListener('fullscreenchange', () => { controlsHiddenByTouch=false;if(!document.fullscreenElement)releaseLandscape();$('fullscreen').textContent = document.fullscreenElement ? 'Windowed ↙' : 'Fullscreen ⛶'; showControls(); });
const video = $('video');
const onAirGraphics=setupOnAirGraphics({video,stage:$('tvStage')});
let pageDeparted=false;
function cleanupDepartedPlayer(){clearHls();navigator.sendBeacon('/api/playback/release',new Blob([JSON.stringify({clientId:playbackClientId})],{type:'application/json'}));}
const pictureInPicture=setupPictureInPicture({video,buttons:[$('pictureInPicture'),$('miniTVPiP')],report,onAutoFailure:()=>{if(pageDeparted)cleanupDepartedPlayer();},onEnter:()=>{
  document.body.classList.remove('theater');releaseLandscape();
}});
setupFloatingPlayer({player:$('screen'),handle:$('miniTVReturn'),isFloating:()=>tvOn&&selectedSection!=='guide'&&matchMedia('(max-width:850px)').matches&&!pictureInPicture.active()});
video.onplaying = () => { loadingEffect(false); $('slate').hidden = true; $('pauseLive').textContent = 'Pause'; $('pauseLive').setAttribute('aria-label', 'Pause live television'); showControls(); };
video.onpause = () => { $('pauseLive').textContent = 'Play live'; $('pauseLive').setAttribute('aria-label', 'Play live television'); showControls(); };
video.onwaiting = () => { if (tvOn && currentSlot) slate('Buffering…', 'Waiting for the local signal. Your channel will resume shortly.'); };
video.onended = () => { if (tvOn && tuned) { slate('Next on your channel…', 'Waiting for the next scheduled tape.'); tune(tuned, true); } };
video.onerror = () => {
  if(tuning||hlsPlayer||!tvOn)return;
  if(playbackPlan?.mode==='direct'&&currentSlot?.url.startsWith('/media/')&&!forceCompatibility){forceCompatibility=true;void tune(tuned,false,true);return;}
  slate('This tape could not play','Check that FFmpeg and the video folder are available, then retry the channel.',true);
};
video.onvolumechange = audioUI;
function enterChannel() {
  clearTimeout(numberTimer); const number = Number(numberEntry), channel = guide?.channels.find(c => c.number === number);
  numberEntry = ''; $('channelEntry').hidden = true;
  if (channel) tune(channel.id); else { showControls(); report(`Channel ${number} is not in your lineup.`); }
}
document.addEventListener('keydown', event => {
  if (document.querySelector('dialog[open]') || selectedSection !== 'guide' || event.target.closest('input,select,textarea,[contenteditable="true"]') || event.altKey || event.ctrlKey || event.metaKey) return;
  showControls();
  const key = event.key.toLowerCase();
  if (!(key === 'enter' && numberEntry) && !$('guidePanel').hidden && guideUI?.key(event)) return;
  if (/^[0-9]$/.test(key)) { event.preventDefault(); clearTimeout(numberTimer); numberEntry = (numberEntry + key).slice(-3); $('channelEntry').textContent = `CH ${numberEntry}`; $('channelEntry').hidden = false; numberTimer = setTimeout(enterChannel, 1100); return; }
  if (key === 'enter' && numberEntry) { event.preventDefault(); enterChannel(); return; }
  if (key === 'escape') { event.preventDefault(); numberEntry = ''; clearTimeout(numberTimer); $('channelEntry').hidden = true; if (!$('guidePanel').hidden) closeGuide(); else if (document.body.classList.contains('theater')) toggleTheater(); return; }
  if (key === 'g') { event.preventDefault(); toggleGuide(); }
  else if (key === 'f') { event.preventDefault(); toggleFullscreen(); }
  else if (key === 't') { event.preventDefault(); toggleTheater(); }
  else if (key === 'm') { event.preventDefault(); $('mute').click(); }
  else if (key === ' ' && event.target.tagName !== 'BUTTON') { event.preventDefault(); pauseLive(); }
  else if (['arrowup','arrowdown','pageup','pagedown'].includes(key)) {
    event.preventDefault(); const delta = ['arrowup','pageup'].includes(key) ? -1 : 1;
    surf(-delta);
  }
});
setInterval(() => { $('clock').textContent = new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); }, 1000);
let lastGuideRefresh=0;
setInterval(() => { if(document.hidden)return;const now=Date.now();if(now-lastGuideRefresh>($('screen').classList.contains('guide-open')?6000:30000)){lastGuideRefresh=now;refreshGuide().catch(report);} if (tvOn && tuned) tune(tuned, true); }, 3000);
movieUI = setupMovieUI({ api, getLibrary: () => library?{...library,media:sharedMedia(library.media)}:library, getCurrentSlot: () => currentSlot, report, renderLibrary, acceptLibrary: async next => { library = next; renderLibrary(); renderChannels(); await refreshGuide(); } });
window.addEventListener('pagehide',()=>{pageDeparted=true;void pictureInPicture.autoEnter();if(pictureInPicture.active()||pictureInPicture.pending())return;cleanupDepartedPlayer();});
window.addEventListener('pageshow',()=>pageDeparted=false);
manager = setupMobileManager({ getLibrary: () => library, getFolders: () => channelFolderOptions, change, api, report, acceptSources: renderSources, acceptLibrary: async next => { library = next; renderLibrary(); renderChannels(); await refreshGuide(); }, watch: id => { setSection('guide'); tune(id); }, editMovie: id => movieUI.open(id), navigate: setSection });
guideUI = setupBrowserGuide({ api, getTuned: () => tuned, watch: id => tune(id), expand: toggleTheater, report });
try {
  library = await api('/api/library'); renderLibrary(); renderChannels();
  await refreshGuide();
  const volume = Number(recalled('volume')); video.volume = recalled('volume') === null ? 1 : Math.max(0, Math.min(1, Number.isFinite(volume) ? volume : 1)); video.muted = recalled('muted') === 'true'; audioUI();
  const last = recalled('channel'), initial = guide.channels.find(c => c.id === last && c.slots.length) || guide.channels.find(c => c.slots.length);
  if (initial) await tune(initial.id);
  else slate('Your television is standing by', 'Connect a video folder and build a channel lineup to start broadcasting.', true);
  await Promise.all([api('/api/sources').then(renderSources), movieUI.load()]); await pollImport(); setInterval(pollImport, 5000); setInterval(() => {if(!document.hidden&&(selectedSection==='library'||$('movieEditor').open))movieUI.poll().catch(report);}, 10000);
} catch(e) { report(e); slate('No signal', 'Start the Home Cable server on your Windows PC, then reload this page.', true); }

if (library) openGuide();
window.addEventListener('home-cable-quality-change',()=>{forceCompatibility=false;if(tvOn&&tuned)void tune(tuned,false,true);});
$('librarySettings').addEventListener('toggle',()=>{if($('librarySettings').open)void scan().catch(report);});
