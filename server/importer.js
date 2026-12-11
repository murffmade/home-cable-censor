import path from 'node:path';
import { realpath } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { randomUUID } from 'node:crypto';
import { scanSources } from './sources.js';
import { filenameDetails, probeDetails, resolveMediaInput } from './media-details.js';

const execute = promisify(execFile);
const key = value => process.platform === 'win32' ? value.toLowerCase() : value;

async function localPath(url, sources) {
  const match = /^\/media\/@sources\/([a-f0-9-]{36})\/(.+)$/.exec(url);
  const source = match ? sources.find(s => s.id === match[1]) : sources.find(s => s.id === 'default');
  if (!source || (!match && !url.startsWith('/media/'))) return null;
  const base = await realpath(source.path);
  const target = await realpath(path.resolve(base, decodeURIComponent(match ? match[2] : url.slice(7))));
  const relative = path.relative(base, target);
  if (relative.startsWith('..') || path.isAbsolute(relative)) return null;
  return target;
}

export async function probeDuration(file) {
  try {
    const { stdout } = await execute(process.env.FFPROBE_PATH || 'ffprobe', ['-v', 'error', '-protocol_whitelist', 'file,crypto,data', '-show_entries', 'format=duration', '-of', 'json', file], { timeout: 20000, maxBuffer: 1024 * 1024, windowsHide: true });
    const duration = Number(JSON.parse(stdout).format?.duration);
    if (!Number.isFinite(duration) || duration <= 0 || duration > 86400) throw Error('No valid duration (must be under 24 hours).');
    return duration;
  } catch (error) {
    if (error.code === 'ENOENT') throw Error('Automatic import needs ffprobe, included with FFmpeg. Install FFmpeg and restart Home Cable, or add this tape manually.');
    if (error.killed) throw Error('Reading the video duration timed out.');
    throw Error('Could not read a valid duration. Check this video or add it manually.');
  }
}

// Only one import runs at a time. Catalog writes merge with the latest saved edits.
export function createImporter({ getSources, getLibrary, updateLibrary, probe = probeDetails, onComplete = async () => ({ added: 0, warnings: [] }) }) {
  let pending = false;
  let state = { status: 'idle', total: 0, processed: 0, added: 0, channelAdded: 0, existing: 0, ignored: 0, failed: [], warnings: [] };
  async function run() {
    try {
      while (pending) {
        pending = false;
        const sources = getSources();
        const { files, warnings } = await scanSources(sources);
        state.total += files.length;
        state.warnings = [...new Set([...state.warnings, ...warnings])];
        const seen = new Set(), excluded = new Set(getLibrary().excludedUrls || []);
        for (const item of getLibrary().media) {
          seen.add(item.url);
          try { const file = await localPath(item.url, sources); if (file) seen.add(key(file)); } catch { /* Offline catalog items remain intact. */ }
        }
        for (const url of excluded) {
          try { const file = await localPath(url, sources); if (file) excluded.add(key(file)); } catch { /* Keep exclusions for offline files. */ }
        }
        for (const file of files) {
          state.current = `${file.source} / ${file.name}`;
          try {
            const target = await localPath(file.url, sources);
            if (!target) throw Error('File is outside its connected folder.');
            if (excluded.has(file.url) || excluded.has(key(target))) { state.ignored++; continue; }
            if (seen.has(file.url) || seen.has(key(target))) { state.existing++; continue; }
            const resolved = file.sourceParts ? await resolveMediaInput(file,sources) : null;
            const probed = await probe(resolved?.input || target), duration = typeof probed === 'number' ? probed : probed.duration;
            const item = { id: randomUUID(), ...filenameDetails(target), titleSource: 'filename', originalFilename: path.basename(file.name), url: file.url, ...(file.sourceParts ? {sourceParts:file.sourceParts}:{}), kind: sources.find(s => s.id === file.sourceId)?.kind || 'program', duration, format: file.format || (/\.m3u8$/i.test(file.name) ? 'hls' : 'mp4') };
            let added = false;
            if(sources.find(s=>s.id===file.sourceId)?.private===true)item.private=true;
            await updateLibrary(current => {
              // A user can remove a tape or disconnect a folder during probing.
              if (!getSources().some(s => s.id === file.sourceId) || current.excludedUrls?.includes(item.url) || current.media.some(m => m.url === item.url)) return null;
              if (current.media.length >= 10000) throw Error('Library limit reached (10,000 tapes).');
              added = true;
              return { ...current, media: [...current.media, item] };
            });
            if (added) state.added++;
            seen.add(file.url); seen.add(key(target));
          } catch (error) { state.failed.push({ name: `${file.source} / ${file.name}`, url: file.url, error: error.message }); }
          finally { state.processed++; }
        }
        const synced = await onComplete();
        state.channelAdded += synced.added;
        state.warnings = [...new Set([...state.warnings, ...synced.warnings])];
      }
      state.status = 'complete';
    } catch (error) { state.status = 'error'; state.error = error.message; }
    finally { state.current = ''; }
  }
  return {
    getState: () => state,
    start() {
      pending = true;
      if (state.status !== 'running') {
        state = { status: 'running', total: 0, processed: 0, added: 0, channelAdded: 0, existing: 0, ignored: 0, failed: [], warnings: [] };
        void run();
      }
      return state;
    }
  };
}
