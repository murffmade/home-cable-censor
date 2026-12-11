import { compileBroadcast, broadcastEntries, broadcastSlots } from '../public/broadcast.js';
import { validFolder } from './channel-folders.js';
import { safeUrl } from './media-details.js';
import { supportedFormats } from './video-formats.js';
import {validateBranding} from '../public/channel-branding.js';
import {weatherSlots} from '../public/weather-channel.js';
import {validatePromos} from '../public/auto-promos.js';

export function validateLibrary(data) {
  const fail = message => { throw new Error(message); };
  if (!data || !Array.isArray(data.media) || !Array.isArray(data.channels)) fail('Expected media and channels arrays.');
  if (data.media.length > 10000 || data.channels.length > 100) fail('Library is too large.');
  if (data.excludedUrls !== undefined && (!Array.isArray(data.excludedUrls) || data.excludedUrls.length > 20000 || data.excludedUrls.some(url => typeof url !== 'string'))) fail('Invalid removed-tape list.');
  const ids = new Set();
  const privateIds=new Set(data.media.filter(m=>m?.private===true).map(m=>m.id));
  for (const item of data.media) {
    if (!item || typeof item.id !== 'string' || !item.id || ids.has(item.id)) fail('Media IDs must be unique.');
    ids.add(item.id);
    if(item.private!==undefined&&typeof item.private!=='boolean')fail('Invalid private content setting.');
    if (typeof item.title !== 'string' || !item.title.trim()) fail('Every media item needs a title.');
    if (!['program', 'commercial', 'bumper'].includes(item.kind)) fail('Unknown media kind.');
    if (!Number.isFinite(item.duration) || item.duration <= 0 || item.duration > 86400) fail('Duration must be between 0 and 86400 seconds.');
    if (typeof item.url !== 'string' || !(item.url.startsWith('/media/') || /^https?:\/\//i.test(item.url))) fail('Use a /media/ path or HTTP video URL.');
    if (!supportedFormats.includes(item.format)) fail('Unsupported video container.');
    if (item.sourceParts !== undefined && (!Array.isArray(item.sourceParts) || !item.sourceParts.length || item.sourceParts.length>99 || item.sourceParts.some(url=>typeof url!=='string'||!url.startsWith('/media/')))) fail('Invalid DVD title parts.');
    if (item.year !== undefined && item.year !== null && (!Number.isInteger(item.year) || item.year < 1800 || item.year > 2100)) fail('Invalid movie year.');
    for (const [field, max] of Object.entries({ description: 10000, contentRating: 100, posterUrl: 2000 })) if (item[field] !== undefined && (typeof item[field] !== 'string' || item[field].length > max)) fail(`Invalid movie ${field}.`);
    for(const [field,max] of Object.entries({seriesKey:300,seriesTitle:300,seriesDescription:10000,seriesPosterUrl:2000,seriesProviderId:30,episodeTitle:300,episodeDescription:10000,episodeThumbnailUrl:2000,episodeAirDate:100}))if(item[field]!==undefined&&(typeof item[field]!=='string'||item[field].length>max))fail('Invalid TV metadata '+field+'.');
    for(const field of ['seriesPosterUrl','episodeThumbnailUrl'])if(item[field]&&!safeUrl(item[field]))fail('Invalid TV artwork URL.');
    for(const [field,max] of [['seasonNumber',99],['episodeNumber',999]])if(item[field]!==undefined&&(!Number.isInteger(item[field])||item[field]<0||item[field]>max))fail('Invalid TV season or episode number.');
    if (item.posterUrl && !safeUrl(item.posterUrl)) fail('Invalid poster URL.');
    for (const field of ['genres', 'directors', 'cast']) if (item[field] !== undefined && (!Array.isArray(item[field]) || item[field].length > 50 || item[field].some(value => typeof value !== 'string' || value.length > 200))) fail(`Invalid movie ${field}.`);
    if (item.lockedFields !== undefined && (!Array.isArray(item.lockedFields) || item.lockedFields.length > 20 || item.lockedFields.some(field => typeof field !== 'string'))) fail('Invalid movie overrides.');
    if (item.subtitleTracks !== undefined) {
      if (!Array.isArray(item.subtitleTracks) || item.subtitleTracks.length > 100) fail('Too many subtitle tracks.');
      for (const track of item.subtitleTracks) {
        if (!track || !/^[a-f0-9]{20}$/.test(track.id) || !['sidecar', 'embedded', 'upload'].includes(track.kind) || typeof track.label !== 'string' || track.label.length > 300 || typeof track.language !== 'string' || track.language.length > 20) fail('Invalid subtitle track.');
        const prefix = `/api/media/${encodeURIComponent(item.id)}/subtitles/${track.id}`;
        if (track.webUrl !== prefix + '.vtt' || track.rokuUrl !== prefix + '.srt') fail('Invalid subtitle URL.');
        if (track.kind === 'sidecar' && (typeof track.sourceUrl !== 'string' || !track.sourceUrl.startsWith('/media/'))) fail('Invalid local subtitle path.');
        if (track.kind === 'embedded' && (!Number.isInteger(track.streamIndex) || track.streamIndex < 0 || track.streamIndex > 512)) fail('Invalid embedded subtitle stream.');
        if (track.kind === 'upload' && !/^[a-f0-9-]{36}$/.test(track.storageId)) fail('Invalid uploaded subtitle.');
      }
    }
  }
  const channels = new Set();
  for (const c of data.channels) {
    if (!c || typeof c.id !== 'string' || !c.id || channels.has(c.id)) fail('Channel IDs must be unique.');
    channels.add(c.id);
    if(c.type!==undefined&&!['weather'].includes(c.type))fail('Unknown channel type.');
    if(c.type==='weather'&&(!c.weather||!/^\d{5}$/.test(c.weather.zip)||typeof c.weather.location!=='string'||!c.weather.location||c.weather.location.length>200||!Number.isFinite(c.weather.latitude)||c.weather.latitude<-90||c.weather.latitude>90||!Number.isFinite(c.weather.longitude)||c.weather.longitude<-180||c.weather.longitude>180))fail('Choose a valid location for the weather channel.');
    if(c.type==='weather'&&(c.weather.musicEnabled!==undefined&&typeof c.weather.musicEnabled!=='boolean'||c.weather.musicVolume!==undefined&&(!Number.isFinite(c.weather.musicVolume)||c.weather.musicVolume<0||c.weather.musicVolume>50)))fail('Weather music volume must be between 0 and 50 percent.');
    if(c.type==='weather'&&c.weather.refreshMinutes!==undefined&&![15,60,1440].includes(c.weather.refreshMinutes))fail('Choose weather updates every 15 minutes, 60 minutes, or 24 hours.');
    if(c.branding!==undefined)validateBranding(c.branding);
    if(c.mature!==undefined&&typeof c.mature!=='boolean')fail('Mature channel must be on or off.');
    if(c.adult!==undefined&&typeof c.adult!=='boolean')fail('Hidden channel must be on or off.');
    if(c.adult!==true&&c.playlist?.some(id=>privateIds.has(id)))fail('Private content can only belong to Hidden channels. Remove private content before making this channel visible.');
    if(c.autoPromos!==undefined)validatePromos(c.autoPromos);
    if (typeof c.name !== 'string' || !c.name.trim() || !Number.isInteger(c.number) || c.number < 1 || c.number > 999) fail('Channels need a name and number (1–999).');
    if (!Number.isFinite(c.epoch) || c.epoch < 0) fail('Channel needs a valid clock start.');
    if (!Array.isArray(c.playlist) || c.playlist.length > 10000 || c.playlist.some(id => !ids.has(id))) fail('Playlist contains missing media.');
    if (c.autoBreaks !== undefined) {
      const settings = c.autoBreaks;
      if (!settings || typeof settings !== 'object' || Array.isArray(settings) || typeof settings.enabled !== 'boolean' || !Number.isInteger(settings.commercialCount) || settings.commercialCount < 0 || settings.commercialCount > 6 || !['none','before','after','both'].includes(settings.bumperPlacement)) fail('Invalid automatic break settings. Choose 0–6 commercials and a bumper position.');
      for (const field of ['commercialIds','bumperIds']) if (settings[field] != null && (!Array.isArray(settings[field]) || settings[field].length > 10000 || settings[field].some(id => typeof id !== 'string' || !id || id.length > 300) || new Set(settings[field]).size !== settings[field].length)) fail('Invalid automatic break clip selection.');
    }
    if(c.seriesSchedules!==undefined){
      if(!Array.isArray(c.seriesSchedules)||c.seriesSchedules.length>30)fail('A channel can schedule up to 30 series.');
      const ruleIds=new Set(),keys=new Set();
      for(const rule of c.seriesSchedules){
        if(!rule||typeof rule.id!=='string'||!rule.id||rule.id.length>100||ruleIds.has(rule.id)||typeof rule.seriesKey!=='string'||!rule.seriesKey||rule.seriesKey.length>300||keys.has(rule.seriesKey)||typeof rule.name!=='string'||!rule.name.trim()||rule.name.length>200)fail('Invalid or duplicate TV series schedule.');
        ruleIds.add(rule.id);keys.add(rule.seriesKey);
        if(!['weekly','rotation'].includes(rule.mode)||!['sequence','shuffle'].includes(rule.order)||!Number.isInteger(rule.episodesPerBlock)||rule.episodesPerBlock<1||rule.episodesPerBlock>4)fail('Choose a valid series schedule and 1–4 episodes per run.');
        if(rule.seasons!==null&&(!Array.isArray(rule.seasons)||!rule.seasons.length||rule.seasons.length>100||rule.seasons.some(s=>!Number.isInteger(s)||s<0||s>99)||new Set(rule.seasons).size!==rule.seasons.length))fail('Choose all seasons or at least one season.');
        if(rule.mode==='weekly'){
          if(!Array.isArray(rule.days)||!rule.days.length||rule.days.length>7||rule.days.some(d=>!Number.isInteger(d)||d<0||d>6)||new Set(rule.days).size!==rule.days.length||!/^([01]\d|2[0-3]):[0-5]\d$/.test(rule.time)||!/^\d{4}-\d{2}-\d{2}$/.test(rule.startDate)||!Number.isFinite(Date.parse(rule.startDate+'T00:00:00Z'))||new Date(rule.startDate+'T00:00:00Z').toISOString().slice(0,10)!==rule.startDate)fail('Choose valid days, a start date, and a broadcast time.');
          if(typeof rule.timeZone!=='string'||rule.timeZone.length>100)fail('Choose a valid broadcast time zone.');
          try{new Intl.DateTimeFormat('en',{timeZone:rule.timeZone});}catch{fail('Choose a valid broadcast time zone.');}
        }
      }
    }
    if (c.folderLinks !== undefined && (!Array.isArray(c.folderLinks) || c.folderLinks.length > 100 || c.folderLinks.some(link => !link || typeof link.sourceId !== 'string' || !validFolder(link.folder)))) fail('Invalid linked channel folders.');
    if (c.folderExcludedIds !== undefined && (!Array.isArray(c.folderExcludedIds) || c.folderExcludedIds.length > 20000 || c.folderExcludedIds.some(id => typeof id !== 'string'))) fail('Invalid removed channel tapes.');
  }
  if (new Set(data.channels.map(c => c.number)).size !== data.channels.length) fail('Channel numbers must be unique.');
  return data;
}

// A deterministic repeating schedule. No background player is needed when nobody is watching.
export function schedule(channel, media, at = Date.now() / 1000, count = 8) {
  if(channel.type==='weather')return weatherSlots(channel,at,count);
  return broadcastSlots(channel, media, at, count);
}

// The EPG covers a time interval, rather than a fixed number of tapes. Short
// commercials must not leave the rest of the timeline blank.
export function guideWindow(channel, media, start, end) {
  if(channel.type==='weather')return weatherSlots(channel,start,Math.ceil((end-start)/120)+1).filter(s=>s.start<end);
  const model = compileBroadcast(channel, media), listings = [];
  for (const value of broadcastEntries(model, start, channel.epoch)) {
    if (value.start >= end || listings.length >= 2000) break;
    const item = value.item;
    listings.push({ id: item.id, title: item.title, kind: item.kind, start: value.start, end: value.end,
      duration: item.duration, year: item.year, description: item.description || '', genres: item.genres || [],
      contentRating: item.contentRating || '', posterUrl: item.posterUrl || '', hasSubtitles: !!item.subtitleTracks?.length,
      ...(!value.entry.item||value.entry.promo ? { automaticBreak: true } : {}) });
  }
  const position = listings.at(-1)?.end;
  if (position !== undefined && position < end) listings.push({ id: '', title: 'More programming', kind: 'continuation', start: position, end, duration: end - position });
  return listings;
}
