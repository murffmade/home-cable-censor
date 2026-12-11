import path from 'node:path';
import { mkdir, readFile, writeFile, stat } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { randomUUID } from 'node:crypto';
import { localMediaPath, resolveMediaInput, subtitleLanguage, subtitleTrack, digest } from './media-details.js';
const execute = promisify(execFile);

export function toVtt(text) {
  const clean = String(text).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim();
  if (/^WEBVTT(?:\s|$)/.test(clean)) return clean + '\n';
  if (!/\d{1,2}:\d{2}:\d{2}[,.]\d{3}\s*-->\s*\d{1,2}:\d{2}:\d{2}[,.]\d{3}/.test(clean)) throw Error('This subtitle file does not contain valid SRT or WebVTT timestamps.');
  return 'WEBVTT\n\n' + clean.replace(/(\d{1,2}:\d{2}:\d{2}),(\d{3})/g, '$1.$2') + '\n';
}
export function toSrt(text) {
  const vtt = toVtt(text).replace(/^WEBVTT[^\n]*\n/, '').trim();
  let index = 0;
  const blocks = vtt.split(/\n{2,}/).filter(b => b.includes('-->')).map(block => {
    const lines = block.split('\n'), timing = lines.findIndex(line => line.includes('-->'));
    const stamp = value => { const m = value.trim().match(/^(?:(\d{1,2}):)?(\d{2}):(\d{2})\.(\d{3})/); if (!m) throw Error('Unsupported subtitle timestamp.'); return `${(m[1] || '00').padStart(2,'0')}:${m[2]}:${m[3]},${m[4]}`; };
    const [start, end] = lines[timing].split('-->');
    return `${++index}\n${stamp(start)} --> ${stamp(end)}\n${lines.slice(timing + 1).join('\n').replace(/<\/?(?:c|v|lang)(?:[ .][^>]*)?>/g, '')}`;
  });
  if (!blocks.length) throw Error('No subtitle cues found.');
  return blocks.join('\n\n') + '\n';
}
export function offsetSubtitles(text, offset) {
  if(!Number.isFinite(offset)||offset<0||offset>86400)throw Error('Invalid subtitle position.');
  if(!offset)return toVtt(text);
  const seconds=value=>{const parts=value.trim().split(':');return parts.reduce((sum,p)=>sum*60+Number(p),0);};
  const stamp=value=>{const ms=Math.max(0,Math.round(value*1000)),h=Math.floor(ms/3600000),m=Math.floor(ms/60000)%60,s=Math.floor(ms/1000)%60;return `${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')}:${String(s).padStart(2,'0')}.${String(ms%1000).padStart(3,'0')}`;};
  const blocks=toVtt(text).split(/\n{2,}/).filter(b=>b.includes('-->')).flatMap(block=>{const lines=block.split('\n'),i=lines.findIndex(l=>l.includes('-->')),m=/^([\d:.]+)\s*-->\s*([\d:.]+)(.*)$/.exec(lines[i]);if(!m||seconds(m[2])<=offset)return [];lines[i]=`${stamp(seconds(m[1])-offset)} --> ${stamp(seconds(m[2])-offset)}${m[3]}`;return [lines.join('\n')];});
  return 'WEBVTT\n\n'+blocks.join('\n\n')+'\n';
}

export async function saveSubtitleUpload(dataDir, item, input) {
  if (typeof input?.name !== 'string' || !/\.(srt|vtt)$/i.test(input.name) || typeof input.text !== 'string' || Buffer.byteLength(input.text) > 2 * 1024 * 1024) throw Error('Choose an SRT or VTT file under 2 MB.');
  const vtt = toVtt(input.text), storageId = randomUUID();
  // Validate conversion now so both Roku and browser playback can use this track.
  toSrt(vtt);
  const dir = path.join(dataDir, 'subtitles'); await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, storageId + '.vtt'), vtt);
  const lang = subtitleLanguage(input.language || input.name);
  return subtitleTrack(item.id, { kind: 'upload', storageId, ...lang, label: String(input.label || `${lang.label} · ${path.basename(input.name)}`).slice(0, 200) });
}

export async function subtitleText(dataDir, item, track, sources, format) {
  let vtt;
  if (track.kind === 'upload') {
    if (!/^[a-f0-9-]{36}$/.test(track.storageId)) throw Error('Invalid subtitle file.');
    vtt = await readFile(path.join(dataDir, 'subtitles', track.storageId + '.vtt'), 'utf8');
  } else if (track.kind === 'sidecar') {
    if (!/\.(srt|vtt)$/i.test(track.sourceUrl)) throw Error('Unsupported subtitle file.');
    const file = await localMediaPath(track.sourceUrl, sources); if (!file) throw Error('Subtitle folder is not connected.');
    if ((await stat(file)).size > 4 * 1024 * 1024) throw Error('Subtitle file is too large.');
    vtt = toVtt(await readFile(file, 'utf8'));
  } else if (track.kind === 'embedded') {
    if (!Number.isInteger(track.streamIndex) || track.streamIndex < 0) throw Error('Invalid subtitle stream.');
    const resolved = await resolveMediaInput(item, sources); if (!resolved) throw Error('Video folder is not connected.');
    const key = digest(`${resolved.input}:${resolved.fingerprint}:${track.streamIndex}`);
    const dir = path.join(dataDir, 'subtitles'); await mkdir(dir, { recursive: true });
    const cachePath = path.join(dir, key + '.vtt');
    try { vtt = await readFile(cachePath, 'utf8'); }
    catch(error) {
      if (error.code !== 'ENOENT') throw error;
      try {
        const { stdout } = await execute(process.env.FFMPEG_PATH || 'ffmpeg', ['-v', 'error', '-protocol_whitelist', 'file,concat,crypto,data', '-i', resolved.input, '-map', `0:${track.streamIndex}`, '-f', 'webvtt', 'pipe:1'], { timeout: 30000, maxBuffer: 4 * 1024 * 1024, windowsHide: true });
        vtt = toVtt(stdout); await writeFile(cachePath, vtt);
      } catch { throw Error('Could not extract this subtitle track. Text subtitles need FFmpeg; image subtitles require video transcoding.'); }
    }
  } else throw Error('Unknown subtitle type.');
  return format === 'srt' ? toSrt(vtt) : toVtt(vtt);
}
