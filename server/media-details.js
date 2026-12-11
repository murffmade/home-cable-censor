import path from 'node:path';
import { realpath, readdir, stat, readFile } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createHash } from 'node:crypto';
import { isVideoFile, isDvdMenu } from './video-formats.js';

const execute = promisify(execFile);
export const digest = value => createHash('sha256').update(value).digest('hex').slice(0, 20);
export const safeUrl = value => typeof value === 'string' && (/^https?:\/\//i.test(value) || value.startsWith('/media/'));

export async function localMediaPath(url, sources) {
  const match = /^\/media\/@sources\/([a-f0-9-]{36})\/(.+)$/.exec(url || '');
  const source = sources.find(s => s.id === (match ? match[1] : 'default'));
  if (!source || (!match && !url?.startsWith('/media/'))) return null;
  const base = await realpath(source.path);
  const target = await realpath(path.resolve(base, decodeURIComponent(match ? match[2] : url.slice(7))));
  const relative = path.relative(base, target);
  if (relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative)) throw Error('File is outside its connected folder.');
  return target;
}
export async function resolveMediaInput(item, sources) {
  const urls = item.sourceParts?.length ? item.sourceParts : [item.url];
  const files = await Promise.all(urls.map(url => localMediaPath(url, sources)));
  if (files.some(file => !file)) return null;
  if (files.some(file => file.includes('|'))) throw Error('This filename cannot be used as a DVD title part.');
  const stats = await Promise.all(files.map(file=>stat(file)));
  return { file:files[0], files, input:files.length>1 ? 'concat:'+files.map(file=>file.replaceAll('\\','/')).join('|') : files[0], fingerprint:stats.map(info=>`${info.size}:${info.mtimeMs}`).join('|') };
}

export function filenameDetails(file) {
  const raw = path.basename(file, path.extname(file));
  let text = raw.replace(/^www\.[^\s]+\s+-\s*/i, '').replace(/[._]+/g, ' ').replace(/^0\d[\s-]+/, '').trim();
  if (/^(movie|video|film)$/i.test(text)) text = path.basename(path.dirname(file)).replace(/[._]+/g, ' ');
  const yearMatch = [...text.matchAll(/\b((?:19|20)\d{2})\b/g)].find(m => m.index > 0);
  const year = yearMatch ? Number(yearMatch[1]) : undefined;
  if (yearMatch) text = text.slice(0, yearMatch.index);
  text = text.split(/\b(?:480p|720p|1080p|2160p|4k|bluray|blu-ray|brrip|bdrip|webrip|web-dl|hdtv|remux|x264|x265|h264|h265|hevc|aac|dvdrip)\b/i)[0];
  text = text.replace(/\b(?:remastered|directors?['’]?\s+cut|ultimate\s+directors?['’]?\s+cut|extended(?:\s+(?:edition|cut))?|eng\s+subs?|english\s+subtitles?)\b/gi, '').replace(/[\[\]()]/g, ' ').replace(/[\s-]+$/g, '').replace(/\s+/g, ' ').trim();
  if (year) text = text.replace(/\s+-\s+(?:horror|action|fantasy|comedy|drama|thriller)$/i, '').trim();
  return { title: text || raw, ...(year ? { year } : {}) };
}

