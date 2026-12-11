import path from 'node:path';
import { readFile, writeFile, rename } from 'node:fs/promises';
import { localMediaPath, localDetails, filenameDetails, safeUrl } from './media-details.js';
import {episodeInfo} from '../public/tv-series.js';
import {seriesQuery,episodePatch} from './tv-metadata.js';

export const providerUrl = 'https://v3-cinemeta.strem.io';
const fields = ['title', 'year', 'description', 'posterUrl', 'genres', 'directors', 'cast', 'contentRating', 'imdbRating'];
const normalize = value => String(value || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]/g, '');
export function chooseMatch(matches, title, year) {
  const exact = matches.filter(m => normalize(m.title) === normalize(title) && (!year || m.year === Number(year)));
  return exact.length === 1 ? exact[0] : null;
}
function movie(meta) {
  return { providerId: meta.id || meta.imdb_id, title: meta.name, year: Number(String(meta.releaseInfo || meta.year || meta.released || '').slice(0, 4)) || undefined, description: meta.description || '', posterUrl: safeUrl(meta.poster) ? meta.poster : '', genres: Array.isArray(meta.genres) ? meta.genres : [], directors: Array.isArray(meta.director) ? meta.director : meta.director ? [meta.director] : [], cast: Array.isArray(meta.cast) ? meta.cast.slice(0, 20) : [], contentRating: meta.certification || '', imdbRating: String(meta.imdbRating || ''), metadataUrl: /^tt\d+$/.test(meta.id || meta.imdb_id || '') ? `https://www.imdb.com/title/${meta.id || meta.imdb_id}/` : providerUrl, metadataSource: 'cinemeta' };
}
export function mergeMetadata(current, patch) {
  const locked = new Set(current.lockedFields || []), next = { ...current };
  for (const [field, value] of Object.entries(patch)) {
    if (locked.has(field) || value === undefined) continue;
    if (field === 'title' && current.titleSource === 'manual') continue;
    if (field === 'titleSource' && (locked.has('title') || current.titleSource === 'manual')) continue;
    next[field] = value;
  }
  if (patch.subtitleTracks) next.subtitleTracks = [...patch.subtitleTracks, ...(current.subtitleTracks || []).filter(t => t.kind === 'upload')];
  return next;
}

