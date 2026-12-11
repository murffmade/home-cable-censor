import {createCensorAdmin} from './censor-admin.js';
import {createLocalScanner} from './local-scanner.js';
import {resolveMediaInput} from './media-details.js';
import {createCensor} from './censor.js';
import {mkdir} from 'node:fs/promises';
import { preserveBroadcastPosition } from '../public/broadcast.js';
import {createServerControl} from './server-control.js';
import {createRemoteAccess} from './remote-access.js';
import {sendJson} from './json-response.js';
import {loadLanAccess,lanRequestAllowed} from './lan-access.js';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createReadStream } from 'node:fs';
import { readFile, writeFile, rename, stat, realpath } from 'node:fs/promises';
import { networkInterfaces } from 'node:os';
import { schedule, validateLibrary, guideWindow } from './schedule.js';
import { loadSources, newSource, saveSources, scanSources, sourcePrefix } from './sources.js';
import { createImporter } from './importer.js';
import { channelFolders, appendFolder, unlinkFolder, syncChannelFolders } from './channel-folders.js';
import { createMetadataService, mergeMetadata } from './movie-metadata.js';
import { editMovie } from './movie-edits.js';
import { saveSubtitleUpload, subtitleText, offsetSubtitles, toSrt } from './subtitles.js';
import { createPlaybackService, normalizePlaybackInput, playbackClient } from './playback.js';
import {brandingPayload} from '../public/channel-branding.js';
import {onDemandDetails,onDemandChannel,onDemandChannelMedia} from './on-demand.js';
import {createWatchProgress} from './watch-progress.js';
import {publicImportState} from './import-visibility.js';
import {sharedCatalog} from '../public/content-visibility.js';
import {browseFolders} from './folder-browser.js';
import {resolveChannelFolder} from './connect-folder.js';
import {saveChannelLogo} from './channel-logos.js';
import {createWeatherService} from './weather-service.js';
import {randomUUID} from 'node:crypto';
import {episodeInfo} from '../public/tv-series.js';
import {createAntennaService,antennaGuide} from './antenna.js';
import {createPromoService} from './auto-promos.js';
import {serverIdentity,discoveryIdentity,startDiscovery} from './discovery.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const port = Number(process.env.PORT || 8791);
process.env.REMOTE_ACCESS_PORT='0';
process.env.SERVER_DISCOVERY='0';
const mediaRoot = path.resolve(process.env.MEDIA_DIR || path.join(root, 'media'));
const libraryPath = process.env.LIBRARY_FILE || path.join(root, 'data/library.json');
const sourcesPath = path.join(path.dirname(libraryPath), 'sources.json');
await mkdir(path.dirname(libraryPath),{recursive:true});
const watchProgress=await createWatchProgress(path.dirname(libraryPath));
const lanAccess=await loadLanAccess(path.join(path.dirname(libraryPath),'lan-access.json'));
const identityId=await serverIdentity(path.dirname(libraryPath));
const censorAdmin=await createCensorAdmin();
let discovery,identity,remoteAccess;
const defaultSource = { id: 'default', name: 'Original media folder', path: mediaRoot };
let sources = await loadSources(sourcesPath);
let library;
try { library = validateLibrary(JSON.parse(await readFile(libraryPath, 'utf8'))); }
catch (error) {
  if (error.code !== 'ENOENT') throw error;
  library = { media: [], channels: [
    { id: 'rewind', number: 2, name: 'REWIND', epoch: 0, playlist: [] },
    { id: 'home', number: 7, name: 'HOME MOVIES', epoch: 0, playlist: [] },
    { id: 'afterhours', number: 13, name: 'AFTER HOURS', epoch: 0, playlist: [] }
  ] };
}
library.revision ??= 0;
let writes = Promise.resolve();
function updateLibrary(change) {
  const write = writes.then(async () => {
    const next = change(library);
    if (!next) return library;
    const privateIds=new Set(library.media.filter(m=>m.private===true).map(m=>m.id));
    const privatePrefixes=sources.filter(s=>s.private===true).map(s=>sourcePrefix(s.id));
    for(const item of next.media)if(privateIds.has(item.id)||privatePrefixes.some(prefix=>item.url.startsWith(prefix)))item.private=true;
    for(const channel of next.channels)if(channel.adult!==true&&channel.folderLinks?.some(link=>sources.some(s=>s.id===link.sourceId&&s.private===true)))throw Error('Unlink private folders before making this channel visible.');
    next.revision = library.revision + 1;
    validateLibrary(next);
    const now = Date.now() / 1000;
    next.channels = next.channels.map(channel => preserveBroadcastPosition(library.channels.find(c => c.id === channel.id), channel, library.media, next.media, now));
    await writeFile(libraryPath + '.tmp', JSON.stringify(next, null, 2));
    await rename(libraryPath + '.tmp', libraryPath);
    library = next;
    return library;
  });
  writes = write.catch(() => {});
  return write;
}
let metadata;
const importer = createImporter({ getSources: () => [defaultSource, ...sources], getLibrary: () => library, updateLibrary,
  onComplete: async () => {
    let result;
    await updateLibrary(current => { result = syncChannelFolders(current, [defaultSource, ...sources]); return result.added ? result.library : null; });
    if (process.env.MEDIA_ENRICHMENT !== '0') metadata.start();
    return result;
  }
});
metadata = await createMetadataService({ dataDir: path.dirname(libraryPath), getSources: () => [defaultSource, ...sources], getLibrary: () => library, updateLibrary });
const playback = await createPlaybackService({dataDir:path.dirname(libraryPath),getSources:()=>[defaultSource,...sources]});
const censor=await createCensor({dataDir:path.dirname(libraryPath),getSources:()=>[defaultSource,...sources],getLibrary:()=>library});
const localScanner=await createLocalScanner({dataDir:path.dirname(libraryPath),getSources:()=>[defaultSource,...sources],getLibrary:()=>library});
const antenna=createAntennaService();
const weather=await createWeatherService({dataDir:path.dirname(libraryPath),root,getChannels:()=>library.channels});
const promos=await createPromoService({dataDir:path.dirname(libraryPath),root,getLibrary:()=>library,getSources:()=>[defaultSource,...sources],prewarm:process.env.AUTO_PROMOS!=='0'});
const json = (res, status, body) => sendJson(res,status,body);
let sharedSource,sharedResult;
function currentSharedCatalog(){if(sharedSource!==library){sharedSource=library;sharedResult=sharedCatalog(library);}return sharedResult;}
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.mp4': 'video/mp4', '.m4v':'video/mp4', '.mkv':'video/x-matroska', '.avi':'video/x-msvideo', '.vob':'video/mpeg', '.mov':'video/quicktime', '.webm':'video/webm', '.wmv':'video/x-ms-wmv', '.mpg':'video/mpeg', '.mpeg':'video/mpeg', '.m2ts':'video/mp2t', '.mts':'video/mp2t', '.m3u8': 'application/vnd.apple.mpegurl', '.ts': 'video/mp2t', '.m4s': 'video/iso.segment', '.aac': 'audio/aac', '.vtt': 'text/vtt', '.srt': 'application/x-subrip', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.png': 'image/png', '.webp': 'image/webp', '.key': 'application/octet-stream' };
async function readJson(req, limit = 32000) {
  if (!req.headers['content-type']?.startsWith('application/json')) { const error = Error('Expected JSON.'); error.status = 415; throw error; }
  let body = '';
  for await (const chunk of req) { body += chunk; if (Buffer.byteLength(body) > limit) { const error = Error('Request too large.'); error.status = 413; throw error; } }
  return JSON.parse(body);
}
async function serveFile(req, res, base, relative) {
  const baseReal = await realpath(base);
  const target = await realpath(path.resolve(base, relative));
  const rel = path.relative(baseReal, target);
  if (rel.startsWith('..') || path.isAbsolute(rel)) return json(res, 403, { error: 'Forbidden path.' });
  const info = await stat(target);
  if (!info.isFile()) return json(res, 404, { error: 'File not found.' });
  let start = 0, end = info.size - 1, status = 200;
  if (req.headers.range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range);
    if (!match || (!match[1] && !match[2])) { res.writeHead(416, { 'Content-Range': `bytes */${info.size}` }); return res.end(); }
    if (!match[1]) start = Math.max(0, info.size - Number(match[2]));
    else { start = Number(match[1]); if (match[2]) end = Math.min(end, Number(match[2])); }
    if (start > end || start >= info.size) { res.writeHead(416, { 'Content-Range': `bytes */${info.size}` }); return res.end(); }
    status = 206;
  }
  const headers = { 'Content-Type': types[path.extname(target).toLowerCase()] || 'application/octet-stream', 'Accept-Ranges': 'bytes', 'Content-Length': Math.max(0, end - start + 1) };
  if (status === 206) headers['Content-Range'] = `bytes ${start}-${end}/${info.size}`;
  res.writeHead(status, headers);
  if (req.method === 'HEAD' || !info.size) return res.end();
  const stream = createReadStream(target, { start, end });
  stream.on('error', () => res.destroy());
  res.on('close', () => stream.destroy());
  stream.pipe(res);
}
let saving = false, savingSources = false;
let shuttingDown=false;
const control=createServerControl({root,dataDir:path.dirname(libraryPath),getStatus:()=>({importing:importer.getState().status==='running',streams:playback.status().active}),shutdown});
async function shutdown() {
  if(shuttingDown)return;
  shuttingDown=true;
  const timeout=setTimeout(()=>process.exit(0),10000);timeout.unref();
  discovery?.close();
  server.close();server.closeIdleConnections();
  try {await Promise.all([localScanner.close(),censor.close(),playback.close(),weather.close(),promos.close(),remoteAccess?.close()]);await writes;await control.remove();}
  finally {server.closeAllConnections();process.exit(0);}
}
const server = http.createServer(async (req, res) => {
  if(req.url==='/api/playback'&&req.method==='POST')res.once('finish',()=>console.log('PLAYBACK REQUEST',JSON.stringify({status:res.statusCode,client:req.socket.remoteAddress,origin:req.headers.origin||'',contentType:req.headers['content-type']||''})));
  try {
    const url = new URL(req.url, 'http://localhost');
    if(!lanRequestAllowed(req,url,lanAccess)){
      const website=remoteAccess?.publicOrigin;
      if(website&&['GET','HEAD'].includes(req.method)&&['/','/index.html'].includes(url.pathname)){res.writeHead(303,{'Location':website,'Cache-Control':'no-store'});res.end();return;}
      return json(res,403,{error:'Sign in through the protected Home Cable website.',website:website||null});
    }
    if(remoteAccess&&await remoteAccess.handleLocal(req,res,url))return;
    if(url.pathname==='/censor-admin'){
      if(!censorAdmin.allowed(req)){if(censorAdmin.configured)return censorAdmin.challenge(res);return json(res,403,{error:'Open parent controls on the server PC at localhost.'});}
      res.writeHead(303,{'Location':'/','Cache-Control':'no-store'});res.end();return;
    }
    if(url.pathname==='/api/remote-session')return json(res,200,{remote:false});
    if(url.pathname==='/download/home-cable-travel.zip'&&['GET','HEAD'].includes(req.method)){res.setHeader('Content-Disposition','attachment; filename="home-cable-travel.zip"');return await serveFile(req,res,path.join(root,'dist'),'home-cable-travel.zip');}
    if (['PATCH', 'POST', 'PUT', 'DELETE'].includes(req.method) && req.headers.origin && req.headers.origin !== `http://${req.headers.host}`) return json(res, 403, { error: 'Origin rejected.' });
    if(control.handle(req,res,url))return;
    if(url.pathname==='/api/server-info'&&req.method==='GET')return json(res,200,identity);
    const connectFolderRoute=/^\/api\/channels\/([^/]+)\/connect-folder$/.exec(url.pathname);
    if(connectFolderRoute&&req.method==='POST'){
      if(req.headers.origin&&req.headers.origin!==`http://${req.headers.host}`)return json(res,403,{error:'Origin rejected.'});
      if(!req.headers['content-type']?.startsWith('application/json'))return json(res,415,{error:'Expected JSON.'});
      if(savingSources)return json(res,409,{error:'Another folder change is in progress. Try again.'});
      savingSources=true;
      try{
        const channelId=decodeURIComponent(connectFolderRoute[1]),channel=library.channels.find(c=>c.id===channelId);
        if(!channel)return json(res,404,{error:'This channel no longer exists.'});
        let body='';for await(const chunk of req){body+=chunk;if(body.length>16000)return json(res,413,{error:'Folder request too large.'});}
        const resolved=await resolveChannelFolder(JSON.parse(body),[defaultSource,...sources],channel.adult===true);
        const nextSources=resolved.created?[...sources,resolved.source]:sources;
        if(resolved.created&&sources.length>=20)throw Error('You can connect up to 20 video folders.');
        const link={sourceId:resolved.source.id,folder:resolved.folder};let result;
        // Validate the link before saving a new source. A retry can reuse the saved source.
        appendFolder(library,channelId,[defaultSource,...nextSources],link,{allowEmpty:true});
        if(resolved.created){await saveSources(sourcesPath,nextSources);sources=nextSources;}
        await updateLibrary(current=>{result=appendFolder(current,channelId,[defaultSource,...sources],link,{allowEmpty:true});return result.changed?result.library:null;});
        importer.start();
        return json(res,200,{library,sources:[defaultSource,...sources],link,added:result.added,name:path.basename(resolved.folder)||resolved.source.name});
      }finally{savingSources=false;}
    }
    if(url.pathname==='/api/folders/browse'&&req.method==='GET'){
      const channel=library.channels.find(c=>c.id===url.searchParams.get('channelId'));
      if(!channel)return json(res,404,{error:'Choose a channel before browsing folders.'});
      return json(res,200,await browseFolders(url.searchParams.get('path')||'',{allowPrivate:channel.adult===true,privateRoots:sources.filter(s=>s.private===true).map(s=>s.path)}));
    }
    // Parent review/settings remain local to the server PC. The fork never publishes a gateway.
    if(url.pathname.startsWith('/api/censor/')&&!url.pathname.startsWith('/api/censor/video/')){
      const local=censorAdmin.allowed(req);
      if(url.pathname==='/api/censor/status'&&req.method==='GET')return json(res,200,censor.settings());
      if(!local){if(censorAdmin.configured)return censorAdmin.challenge(res);return json(res,403,{error:'Parents: open Censor Mode on the server PC at localhost.'});}
      if(url.pathname==='/api/censor/settings')return json(res,200,req.method==='POST'?await censor.setEnabled((await readJson(req)).enabled):censor.settings());
      const id=url.searchParams.get('id');
      if(url.pathname==='/api/censor/scan'){
        if(req.method==='GET')return json(res,200,await localScanner.status(id));
        if(req.method==='POST'){const input=await readJson(req);return json(res,202,await localScanner.start(input.itemId,input));}
        if(req.method==='DELETE')return json(res,200,localScanner.cancel(id));
        return json(res,405,{error:'Expected GET, POST or DELETE.'});
      }
      if(url.pathname==='/api/censor/source'&&['GET','HEAD'].includes(req.method)){
        const video=library.media.find(m=>m.id===id);if(!video)return json(res,404,{error:'Video unavailable.'});
        const source=await resolveMediaInput(video,[defaultSource,...sources]);
        if(!source||source.files.length!==1)return json(res,400,{error:'Preview this multi-part source in your desktop video player.'});
        return await serveFile(req,res,path.dirname(source.file),path.basename(source.file));
      }
      if(url.pathname==='/api/censor/review')return json(res,200,req.method==='POST'?await censor.save(id,await readJson(req)):await censor.review(id));
      if(url.pathname==='/api/censor/prepare'&&req.method==='POST')return json(res,200,await censor.prepare((await readJson(req)).itemId));
      return json(res,404,{error:'Unknown review action.'});
    }
    const protectedVideo=/^\/api\/censor\/video\/([^/]+)\/([a-f0-9]{64})\.mp4$/.exec(url.pathname);
    if(protectedVideo&&['GET','HEAD'].includes(req.method))return await serveFile(req,res,censor.directory,await censor.authorize(decodeURIComponent(protectedVideo[1]),protectedVideo[2]));
    // No original file/old conversion URLs are available while protection is enabled.
    if(censor.enabled&&(url.pathname.startsWith('/media/')||url.pathname.startsWith('/api/streams/')||url.pathname.startsWith('/api/promos/video/')||/^\/api\/media\/.*\/subtitles/.test(url.pathname)))return json(res,403,{error:'Use protected playback while Censor Mode is on.'});
    if(url.pathname==='/api/on-demand/channels'&&req.method==='GET'){
      const data=onDemandChannel(library,url.searchParams.get('channelId'));
      return json(res,data?200:404,data||{error:'Channel unavailable.'});
    }
    if(url.pathname==='/api/on-demand'&&req.method==='GET'){
      const media=url.searchParams.has('channelId')?onDemandChannelMedia(library,url.searchParams.get('channelId')):library.media;
      const details=watchProgress.decorate(onDemandDetails(media||[],url.searchParams.get('id')));
      return json(res,details?200:404,details||{error:'This program is not available on demand.'});
    }
    if(url.pathname==='/api/watch-progress'){
      const input=req.method==='GET'?{itemId:url.searchParams.get('id')}:await readJson(req);
      const item=library.media.find(m=>m.id===(input.itemId||input.itemid)&&m.kind==='program');
      if(!item)return json(res,404,{error:'Program unavailable.'});
      if(req.method==='GET')return json(res,200,{itemId:item.id,position:watchProgress.get(item.id),known:watchProgress.known(item.id)});
      if(req.method!=='POST')return json(res,405,{error:'Expected GET or POST.'});
      return json(res,200,await watchProgress.set(item,Number(input.position),input.completed===true));
    }
    const promoStatus=/^\/api\/channels\/([^/]+)\/promos$/.exec(url.pathname);
    if(promoStatus&&req.method==='GET'){
      const channel=library.channels.find(c=>c.id===decodeURIComponent(promoStatus[1]));if(!channel)return json(res,404,{error:'Unknown channel.'});
      return json(res,200,{settings:channel.autoPromos||null,...promos.status(channel.id)});
    }
    const promoVideo=/^\/api\/promos\/video\/([a-f0-9]{32}\.mp4)$/.exec(url.pathname);
    if(promoVideo&&['GET','HEAD'].includes(req.method))return await serveFile(req,res,promos.directory,promoVideo[1]);
    if(url.pathname==='/api/weather/channels'&&req.method==='POST'){
      const input=await readJson(req),zip=String(input.zip||'').trim();
      let channel=library.channels.find(c=>c.type==='weather'&&c.weather.zip===zip);
      if(!channel){const config=await weather.resolve(zip);await weather.ensure(config);await updateLibrary(current=>{channel=current.channels.find(c=>c.type==='weather'&&c.weather.zip===zip);if(channel)return current;let number=2;while(current.channels.some(c=>c.number===number))number++;channel={id:randomUUID(),number,name:'LOCAL WEATHER',type:'weather',weather:config,epoch:0,playlist:[]};return {...current,channels:[...current.channels,channel]};});}
      else await weather.ensure(channel.weather);
      return json(res,200,{library,channelId:channel.id,status:weather.status(channel.weather)});
    }
    if(url.pathname==='/api/weather/status'&&req.method==='GET')return json(res,200,library.channels.filter(c=>c.type==='weather').map(c=>({channelId:c.id,...weather.status(c.weather)})));
    const weatherRefresh=/^\/api\/weather\/refresh\/([^/]+)$/.exec(url.pathname);
    if(weatherRefresh&&req.method==='POST'){const channel=library.channels.find(c=>c.id===decodeURIComponent(weatherRefresh[1])&&c.type==='weather');if(!channel)return json(res,404,{error:'Unknown weather channel.'});await weather.ensure(channel.weather,true);return json(res,200,weather.status(channel.weather));}
    const weatherFile=/^\/api\/weather\/video\/(\d{5}-[a-f0-9-]{36}\.mp4)$/.exec(url.pathname);
    if(weatherFile&&['GET','HEAD'].includes(req.method))return await serveFile(req,res,weather.directory,weatherFile[1]);
    const logoUpload=/^\/api\/channels\/([^/]+)\/logo$/.exec(url.pathname);
    if(logoUpload&&req.method==='POST'){
      if(!library.channels.some(c=>c.id===decodeURIComponent(logoUpload[1])))return json(res,404,{error:'Unknown channel.'});
      const body=await readJson(req,28*1024*1024);return json(res,200,await saveChannelLogo(path.dirname(libraryPath),body.image));
    }
    const logoFile=/^\/api\/channel-logos\/([a-f0-9-]{36}\.(?:png|gif|webp))$/.exec(url.pathname);
    if(logoFile&&['GET','HEAD'].includes(req.method))return await serveFile(req,res,path.join(path.dirname(libraryPath),'channel-logos'),logoFile[1]);
    if(url.pathname==='/api/antenna'&&req.method==='GET')return json(res,200,await antenna.capability(req.socket.remoteAddress));
    if(url.pathname==='/api/antenna/tune'&&req.method==='POST'){
      if(req.headers.origin)return json(res,403,{error:'Antenna channels can only be opened on the Roku TV itself.'});
      const input=playbackClient(await readJson(req),req.socket.remoteAddress);
      if(!input.clientId?.startsWith('roku-device:'))return json(res,403,{error:'Open antenna channels using the Roku TV app.'});
      const result=await antenna.tune(req.socket.remoteAddress,input.itemId);
      await playback.release(input.clientId);return json(res,200,result);
    }
    if (url.pathname === '/api/playback' && req.method === 'POST') {
      const input=playbackClient(await readJson(req),req.socket.remoteAddress),item=library.media.find(m=>m.id===input.itemId);
      if(typeof input.itemId==='string'&&input.itemId.startsWith('promo:')){
        if(censor.enabled)return json(res,403,{error:'Automatic promos are unavailable in Censor Mode because they have not been reviewed.'});
        const plan=await promos.plan(input);await playback.release(input.clientId);return json(res,200,plan);
      }
      if(typeof input.itemId==='string'&&input.itemId.startsWith('weather:')){
        const channel=library.channels.find(c=>c.id===input.itemId.slice(8)&&c.type==='weather');
        if(!channel)return json(res,404,{error:'Weather channel not found.',requestKey:input.requestKey});
        if(!Number.isFinite(input.offset)||input.offset<0)return json(res,400,{error:'Invalid playback position.',requestKey:input.requestKey});
        await playback.release(input.clientId);return json(res,200,await weather.plan(channel,input));
      }
      if(!item){console.error('PLAYBACK INPUT REJECTED',JSON.stringify({fields:Object.keys(input),itemId:input.itemId,itemid:input.itemid}));return json(res,404,{error:'Video is not in the library.',requestKey:input.requestKey});}
      if(censor.enabled){await playback.release(input.clientId);return json(res,200,await censor.plan(item,input));}
      return json(res,200,await playback.plan(item,input));
    }
    if(url.pathname==='/api/playback/release'&&req.method==='POST'){const input=playbackClient(await readJson(req),req.socket.remoteAddress);await playback.release(input.clientId);return json(res,200,{stopped:true});}
    if(url.pathname==='/api/playback/status'&&req.method==='GET')return json(res,200,playback.status());
    const streamRoute=/^\/api\/streams\/([a-f0-9-]{36})\/(index\.m3u8|segment-(\d{6})\.ts)$/.exec(url.pathname);
    if(streamRoute && ['GET','HEAD'].includes(req.method)){
      if(streamRoute[2]==='index.m3u8'){const manifest=playback.manifest(streamRoute[1]);res.writeHead(200,{'Content-Type':'application/vnd.apple.mpegurl','Cache-Control':'no-store'});return res.end(req.method==='HEAD'?undefined:manifest);}
      const file=await playback.segment(streamRoute[1],Number(streamRoute[3]));return await serveFile(req,res,path.dirname(file),path.basename(file));
    }
    if(url.pathname==='/vendor/hls.min.js'&&['GET','HEAD'].includes(req.method))return await serveFile(req,res,path.join(root,'node_modules/hls.js/dist'),'hls.min.js');
    if (url.pathname === '/api/metadata/settings') {
      if (req.method === 'GET') return json(res, 200, metadata.getSettings());
      if (req.method === 'PUT') { const settings = await metadata.saveSettings(await readJson(req)); metadata.start(); return json(res, 200, settings); }
    }
    if(url.pathname==='/api/metadata/series'&&req.method==='POST')return json(res,202,metadata.startSeries());
    if (url.pathname === '/api/metadata') {
      if (req.method === 'GET') return json(res, 200, metadata.getState());
      if (req.method === 'POST') return json(res, 202, metadata.start({ force: true }));
    }
    const movieRoute = /^\/api\/media\/([^/]+)(?:\/(.*))?$/.exec(url.pathname);
    if (movieRoute) {
      const id = decodeURIComponent(movieRoute[1]), action = movieRoute[2] || '';
      const item = library.media.find(m => m.id === id);
      if (!item) return json(res, 404, { error: 'Movie is not in the library.' });
      if (req.method === 'GET' && !action) return json(res, 200, item);
      if (req.method === 'PATCH' && !action) {
        const input = await readJson(req);
        await updateLibrary(current => ({ ...current, media: current.media.map(m => m.id === id ? editMovie(m, input) : m) }));
        return json(res, 200, { item: library.media.find(m => m.id === id), library });
      }
      if (req.method === 'GET' && action === 'matches') {const info=episodeInfo(item);return json(res,200,await(info?metadata.searchSeries(url.searchParams.get('query')||info.name,url.searchParams.get('year')):metadata.search(url.searchParams.get('query')||item.title,url.searchParams.get('year')||item.year)));}
      if (req.method === 'POST' && action === 'match') {
        const info=episodeInfo(item);
        if(info){
          const input=await readJson(req),meta=await metadata.seriesDetails(input.providerId),snapshot=library.media.filter(m=>episodeInfo(m)?.key===info.key),patches=new Map(snapshot.map(m=>[m.id,metadata.episodePatch(meta,m)]));
          await updateLibrary(current=>({...current,media:current.media.map(m=>patches.has(m.id)?{...mergeMetadata(m,patches.get(m.id)),metadataEditVersion:(m.metadataEditVersion||0)+1}:m)}));
          return json(res,200,{item:library.media.find(m=>m.id===id),library});
        }
        const input = await readJson(req), details = await metadata.details(input.providerId);
        await updateLibrary(current => ({ ...current, media: current.media.map(m => m.id === id ? { ...mergeMetadata(m, { ...details, titleSource: 'cinemeta', metadataStatus: 'matched', onlineCheckedAt: Date.now() }), metadataEditVersion: (m.metadataEditVersion || 0) + 1 } : m) }));
        return json(res, 200, { item: library.media.find(m => m.id === id), library });
      }
      if (req.method === 'POST' && action === 'refresh') return json(res, 202, metadata.start({ force: true, mediaId: id }));
      if (req.method === 'POST' && action === 'subtitles') {
        const track = await saveSubtitleUpload(path.dirname(libraryPath), item, await readJson(req, 3 * 1024 * 1024));
        await updateLibrary(current => ({ ...current, media: current.media.map(m => m.id === id ? { ...m, subtitleTracks: [...(m.subtitleTracks || []), track], metadataEditVersion: (m.metadataEditVersion || 0) + 1 } : m) }));
        return json(res, 200, { item: library.media.find(m => m.id === id), library });
      }
      const subtitleRoute = /^subtitles\/([a-f0-9]{20})\.(vtt|srt)$/.exec(action);
      if (req.method === 'GET' && subtitleRoute) {
        const track = item.subtitleTracks?.find(t => t.id === subtitleRoute[1]);
        if (!track) return json(res, 404, { error: 'Subtitle track not found.' });
        const offset=Number(url.searchParams.get('offset')||0);
        const vtt=offsetSubtitles(await subtitleText(path.dirname(libraryPath), item, track, [defaultSource, ...sources], 'vtt'),offset);
        const text=subtitleRoute[2]==='srt'?(vtt.trim()==='WEBVTT'?'':toSrt(vtt)):vtt;
        res.writeHead(200, { 'Content-Type': subtitleRoute[2] === 'vtt' ? 'text/vtt; charset=utf-8' : 'application/x-subrip; charset=utf-8', 'Cache-Control': 'no-store' }); return res.end(text);
      }
      return json(res, 405, { error: 'Method not allowed.' });
    }
    const folderRoute = /^\/api\/channels\/([^/]+)\/folder$/.exec(url.pathname);
    if (['POST', 'DELETE'].includes(req.method) && folderRoute) {
      if (req.headers.origin && req.headers.origin !== `http://${req.headers.host}`) return json(res, 403, { error: 'Origin rejected.' });
      if (!req.headers['content-type']?.startsWith('application/json')) return json(res, 415, { error: 'Expected JSON.' });
      let body = '';
      for await (const chunk of req) { body += chunk; if (body.length > 16000) return json(res, 413, { error: 'Folder request too large.' }); }
      const input = JSON.parse(body);
      if (req.method === 'DELETE') {
        await updateLibrary(current => unlinkFolder(current, decodeURIComponent(folderRoute[1]), input));
        return json(res, 200, { library });
      }
      let result;
      await updateLibrary(current => {
        result = appendFolder(current, decodeURIComponent(folderRoute[1]), [defaultSource, ...sources], input);
        return result.changed ? result.library : null;
      });
      return json(res, 200, { library, added: result.added, skipped: result.skipped });
    }
    if (req.method === 'POST' && url.pathname === '/api/import') {
      if (req.headers.origin && req.headers.origin !== `http://${req.headers.host}`) return json(res, 403, { error: 'Origin rejected.' });
      return json(res, 202, importer.start());
    }
    if (['POST', 'DELETE'].includes(req.method) && (url.pathname === '/api/sources' || url.pathname.startsWith('/api/sources/'))) {
      if (req.headers.origin && req.headers.origin !== `http://${req.headers.host}`) return json(res, 403, { error: 'Origin rejected.' });
      if (savingSources) return json(res, 409, { error: 'Another folder change is in progress. Try again.' });
      savingSources = true;
      try {
        let next;
        if (req.method === 'POST' && url.pathname === '/api/sources') {
          if (!req.headers['content-type']?.startsWith('application/json')) return json(res, 415, { error: 'Expected JSON.' });
          let body = '';
          for await (const chunk of req) { body += chunk; if (body.length > 16000) return json(res, 413, { error: 'Folder request too large.' }); }
          if (sources.length >= 20) throw Error('You can connect up to 20 video folders.');
          const input=JSON.parse(body);
          if(input.private===true&&!library.channels.some(c=>c.id===input.channelId&&c.adult===true))throw Error('Private folders must be added from a Hidden channel.');
          const source = await newSource(input, [defaultSource, ...sources]);
          next = [...sources, source];
        } else if (req.method === 'DELETE') {
          const id = url.pathname.slice('/api/sources/'.length);
          if (!sources.some(s => s.id === id)) return json(res, 404, { error: 'Unknown folder.' });
          if (library.channels.some(c => c.folderLinks?.some(link => link.sourceId === id))) return json(res, 409, { error: 'Stop syncing this folder in Channel Control before disconnecting it.' });
          if (library.media.some(item => item.url.startsWith(sourcePrefix(id)))) return json(res, 409, { error: 'Remove this folder’s tapes from Tape Library before disconnecting it. Your files will stay on disk.' });
          next = sources.filter(s => s.id !== id);
        } else return json(res, 405, { error: 'Method not allowed.' });
        await saveSources(sourcesPath, next);
        sources = next;
        if (req.method === 'POST') importer.start();
        return json(res, 200, [defaultSource, ...sources]);
      } finally { savingSources = false; }
    }
    if (req.method === 'PUT' && url.pathname === '/api/library') {
      // Browser edits are same-origin only; no CORS. This is a trusted-LAN prototype.
      if (req.headers.origin && req.headers.origin !== `http://${req.headers.host}`) return json(res, 403, { error: 'Origin rejected.' });
      if (!req.headers['content-type']?.startsWith('application/json')) return json(res, 415, { error: 'Expected JSON.' });
      if (saving) return json(res, 409, { error: 'Another save is in progress. Try again.' });
      saving = true;
      try {
        let body = '';
        for await (const chunk of req) { body += chunk; if (body.length > 16_000_000) { json(res, 413, { error: 'Library too large.' }); return; } }
        const incoming=JSON.parse(body);
        if(req.headers['x-home-cable-catalog']!=='management'&&Array.isArray(incoming.media)&&Array.isArray(incoming.channels)){
          incoming.media.push(...library.media.filter(m=>m.private===true&&!incoming.media.some(n=>n.id===m.id)));
          incoming.channels.push(...library.channels.filter(c=>c.adult===true&&!incoming.channels.some(n=>n.id===c.id)));
        }
        const next = validateLibrary(incoming);
        await updateLibrary(current => {
          if (next.revision !== current.revision) { const error = Error('The library changed during import or in another window. Refresh and try your edit again.'); error.status = 409; throw error; }
          const present = new Set(next.media.map(item => item.url));
          next.excludedUrls = [...new Set([...(current.excludedUrls || []), ...current.media.filter(item => !present.has(item.url)).map(item => item.url)])].filter(url => !present.has(url));
          next.channels = next.channels.map(channel => {
            const previous = current.channels.find(c => c.id === channel.id);
            if (!previous?.folderLinks?.length) return channel;
            const retained = new Set(channel.playlist);
            return { ...channel, folderExcludedIds: [...new Set([...(previous.folderExcludedIds || []), ...previous.playlist.filter(id => !retained.has(id))])].filter(id => !retained.has(id)) };
          });
          return next;
        });
        return json(res, 200, req.headers['x-home-cable-catalog']==='management'?library:sharedCatalog(library));
      } finally { saving = false; }
    }
    if (!['GET', 'HEAD'].includes(req.method)) return json(res, 405, { error: 'Method not allowed.' });
    if (url.pathname === '/api/catalog-revision') return json(res,200,{revision:library.revision});
    if (url.pathname === '/api/library') return sendJson(res,200,currentSharedCatalog(),{cache:true});
    if (url.pathname === '/api/channel-catalog') return sendJson(res,200,library,{cache:true});
    if (url.pathname === '/api/import') return json(res, 200, publicImportState(importer.getState(),sources));
    if (url.pathname === '/api/sources') return json(res, 200, [defaultSource, ...sources]);
    if (url.pathname === '/api/channel-folders') return json(res, 200, channelFolders([defaultSource, ...sources], library.media));
    if (url.pathname === '/api/files') {
      return json(res, 200, await scanSources([defaultSource, ...sources.filter(s=>s.private!==true)]));
    }
    if (url.pathname === '/api/guide') {
      const now = Date.now() / 1000;
      if (url.searchParams.get('grid') === '1') {
        const requested = url.searchParams.has('start') ? Number(url.searchParams.get('start')) : Math.floor(now / 1800) * 1800;
        if (!Number.isFinite(requested) || requested < now - 5400 || requested > now + 86400) return json(res, 400, { error: 'Choose a guide time within the next 24 hours.' });
        const windowStart = Math.floor(requested / 1800) * 1800, windowEnd = windowStart + 5400;
        const local=url.searchParams.get('device')==='roku-tv'?await antenna.capability(req.socket.remoteAddress):{supported:false,channels:[]};
        return json(res, 200, { now, serverId:identityId, windowStart, windowEnd, channels: [...library.channels].sort((a,b) => a.number - b.number).map(c => ({
          id: c.id, name: c.name, number: c.number, mature:c.mature===true, adult:c.adult===true, graphics:brandingPayload(c,schedule(c,library.media,now,16)),slots: schedule(c, library.media, now, 2), listings: guideWindow(c, library.media, windowStart, windowEnd)
        })).concat(local.supported?antennaGuide(local.channels,now,windowStart,windowEnd):[]) });
      }
      return json(res, 200, { now, channels: [...library.channels].sort((a,b) => a.number - b.number).map(c => ({ ...c, graphics:brandingPayload(c,schedule(c,library.media,now,16)),slots: schedule(c, library.media, now, 12) })) });
    }
    if (url.pathname === '/api/tune') {
      const c = library.channels.find(c => c.id === url.searchParams.get('channel'));
      if (!c) return json(res, 404, { error: 'Unknown channel.' });
      const now = Date.now() / 1000;
      return json(res, 200, { now, channel: {...c,graphics:brandingPayload(c,schedule(c,library.media,now,16))}, current: schedule(c, library.media, now, 1)[0] || null });
    }
    if (url.pathname.startsWith('/media/@sources/')) {
      const match = /^\/media\/@sources\/([a-f0-9-]{36})\/(.+)$/.exec(url.pathname);
      const source = match && sources.find(s => s.id === match[1]);
      if (!source) return json(res, 404, { error: 'Video folder is not connected.' });
      return await serveFile(req, res, source.path, decodeURIComponent(match[2]));
    }
    if (url.pathname.startsWith('/media/')) return await serveFile(req, res, mediaRoot, decodeURIComponent(url.pathname.slice(7)));
    return await serveFile(req, res, path.join(root, 'public'), url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname.slice(1)));
  } catch (error) {
    if(req.url==='/api/playback')console.error('PLAYBACK ERROR:',error.message);
    if (res.headersSent) return res.destroy();
    json(res, error.status || (error.code === 'ENOENT' ? 404 : 400), { error: error.code === 'ENOENT' ? 'File not found.' : error.message });
  }
});
server.listen(port, '0.0.0.0', async () => {
  const actualPort = server.address().port;
  if(process.env.REMOTE_ACCESS_PORT!=='0'&&port!==0)try{remoteAccess=await createRemoteAccess({dataDir:path.dirname(libraryPath),upstreamPort:actualPort,port:Number(process.env.REMOTE_ACCESS_PORT)||8790,getLibrary:()=>library,decorateProgress:value=>watchProgress.decorate(value)});await remoteAccess.listen();}catch(error){console.error('Remote access unavailable:',error.message);}
  identity=discoveryIdentity(identityId,actualPort);
  if(port!==0&&process.env.SERVER_DISCOVERY!=='0')try{discovery=await startDiscovery(identity,{onError:error=>console.error('Server discovery:',error.message)});}catch(error){console.error('Server discovery unavailable:',error.message);}
  try {await control.register(actualPort);}catch(error){console.error('Tray control unavailable:',error.message);}
  console.log(`HOME CABLE: http://localhost:${actualPort}`);
  for (const addresses of Object.values(networkInterfaces())) for (const address of addresses || []) if (address.family === 'IPv4' && !address.internal) console.log(`Roku server address: http://${address.address}:${actualPort}`);
  console.log(`Media folder: ${mediaRoot}\nTrusted home network only; do not forward this port to the internet.`);
  if (process.env.AUTO_IMPORT !== '0') {
    importer.start();
    const scanInterval = Math.max(100, Number(process.env.SCAN_INTERVAL_MS) || 60000);
    setInterval(() => { if (importer.getState().status !== 'running') importer.start(); }, scanInterval).unref();
  }
});
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>{void shutdown();});