export async function probeDetails(file) {
  try {
    const { stdout } = await execute(process.env.FFPROBE_PATH || 'ffprobe', ['-v', 'error', '-protocol_whitelist', 'file,concat,crypto,data', '-show_format', '-show_streams', '-of', 'json', file], { timeout: 30000, maxBuffer: 4 * 1024 * 1024, windowsHide: true });
    const data = JSON.parse(stdout), duration = Number(data.format?.duration);
    if (!Number.isFinite(duration) || duration <= 0 || duration > 86400) throw Error();
    const streams = data.streams || [], video = streams.find(s => s.codec_type === 'video' && !s.disposition?.attached_pic), tags = data.format?.tags || {};
    if (!video) throw Error('No video stream found.');
    return {
      duration,
      embedded: { title: tags.title && /\b(?:1080p|720p|x264|x265|brrip|webrip)\b/i.test(tags.title) ? filenameDetails(tags.title + '.mp4').title : tags.title, description: tags.description || tags.synopsis || tags.comment, year: Number(String(tags.date || tags.year || '').slice(0, 4)) || undefined, genres: tags.genre ? tags.genre.split(/[,;/]/).map(v => v.trim()).filter(Boolean) : undefined },
      technical: { container: data.format?.format_name || '', videoCodec: video.codec_name || '', videoStreamIndex:video.index, videoProfile:video.profile||'', pixelFormat:video.pix_fmt||'', colorTransfer:video.color_transfer||'', colorPrimaries:video.color_primaries||'', fieldOrder:video.field_order||'', dolbyVisionProfile:video.side_data_list?.find(s=>/DOVI/i.test(s.side_data_type))?.dv_profile, width: video.width || 0, height: video.height || 0, bitrate: Number(data.format?.bit_rate) || 0, audio: streams.filter(s => s.codec_type === 'audio').map(s => ({ streamIndex:s.index, codec: s.codec_name, channels: s.channels, language: s.tags?.language || 'und', title: s.tags?.title || '', isDefault:s.disposition?.default===1 })) },
      embeddedSubtitles: streams.filter(s => s.codec_type === 'subtitle').map(s => ({ index: s.index, codec: s.codec_name, language: s.tags?.language || 'und', title: s.tags?.title || '', supported: ['subrip', 'webvtt', 'mov_text', 'ass', 'ssa', 'text'].includes(s.codec_name) }))
    };
  } catch (error) {
    if (error.code === 'ENOENT') throw Error('Automatic import needs ffprobe, included with FFmpeg. Install FFmpeg and restart Home Cable, or add this tape manually.');
    if (error.killed) throw Error('Reading the video duration timed out.');
    throw Error('Could not read a valid duration. Check this video or add it manually.');
  }
}

const languages = {
  en: ['eng', 'English'], eng: ['eng', 'English'], english: ['eng', 'English'],
  es: ['spa', 'Spanish'], spa: ['spa', 'Spanish'], spanish: ['spa', 'Spanish'],
  fr: ['fre', 'French'], fra: ['fre', 'French'], fre: ['fre', 'French'], french: ['fre', 'French'],
  de: ['ger', 'German'], deu: ['ger', 'German'], ger: ['ger', 'German'], german: ['ger', 'German'],
  it: ['ita', 'Italian'], ita: ['ita', 'Italian'], italian: ['ita', 'Italian'],
  ja: ['jpn', 'Japanese'], jpn: ['jpn', 'Japanese'], japanese: ['jpn', 'Japanese'],
  pt: ['por', 'Portuguese'], por: ['por', 'Portuguese'], portuguese: ['por', 'Portuguese'],
  zh: ['chi', 'Chinese'], zho: ['chi', 'Chinese'], chi: ['chi', 'Chinese'], chinese: ['chi', 'Chinese'],
  ko: ['kor', 'Korean'], kor: ['kor', 'Korean'], ru: ['rus', 'Russian'], rus: ['rus', 'Russian'],
  ar: ['ara', 'Arabic'], ara: ['ara', 'Arabic'], nl: ['dut', 'Dutch'], nld: ['dut', 'Dutch'], dut: ['dut', 'Dutch']
};
export function subtitleLanguage(value = '') {
  const tokens = value.toLowerCase().split(/[. _-]+/);
  for (const token of tokens) if (languages[token]) return { language: languages[token][0], label: languages[token][1] };
  return { language: 'und', label: 'Subtitles' };
}
export function subtitleTrack(mediaId, details) {
  const id = details.id || digest(JSON.stringify([details.kind, details.sourceUrl, details.streamIndex, details.storageId]));
  return { ...details, id, webUrl: `/api/media/${encodeURIComponent(mediaId)}/subtitles/${id}.vtt`, rokuUrl: `/api/media/${encodeURIComponent(mediaId)}/subtitles/${id}.srt` };
}

