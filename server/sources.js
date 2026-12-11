import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { realpath, stat, readdir, readFile, writeFile, rename } from 'node:fs/promises';
import { isVideoFile, fileFormat, isDvdMenu } from './video-formats.js';

export const sourcePrefix = id => `/media/@sources/${id}/`;

export async function loadSources(file) {
  try {
    const sources = JSON.parse(await readFile(file, 'utf8'));
    if (!Array.isArray(sources) || sources.some(s => !s || !/^[a-f0-9-]{36}$/.test(s.id) || typeof s.name !== 'string' || !path.isAbsolute(s.path)) || new Set(sources.map(s => s.id)).size !== sources.length) throw Error('Invalid saved video folders.');
    return sources;
  } catch (error) { if (error.code === 'ENOENT') return []; throw error; }
}

export async function newSource(input, existing) {
  if (typeof input?.path !== 'string' || !path.isAbsolute(input.path.trim())) throw Error('Enter a full folder path, such as D:\\Videos.');
  let folder;
  try {
    folder = await realpath(input.path.trim());
    if (!(await stat(folder)).isDirectory()) throw Error();
    await readdir(folder);
  } catch { throw Error('Cannot read that folder. Check the path and make sure this PC can access it.'); }
  if (existing.some(s => path.relative(s.path, folder) === '')) throw Error('That folder is already connected.');
  if(input.private!==undefined&&typeof input.private!=='boolean')throw Error('Invalid private folder setting.');
  const overlaps=(a,b)=>{const rel=path.relative(a,b);return rel===''||rel!=='..'&&!rel.startsWith('..'+path.sep)&&!path.isAbsolute(rel);};
  if(existing.some(s=>(input.private===true||s.private===true)&&(overlaps(s.path,folder)||overlaps(folder,s.path))))throw Error('Private folders must be separate from shared library folders. Choose a folder outside connected shared folders.');
  if (input.kind !== undefined && !['program', 'commercial', 'bumper'].includes(input.kind)) throw Error('Choose Program, Commercial, or Bumper.');
  return { id: randomUUID(), name: typeof input.name === 'string' && input.name.trim() ? input.name.trim().slice(0, 100) : path.basename(folder) || folder, path: folder, kind: input.kind || 'program',...(input.private===true?{private:true}:{}) };
}

export async function saveSources(file, sources) {
  await writeFile(file + '.tmp', JSON.stringify(sources, null, 2));
  await rename(file + '.tmp', file);
}

export async function scanSources(sources) {
  const files = [], warnings = [];
  const components = new Set();
  let limited = false;
  for (const source of sources) {
    async function walk(dir, prefix = '', depth = 0) {
      if (files.length >= 20000) { limited = true; return; }
      if (depth > 64) { warnings.push(`${source.name}: skipped deeply nested folder ${prefix}`); return; }
      let entries;
      try { entries = await readdir(dir, { withFileTypes: true }); }
      catch { warnings.push(`${source.name}: cannot read ${prefix || 'this folder'}. Check the drive and folder permissions.`); return; }
      for(const entry of entries) if(entry.isFile()&&/\.m3u8$/i.test(entry.name)) {
        const playlistPath=path.join(dir,entry.name);
        try {
          if((await stat(playlistPath)).size>1024*1024)continue;
          const text=await readFile(playlistPath,'utf8');
          const references=[...text.split(/\r?\n/).filter(line=>line.trim()&&!line.startsWith('#')),...[...text.matchAll(/URI="([^"]+)"/g)].map(m=>m[1])];
          for(const reference of references){if(/^[a-z]+:|^\/\//i.test(reference))continue;const target=path.resolve(dir,decodeURIComponent(reference.trim().split(/[?#]/)[0]));const rel=path.relative(source.path,target);if(rel!=='..'&&!rel.startsWith('..'+path.sep)&&!path.isAbsolute(rel))components.add(target);}
        } catch { /* Import/probe reports unreadable playlists separately. */ }
      }
      const dvdTitles = new Map();
      for (const entry of entries) {
        const match = entry.isFile() && /^VTS_(\d{2})_([1-9]\d*)\.VOB$/i.exec(entry.name);
        if (match) { if (!dvdTitles.has(match[1])) dvdTitles.set(match[1], []); dvdTitles.get(match[1]).push({ name:entry.name, part:Number(match[2]) }); }
      }
      for (const parts of dvdTitles.values()) parts.sort((a,b)=>a.part-b.part);
      const mediaUrl = name => (source.id === 'default' ? '/media/' : sourcePrefix(source.id)) + name.split('/').map(encodeURIComponent).join('/');
      for (const entry of entries) {
        if (files.length >= 20000) { limited = true; break; }
        const name = prefix + entry.name;
        // Do not follow directory links or junctions outside an explicitly selected folder.
        if (entry.isDirectory() && entry.name !== '.unwanted') await walk(path.join(dir, entry.name), name + '/', depth + 1);
        else if (entry.isFile() && isVideoFile(name) && !isDvdMenu(entry.name) && !components.has(path.join(dir,entry.name))) {
          const dvd = /^VTS_(\d{2})_([1-9]\d*)\.VOB$/i.exec(entry.name), parts = dvd && dvdTitles.get(dvd[1]);
          if (parts && parts[0].name !== entry.name) continue;
          files.push({ name, absolute:path.join(dir,entry.name), source: source.name, sourceId: source.id, url: mediaUrl(name), format:fileFormat(name), ...(parts?.length > 1 ? { sourceParts:parts.map(p=>mediaUrl(prefix+p.name)) } : {}) });
        }
      }
    }
    await walk(source.path);
  }
  if (limited) warnings.push('Showing the first 20,000 videos. Connect more specific folders to narrow the scan.');
  files.sort((a, b) => a.source.localeCompare(b.source) || a.name.localeCompare(b.name));
  return { files:files.filter(file=>!components.has(file.absolute)).map(({absolute,...file})=>file), warnings };
}
