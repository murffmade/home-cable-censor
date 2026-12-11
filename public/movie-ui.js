import {episodeInfo} from './tv-series.js';
const node = (tag, text, className) => { const e = document.createElement(tag); if (text !== undefined) e.textContent = text; if (className) e.className = className; return e; };
const languageTags = { eng:'en', spa:'es', fre:'fr', fra:'fr', ger:'de', deu:'de', ita:'it', jpn:'ja', por:'pt', chi:'zh', zho:'zh', kor:'ko', rus:'ru', ara:'ar', dut:'nl', nld:'nl', und:'und' };
export function setupMovieUI({ api, getLibrary, acceptLibrary, getCurrentSlot, report, renderLibrary }) {
  const $ = id => document.getElementById(id), editor = $('movieEditor');
  let editingId = null, initial = {}, subtitleSignature = '', settings = { online: false }, captionStatusTimer;
  const fields = { title:'editTitle', year:'editYear', description:'editDescription', genres:'editGenres', directors:'editDirectors', cast:'editCast', contentRating:'editRating', posterUrl:'editPoster' };
  const list = text => text.split(',').map(v => v.trim()).filter(Boolean);
  function inputs() {
    return { title:$('editTitle').value.trim(), year:$('editYear').value ? Number($('editYear').value) : null, description:$('editDescription').value.trim(), genres:list($('editGenres').value), directors:list($('editDirectors').value), cast:list($('editCast').value), contentRating:$('editRating').value.trim(), posterUrl:$('editPoster').value.trim() };
  }
  const changes = () => Object.fromEntries(Object.entries(inputs()).filter(([field, value]) => JSON.stringify(value) !== JSON.stringify(initial[field])));
  function renderSubtitleList(item) {
    $('editorSubtitleList').replaceChildren();
    for (const track of item.subtitleTracks || []) $('editorSubtitleList').append(node('p', track.label, 'hint'));
    if (!item.subtitleTracks?.length) $('editorSubtitleList').append(node('p', 'No text subtitle tracks found yet.', 'hint'));
    const bitmap = item.embeddedSubtitles?.filter(t => !t.supported) || [];
    if (bitmap.length) $('editorSubtitleList').append(node('p', `${bitmap.length} image-based subtitle track(s) found. These require video transcoding; upload an SRT/VTT text subtitle to use it here.`, 'hint'));
  }
  function fill(item) {
    editingId = item.id; $('editorTitle').textContent = item.title;
    for (const [field, id] of Object.entries(fields)) $(id).value = Array.isArray(item[field]) ? item[field].join(', ') : item[field] ?? '';
    const episode=episodeInfo(item);
    initial = inputs(); $('matchQuery').value = episode?.name||item.title; $('matchResults').replaceChildren();
    $('searchMatches').textContent=episode?'Search TV series':'Search movies';
    editor.querySelector('.match-details summary').textContent=episode?'Find or correct the TV series match':'Find or correct the movie match';
    $('editorPoster').hidden = !item.posterUrl; $('editorPoster').removeAttribute('src');
    if (item.posterUrl) $('editorPoster').src = item.posterUrl;
    $('editorPoster').onerror = () => { $('editorPoster').hidden = true; };
    const t = item.technical;
    $('editorTechnical').textContent = t ? `${t.width || '?'} × ${t.height || '?'} · ${(t.videoCodec || 'video').toUpperCase()}${t.audio?.length ? ' · ' + t.audio.map(a => `${(a.codec || '').toUpperCase()} ${a.channels || '?'}ch`).join(' / ') : ''}` : 'Technical details will appear after the metadata scan.';
    $('editorSource').textContent = item.originalFilename || decodeURIComponent(item.url.split('/').pop() || '');
    $('editorCredit').hidden = !item.metadataUrl;
    if (item.metadataUrl) { $('editorCredit').href = item.metadataUrl; $('editorCredit').textContent = item.metadataSource?.startsWith('cinemeta') ? 'Cinemeta / IMDb metadata ↗' : 'Metadata source ↗'; }
    renderSubtitleList(item);
  }
  function open(id) {
    const item = getLibrary()?.media.find(m => m.id === id); if (!item) return;
    $('editorNotice').textContent = ''; fill(item); if (!editor.open) editor.showModal();
  }
  $('closeEditor').onclick = () => editor.close();
  $('editMovieForm').onsubmit = async event => {
    event.preventDefault(); const patch = changes(); if (!Object.keys(patch).length) { $('editorNotice').textContent = 'No changes to save.'; return; }
    $('saveMovieDetails').disabled = true;
    try { const result = await api(`/api/media/${encodeURIComponent(editingId)}`, { method:'PATCH', headers:{'Content-Type':'application/json'}, body:JSON.stringify(patch) }); await acceptLibrary(result.library); fill(result.item); $('editorNotice').textContent = 'Saved. This name and these details are used throughout your channels and guide.'; }
    catch(error) { $('editorNotice').textContent = error.message; }
    finally { $('saveMovieDetails').disabled = false; }
  };
  $('searchMatches').onclick = async () => {
    $('searchMatches').disabled = true; $('matchResults').replaceChildren(node('p', 'Searching titles…', 'hint'));
    try {
      const matches = await api(`/api/media/${encodeURIComponent(editingId)}/matches?query=${encodeURIComponent($('matchQuery').value)}&year=${encodeURIComponent($('editYear').value)}`);
      $('matchResults').replaceChildren();
      if (!matches.length) $('matchResults').append(node('p', 'No matching titles found. Try a shorter name, or edit the details manually.', 'hint'));
      for (const match of matches) {
        const row = node('div', undefined, 'movie-match'), info = node('div'); info.append(node('strong', `${match.title}${match.year ? ` (${match.year})` : ''}`), node('p', match.description || 'Select this title to fetch its description, poster, cast, and genres.', 'hint'));
        const use = node('button', 'Use this match'); use.type = 'button'; use.onclick = async () => {
          use.disabled = true; const draft = changes();
          try { const result = await api(`/api/media/${encodeURIComponent(editingId)}/match`, { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({providerId:match.providerId}) }); await acceptLibrary(result.library); fill(result.item); for (const [field, value] of Object.entries(draft)) $(fields[field]).value = Array.isArray(value) ? value.join(', ') : value ?? ''; $('editorNotice').textContent = 'Matched. Saved manual overrides were kept.'; }
          catch(error) { $('editorNotice').textContent = error.message; use.disabled = false; }
        };
        row.append(info, use); $('matchResults').append(row);
      }
    } catch(error) { $('matchResults').replaceChildren(node('p', error.message, 'hint')); }
    finally { $('searchMatches').disabled = !settings.online; }
  };
  $('matchQuery').onkeydown = event => { if (event.key === 'Enter') { event.preventDefault(); if (!$('searchMatches').disabled) $('searchMatches').click(); } };
  $('subtitleUpload').onchange = async () => {
    const files = [...$('subtitleUpload').files]; $('subtitleUpload').disabled = true;
    try {
      for (const file of files) {
        if (file.size > 2 * 1024 * 1024) throw Error(`${file.name} is larger than 2 MB.`);
        const result = await api(`/api/media/${encodeURIComponent(editingId)}/subtitles`, { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({name:file.name, language:$('subtitleUploadLanguage').value, text:await file.text()}) });
        await acceptLibrary(result.library); renderSubtitleList(result.item);
      }
      $('editorNotice').textContent = `${files.length} subtitle file(s) added. Select them with CC while watching.`;
    } catch(error) { $('editorNotice').textContent = error.message; }
    finally { $('subtitleUpload').disabled = false; $('subtitleUpload').value = ''; }
  };
  $('onlineMetadata').onchange = async () => {
    $('onlineMetadata').disabled = true;
    try { settings = await api('/api/metadata/settings', {method:'PUT', headers:{'Content-Type':'application/json'}, body:JSON.stringify({online:$('onlineMetadata').checked})}); report(settings.online ? 'Automatic Cinemeta movie and TV lookup enabled. Titles and years will be used to find metadata.' : 'Online metadata lookup is off. Local metadata, names, and subtitles still work.'); }
    catch(error) { $('onlineMetadata').checked = settings.online; report(error); }
    finally { $('onlineMetadata').disabled = false; $('searchMatches').disabled = !settings.online; }
  };
  $('refreshMetadata').onclick = async () => { try { await api('/api/metadata', {method:'POST'}); await poll(); } catch(error) { report(error); } };
  $('refreshSeriesMetadata').onclick=async()=>{try{await api('/api/metadata/series',{method:'POST'});await poll();}catch(error){report(error);}};
  $('librarySearch').oninput = renderLibrary;
  $('movieFilter').onchange = renderLibrary;
  async function poll() {
    const state = await api('/api/metadata');
    $('refreshMetadata').disabled = state.status === 'running';
    $('refreshSeriesMetadata').disabled=state.status==='running';
    const media = getLibrary()?.media || [], episodes=media.filter(m=>episodeInfo(m)), movies=media.filter(m=>m.kind==='program'&&!episodeInfo(m));
    const matched=movies.filter(m=>m.metadataStatus==='matched').length, matchedEpisodes=episodes.filter(m=>m.metadataStatus==='matched').length, unmatched=movies.filter(m=>m.metadataStatus!=='matched').length, unmatchedEpisodes=episodes.filter(m=>m.metadataStatus!=='matched').length;
    $('metadataStatus').textContent = state.status === 'running' ? `Reading details ${state.processed} / ${state.total} · ${state.current || 'Preparing…'}` : state.status === 'error' ? state.error : state.status === 'idle' ? 'Local details load automatically when videos are imported.' : `${media.length} videos · ${matched} movies matched · ${matchedEpisodes} TV episodes matched${settings.online && unmatched ? ` · ${unmatched} need a movie match` : ''}${settings.online&&unmatchedEpisodes?` · ${unmatchedEpisodes} TV episodes need review`:''}${state.notes.length ? ` · ${state.notes.length} notes: ${state.notes.slice(0, 2).join(' ')}` : ''}${settings.online ? '' : ' · Online lookup is off.'}`;
  }
  function subtitlePreference(item) {
    try { return localStorage.getItem(`homeCable.subtitle.${item.id}`) || localStorage.getItem('homeCable.subtitleLanguage') || 'off'; } catch { return 'off'; }
  }
  function captionStatus(message) {
    clearTimeout(captionStatusTimer); $('captionStatus').textContent = message; $('captionStatus').hidden = false;
    captionStatusTimer = setTimeout(() => { $('captionStatus').hidden = true; }, 4500);
  }
  function renderCaptions() {
    const selected = $('subtitleSelect').value;
    const element = [...$('video').querySelectorAll('track')].find(t => t.dataset.id === selected);
    const cues = element?.track.activeCues;
    const text = cues ? [...cues].map(cue => cue.getCueAsHTML().textContent).join('\n') : '';
    $('captionText').textContent = text; $('captionOverlay').hidden = !text;
  }
  function applySubtitles(item) {
    const video = $('video'), tracks = item.subtitleTracks || [], signature = `${item.id}:${JSON.stringify(tracks)}`;
    if (signature === subtitleSignature) return;
    subtitleSignature = signature;
    $('captionOverlay').hidden = true; $('captionText').textContent = '';
    video.querySelectorAll('track').forEach(t => t.remove());
    $('subtitleSelect').replaceChildren(new Option(tracks.length ? 'Off' : 'No subtitles', 'off'));
    $('subtitleSelect').disabled = !tracks.length;
    const preference = subtitlePreference(item), selected = tracks.find(t => t.id === preference) || tracks.find(t => t.language === preference);
    for (const track of tracks) {
      const element = document.createElement('track'); element.kind = 'subtitles'; element.label = track.label; element.srclang = languageTags[track.language] || track.language || 'und'; element.src = track.webUrl; element.dataset.id = track.id;
      video.append(element); element.track.mode = selected?.id === track.id ? 'hidden' : 'disabled';
      element.track.addEventListener('cuechange', renderCaptions);
      element.onload = () => { if ($('subtitleSelect').value === track.id) { captionStatus(element.track.cues?.length ? 'Subtitles on' : 'No subtitle cues were found in this track.'); renderCaptions(); } };
      element.onerror = () => { captionStatus('Subtitles could not load. Try a different track.'); report('This subtitle track could not load. Check the subtitle file, or choose a different track.'); };
      $('subtitleSelect').add(new Option(track.label, track.id));
    }
    $('subtitleSelect').value = selected?.id || 'off';
    if (selected) captionStatus('Loading subtitles…');
  }
  $('subtitleSelect').onchange = () => {
    const item = getCurrentSlot(); if (!item) return;
    const selected = $('subtitleSelect').value;
    $('video').querySelectorAll('track').forEach(t => { t.track.mode = t.dataset.id === selected ? 'hidden' : 'disabled'; });
    const track = item.subtitleTracks?.find(t => t.id === selected);
    const element = [...$('video').querySelectorAll('track')].find(t => t.dataset.id === selected);
    captionStatus(!track ? 'Subtitles off' : element?.readyState === 2 ? 'Subtitles on' : 'Loading subtitles…'); renderCaptions();
    try { localStorage.setItem(`homeCable.subtitle.${item.id}`, selected); localStorage.setItem('homeCable.subtitleLanguage', track?.language || 'off'); } catch { /* Optional browser preference. */ }
  };
  $('movieInfo').onclick = () => open(getCurrentSlot()?.id);
  return { open, applySubtitles, poll, async load() { settings = await api('/api/metadata/settings'); $('onlineMetadata').checked = settings.online; $('searchMatches').disabled = !settings.online; await poll(); } };
}