const decode = text => text.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/<[^>]+>/g, '').replace(/&#(x[\da-f]+|\d+);/gi, (_, value) => { const n = value[0].toLowerCase() === 'x' ? parseInt(value.slice(1), 16) : Number(value); return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : ''; }).replace(/&(amp|lt|gt|quot|apos);/g, (_, name) => ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" })[name]).trim();
export function parseNfo(text) {
  const all = name => [...text.matchAll(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${name}>`, 'gi'))].map(m => decode(m[1])).filter(Boolean);
  const one = name => all(name)[0];
  return { title: one('title'), year: Number(one('year')) || undefined, description: one('plot') || one('outline'), genres: all('genre'), directors: all('director'), cast: [...text.matchAll(/<actor(?:\s[^>]*)?>[\s\S]*?<name>([\s\S]*?)<\/name>[\s\S]*?<\/actor>/gi)].map(m => decode(m[1])), contentRating: one('mpaa'), posterUrl: one('thumb'), imdbId: one('imdbid') || one('id') };
}

export async function localDetails(item, file, sources, probe = probeDetails) {
  const info = await stat(file), folder = path.dirname(file), base = path.basename(file, path.extname(file));
  const resolved = item.sourceParts?.length ? await resolveMediaInput(item,sources) : null;
  const fingerprint = resolved?.fingerprint || `${info.size}:${info.mtimeMs}`;
  const probeData = item.technicalFingerprint === fingerprint && item.technical?.pixelFormat ? { technical: item.technical, embedded: item.embeddedMetadata || {}, embeddedSubtitles: item.embeddedSubtitles || [] } : await probe(resolved?.input || file);
  const entries = await readdir(folder, { withFileTypes: true });
  const singleVideo = entries.filter(e => e.isFile() && isVideoFile(e.name) && !isDvdMenu(e.name)).length === 1;
  const baseUrl = item.url.slice(0, item.url.lastIndexOf('/') + 1);
  const related = [];
  for (const entry of entries) {
    if (entry.isFile() && (/\.(srt|vtt)$/i.test(entry.name) && (path.basename(entry.name, path.extname(entry.name)).toLowerCase() === base.toLowerCase() || entry.name.toLowerCase().startsWith(base.toLowerCase() + '.')) || entry.name.toLowerCase() === base.toLowerCase() + '.nfo' || (singleVideo && /^(movie\.nfo|poster\.(jpg|png|webp)|folder\.jpg)$/i.test(entry.name)))) related.push({ name: entry.name, sourceUrl: baseUrl + encodeURIComponent(entry.name) });
    if (singleVideo && entry.isDirectory() && /^(subs|subtitles)$/i.test(entry.name)) {
      for (const sub of await readdir(path.join(folder, entry.name), { withFileTypes: true })) if (sub.isFile() && /\.(srt|vtt)$/i.test(sub.name)) related.push({ name: sub.name, sourceUrl: baseUrl + encodeURIComponent(entry.name) + '/' + encodeURIComponent(sub.name) });
    }
  }
  let nfo = {}, posterUrl;
  const tracks = [], signatures = [fingerprint];
  for (const entry of related) {
    const target = await localMediaPath(entry.sourceUrl, sources);
    if (!target) continue;
    const details = await stat(target); signatures.push(`${entry.sourceUrl}:${details.size}:${details.mtimeMs}`);
    if (/\.nfo$/i.test(entry.name) && details.size < 1024 * 1024) nfo = { ...nfo, ...parseNfo(await readFile(target, 'utf8')) };
    else if (/\.(jpg|png|webp)$/i.test(entry.name)) posterUrl = entry.sourceUrl;
    else if (/\.(srt|vtt)$/i.test(entry.name)) {
      const suffix = entry.name.startsWith(base) ? entry.name.slice(base.length) : entry.name;
      const lang = subtitleLanguage(suffix);
      tracks.push(subtitleTrack(item.id, { kind: 'sidecar', sourceUrl: entry.sourceUrl, revision: digest(`${details.size}:${details.mtimeMs}`), ...lang, label: `${lang.label}${/forced/i.test(suffix) ? ' (forced)' : ''}${/sdh|hearing/i.test(suffix) ? ' (SDH)' : ''} · ${entry.name}` }));
    }
  }
  for (const stream of probeData.embeddedSubtitles || []) if (stream.supported) {
    const lang = subtitleLanguage(stream.language);
    tracks.push(subtitleTrack(item.id, { kind: 'embedded', streamIndex: stream.index, ...lang, label: `${stream.title || lang.label} · Embedded` }));
  }
  const guessed = filenameDetails(file), embedded = probeData.embedded || {};
  const candidates = { ...guessed };
  for (const source of [embedded, nfo]) for (const [field, value] of Object.entries(source)) if (value !== undefined && value !== '' && (!Array.isArray(value) || value.length)) candidates[field] = value;
  if (posterUrl) candidates.posterUrl = posterUrl;
  if (candidates.posterUrl && !safeUrl(candidates.posterUrl)) delete candidates.posterUrl;
  return { ...candidates, originalFilename: path.basename(file), titleSource: nfo.title ? 'nfo' : embedded.title ? 'embedded' : 'filename', technical: probeData.technical, embeddedMetadata: embedded, embeddedSubtitles: probeData.embeddedSubtitles || [], technicalFingerprint: fingerprint, localMetadataFingerprint: digest(signatures.sort().join('|')), subtitleTracks: tracks };
}
