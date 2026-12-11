import path from 'node:path';
import {episodeInfo} from '../public/tv-series.js';

const order = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
const inside = relative => relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative);
export const validFolder = folder => typeof folder === 'string' && !folder.includes('\\') && !folder.includes('\0') && !path.isAbsolute(folder) && (!folder || folder.split('/').every(part => part && part !== '.' && part !== '..'));
const sameLink = (a, b) => a.sourceId === b.sourceId && a.folder === b.folder;

function folderEntries(media, sources, source, folder) {
  return inSource(localMedia(media, sources), source)
    .filter(entry => !folder || entry.relative.startsWith(folder + '/'))
    .sort((a, b) => order.compare(a.relative, b.relative) || a.item.id.localeCompare(b.item.id));
}

// Keep the current broadcast in the same place when extending a repeating lineup.
function extendChannel(channel, ids, media, now) {
  const durations = new Map(media.map(item => [item.id, item.duration]));
  const cycle = channel.playlist.reduce((sum, id) => sum + durations.get(id), 0);
  const epoch = cycle ? channel.epoch + Math.floor((now - channel.epoch) / cycle) * cycle : now;
  return { ...channel, epoch: Math.max(0, epoch), playlist: [...channel.playlist, ...ids] };
}

function localMedia(media, sources) {
  return media.flatMap(item => {
    const match = /^\/media\/@sources\/([a-f0-9-]{36})\/(.+)$/.exec(item.url);
    const source = sources.find(s => s.id === (match ? match[1] : 'default'));
    if (!source || (!match && !item.url.startsWith('/media/'))) return [];
    try {
      const target = path.resolve(source.path, decodeURIComponent(match ? match[2] : item.url.slice('/media/'.length)));
      if (!inside(path.relative(source.path, target))) return [];
      return [{ item, target }];
    } catch { return []; }
  });
}

function inSource(local, source) {
  return local.flatMap(entry => {
    const relative = path.relative(source.path, entry.target);
    return inside(relative) && relative ? [{ ...entry, relative: relative.split(path.sep).join('/') }] : [];
  });
}

export function channelFolders(sources, media) {
  const local = localMedia(media, sources), folders = [];
  for (const source of sources) {
    const entries = inSource(local, source), counts = new Map([['', entries.length]]);
    for (const entry of entries) {
      const parts = entry.relative.split('/'); parts.pop();
      while (parts.length) { const folder = parts.join('/'); counts.set(folder, (counts.get(folder) || 0) + 1); parts.pop(); }
    }
      for (const [folder, count] of [...counts].sort((a, b) => order.compare(a[0], b[0]))) folders.push({ sourceId: source.id, folder, name: folder ? `${source.name} / ${folder}` : source.name, path: path.join(source.path, folder), count,...(source.private===true?{private:true}:{}) });
  }
  return folders;
}

export function appendFolder(library, channelId, sources, input, {allowEmpty=false}={}) {
  const source = sources.find(s => s.id === input?.sourceId);
  if (!source) throw Error('This video folder is not connected.');
  const folder = input.folder ?? '';
  if (!validFolder(folder)) throw Error('Choose a folder from the list.');
  const channel = library.channels.find(c => c.id === channelId);
  if (!channel) { const error = Error('Unknown channel.'); error.status = 404; throw error; }
  if(source.private===true&&channel.adult!==true)throw Error('Private folders can only be linked to Hidden channels.');
  const entries = folderEntries(library.media, sources, source, folder);
  if (!entries.length && folder && !allowEmpty) throw Error('No imported videos in this folder yet. Finish importing it in Tape Library first.');
  const seen = new Set(channel.playlist), ids = [];
  const managed=new Set((channel.seriesSchedules||[]).map(r=>r.seriesKey));
  for (const entry of entries) if (!seen.has(entry.item.id)&&!managed.has(episodeInfo(entry.item)?.key)) { seen.add(entry.item.id); ids.push(entry.item.id); }
  if (channel.playlist.length + ids.length > 10000) throw Error('This folder would exceed the channel limit of 10,000 tapes.');
  const link = { sourceId: source.id, folder };
  const links = channel.folderLinks || [];
  const linked = links.some(existing => sameLink(existing, link));
  if (!linked && links.length >= 100) throw Error('A channel can link up to 100 folders.');
  const updated = ids.length ? extendChannel(channel, ids, library.media, Date.now() / 1000) : { ...channel };
  updated.folderLinks = linked ? links : [...links, link];
  updated.folderExcludedIds = (channel.folderExcludedIds || []).filter(id => !seen.has(id));
  return {
    library: { ...library, channels: library.channels.map(c => c.id === channelId ? updated : c) },
    changed: !!ids.length || !linked || updated.folderExcludedIds.length !== (channel.folderExcludedIds || []).length,
    added: ids.length,
    skipped: entries.length - ids.length
  };
}

export function unlinkFolder(library, channelId, input) {
  const channel = library.channels.find(c => c.id === channelId);
  if (!channel) { const error = Error('Unknown channel.'); error.status = 404; throw error; }
  if (!input || typeof input.sourceId !== 'string' || !validFolder(input.folder ?? '')) throw Error('Choose a linked folder.');
  const link = { sourceId: input.sourceId, folder: input.folder ?? '' };
  return { ...library, channels: library.channels.map(c => c.id === channelId ? { ...c, folderLinks: (c.folderLinks || []).filter(existing => !sameLink(existing, link)) } : c) };
}

export function syncChannelFolders(library, sources, now = Date.now() / 1000) {
  let added = 0;
  const warnings = [];
  const channels = library.channels.map(channel => {
    const managed=new Set((channel.seriesSchedules||[]).map(r=>r.seriesKey));
    const seen = new Set([...channel.playlist, ...(channel.folderExcludedIds || [])]), ids = [];
    for (const link of channel.folderLinks || []) {
      const source = sources.find(s => s.id === link.sourceId);
      if (!source || source.private===true&&channel.adult!==true) continue;
      for (const { item } of folderEntries(library.media, sources, source, link.folder)) {
        if ((channel.adult===true||item.private!==true)&&!seen.has(item.id)&&!managed.has(episodeInfo(item)?.key)) { seen.add(item.id); ids.push(item.id); }
      }
    }
    if (!ids.length) return channel;
    if (channel.playlist.length + ids.length > 10000) { warnings.push(`${channel.name}: cannot add new folder videos because the channel limit is 10,000 tapes.`); return channel; }
    added += ids.length;
    return extendChannel(channel, ids, library.media, now);
  });
  return { library: added ? { ...library, channels } : library, added, warnings };
}