export async function createMetadataService({ dataDir, getSources, getLibrary, updateLibrary, fetcher = fetch, inspect = localDetails }) {
  const settingsFile = path.join(dataDir, 'metadata-settings.json'), cacheFile = path.join(dataDir, 'metadata-cache.json');
  let settings = { online: false }, cache = {};
  try { settings = { online: JSON.parse(await readFile(settingsFile, 'utf8')).online === true }; } catch(error) { if (error.code !== 'ENOENT') throw error; }
  try { cache = JSON.parse(await readFile(cacheFile, 'utf8')); } catch(error) { if (error.code !== 'ENOENT') throw error; }
  if (process.env.METADATA_ONLINE === '0') settings.online = false;
  let cacheWrites = Promise.resolve();
  async function request(resource, fresh = false) {
    if (!settings.online) { const error = Error('Online lookup is off. Enable Cinemeta lookup in Tape Library to search movie and series titles and years.'); error.status = 409; throw error; }
    if (!fresh && cache[resource] && Date.now() - cache[resource].at < 7 * 86400000) return cache[resource].data;
    const response = await fetcher(providerUrl + resource, { signal: AbortSignal.timeout(10000), headers: { Accept: 'application/json' } });
    if (!response.ok) throw Error(`Metadata lookup is unavailable (${response.status}). Local names and subtitles still work.`);
    const data = await response.json();
    cache[resource] = { at: Date.now(), data };
    cacheWrites = cacheWrites.catch(() => {}).then(async () => {
      await writeFile(cacheFile + '.tmp', JSON.stringify(cache)); await rename(cacheFile + '.tmp', cacheFile);
    });
    await cacheWrites;
    return data;
  }
  async function search(title, year, fresh = false) {
    const query = String(title || '').trim().slice(0, 180);
    if (!query) throw Error('Enter a movie title.');
    const data = await request(`/catalog/movie/top/search=${encodeURIComponent(query)}.json`, fresh);
    return (data.metas || []).filter(m => /^tt\d+$/.test(m.id || '') && m.name).map(movie).sort((a, b) => Number(b.year === Number(year)) - Number(a.year === Number(year))).slice(0, 20);
  }
  async function details(id) {
    if (!/^tt\d{5,12}$/.test(id)) throw Error('Choose a movie from the search results.');
    const data = await request(`/meta/movie/${id}.json`);
    if (!data.meta?.name) throw Error('No metadata was returned for this movie.');
    return movie(data.meta);
  }
  async function searchSeries(title,year,fresh=false){
    const query=String(title||'').trim().slice(0,180);if(!query)throw Error('Enter a series name.');
    const data=await request(`/catalog/series/top/search=${encodeURIComponent(query)}.json`,fresh);
    return (data.metas||[]).filter(m=>/^tt\d+$/.test(m.id||'')&&m.name).map(movie).sort((a,b)=>Number(b.year===Number(year))-Number(a.year===Number(year))).slice(0,20);
  }
  async function seriesDetails(id,fresh=false){
    if(!/^tt\d{5,12}$/.test(id))throw Error('Choose a series from the search results.');
    const data=await request(`/meta/series/${id}.json`,fresh);if(!data.meta?.name)throw Error('No series metadata was returned.');return data.meta;
  }
  let pending = false, forcePending = false, allPending = false, pendingIds = new Set();
  let state = { status: 'idle', total: 0, processed: 0, matched: 0, current: '', notes: [] };
  async function run() {
    try {
      while (pending) {
        pending = false; const force = forcePending; forcePending = false;
        const snapshot = getLibrary().media.filter(m => m.private!==true&&(allPending || pendingIds.has(m.id)));
        const seriesLookups=new Map();
        allPending = false; pendingIds = new Set();
        state.total += snapshot.length;
        for (const item of snapshot) {
          state.current = item.title;
          try {
            const sources = getSources(), file = await localMediaPath(item.url, sources);
            let patch = {};
            if (file) {
              patch = await inspect(item, file, sources);
              if (!item.titleSource && item.title !== path.basename(file, path.extname(file)).replaceAll('_', ' ') && item.title !== filenameDetails(file).title) {
                patch = { ...patch, title: item.title, titleSource: 'manual', lockedFields: [...new Set([...(item.lockedFields || []), 'title'])] };
              }
              if (['cinemeta','cinemeta-series'].includes(item.metadataSource) && patch.titleSource !== 'nfo') {
                for (const field of [...fields, 'titleSource']) if (item[field] !== undefined) delete patch[field];
              }
            }
            const candidate = mergeMetadata(item, patch);
            const info=episodeInfo(candidate);
            const due = !item.onlineCheckedAt || Date.now() - item.onlineCheckedAt > (item.metadataStatus === 'matched' ? 30 : 1) * 86400000;
            if(settings.online&&info&&(force||due||!item.seriesMetadataVersion)){
              try{
                if(!seriesLookups.has(info.key))seriesLookups.set(info.key,(async()=>{const known=candidate.seriesProviderId||getLibrary().media.find(m=>m.seriesKey===info.key&&m.seriesProviderId)?.seriesProviderId;if(known)return seriesDetails(known,force);const query=seriesQuery(info.name,candidate),matches=await searchSeries(query.title,query.year,force),match=chooseMatch(matches,query.title,query.year);return match?seriesDetails(match.providerId,force):null;})());
                const meta=await seriesLookups.get(info.key);
                if(meta){const tv=episodePatch(meta,candidate);patch={...patch,...tv};if(tv.metadataStatus==='matched')state.matched++;else state.notes.push(`${item.title}: no matching season/episode was returned.`);}
                else{patch.metadataStatus='needs-match';patch.onlineCheckedAt=Date.now();patch.seriesMetadataVersion=1;const note=`${info.name}: choose the correct series match.`;if(!state.notes.includes(note))state.notes.push(note);}
              }catch(error){state.notes.push(`${item.title}: ${error.message}`);patch.onlineCheckedAt=Date.now();patch.metadataStatus='lookup-error';patch.seriesMetadataVersion=1;}
            }else if (settings.online && item.kind === 'program' && !info && (force || due)) {
              try {
                const matches = await search(candidate.title, candidate.year, force);
                const match = chooseMatch(matches, candidate.title, candidate.year);
                if (match) { patch = { ...patch, ...await details(match.providerId), titleSource: 'cinemeta', metadataStatus: 'matched', onlineCheckedAt: Date.now() }; state.matched++; }
                else { patch.metadataStatus = 'needs-match'; patch.onlineCheckedAt = Date.now(); }
              } catch(error) { state.notes.push(`${item.title}: ${error.message}`); patch.onlineCheckedAt = Date.now(); patch.metadataStatus = 'lookup-error'; }
            } else if (!item.metadataStatus) patch.metadataStatus = settings.online ? 'local' : 'offline';
            patch.metadataVersion = 1;
            await updateLibrary(current => {
              const latest = current.media.find(m => m.id === item.id);
              if (!latest) return null;
              if ((latest.metadataEditVersion || 0) !== (item.metadataEditVersion || 0)) return null;
              const next = mergeMetadata(latest, patch);
              if (JSON.stringify(next) === JSON.stringify(latest)) return null;
              return { ...current, media: current.media.map(m => m.id === item.id ? next : m) };
            });
          } catch(error) { state.notes.push(`${item.title}: ${error.message}`); }
          finally { state.processed++; }
        }
      }
      state.status = 'complete';
    } catch(error) { state.status = 'error'; state.error = error.message; }
    finally { state.current = ''; }
  }
  return {
    getSettings: () => ({ ...settings, provider: 'Cinemeta', providerUrl }), getState: () => state, search, details,searchSeries,seriesDetails,episodePatch,
    startSeries(){return this.start({force:true,mediaIds:getLibrary().media.filter(m=>episodeInfo(m)).map(m=>m.id)});},
    async saveSettings(input) {
      if (typeof input?.online !== 'boolean') throw Error('Choose whether to enable online metadata lookup.');
      const next = { online: input.online };
      await writeFile(settingsFile + '.tmp', JSON.stringify(next)); await rename(settingsFile + '.tmp', settingsFile); settings = next;
      return this.getSettings();
    },
    start({ force = false, mediaId = null,mediaIds=null } = {}) {
      pending = true; forcePending ||= force;
      if (mediaId) pendingIds.add(mediaId);else if(mediaIds)for(const id of mediaIds)pendingIds.add(id); else allPending = true;
      if (state.status !== 'running') { state = { status: 'running', total: 0, processed: 0, matched: 0, current: '', notes: [] }; void run(); }
      return state;
    }
  };
}
