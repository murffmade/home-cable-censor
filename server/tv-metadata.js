import {episodeInfo} from '../public/tv-series.js';
import {safeUrl} from './media-details.js';
export function seriesQuery(name,item={}){
  const year=/(?:\s|\()((?:19|20)\d{2})\)?$/.exec(name);
  let title=year?name.slice(0,year.index).trim():name;
  title=title.replace(/\bStar Trek TNG\b/i,'Star Trek The Next Generation');
  let releaseYear=year?Number(year[1]):undefined;
  if(!releaseYear){
    try{
      const folders=decodeURIComponent(item.url||'').split('/').slice(0,-1).reverse();
      const normalize=value=>value.toLowerCase().replace(/[^a-z0-9]/g,'');
      for(const folder of folders){
        const found=/\b((?:19|20)\d{2})\b/.exec(folder);
        if(found&&normalize(folder.slice(0,found.index)).startsWith(normalize(title))){releaseYear=Number(found[1]);break;}
      }
    }catch{/* A malformed URL cannot supply a reliable year. */}
  }
  return {title,year:releaseYear};
}
export function episodePatch(meta,item){
  const info=episodeInfo(item);if(!info)throw Error('This tape has no season and episode number.');
  let episode=meta.videos?.find(v=>Number(v.season)===info.season&&Number(v.episode??v.number)===info.episode);
  // These UK Christmas episodes are also distributed as episode 9 of each season.
  // Keep the tape's season numbering for ordering and schedules; only translate the lookup.
  if(!episode&&(meta.id||meta.imdb_id)==='tt1606375'&&info.episode===9&&/christmas[ ._-]*special/i.test(item.originalFilename||'')){
    const special={2:2,3:3,4:5,5:6}[info.season];
    if(special)episode=meta.videos?.find(v=>Number(v.season)===0&&Number(v.episode??v.number)===special);
  }
  const episodeName=episode?.name||episode?.title;
  const released=episode?.released||episode?.firstAired;
  const patch={seriesKey:info.key,seriesTitle:meta.name,seriesDescription:String(meta.description||'').slice(0,10000),seriesPosterUrl:safeUrl(meta.poster)?meta.poster:'',seriesProviderId:meta.id||meta.imdb_id,seasonNumber:info.season,episodeNumber:info.episode,
    posterUrl:safeUrl(meta.poster)?meta.poster:'',genres:Array.isArray(meta.genres)?meta.genres:[],cast:Array.isArray(meta.cast)?meta.cast.slice(0,20):[],metadataSource:'cinemeta-series',metadataType:'series',metadataUrl:`https://www.imdb.com/title/${meta.id||meta.imdb_id}/`,metadataStatus:episodeName?'matched':'episode-needs-match',onlineCheckedAt:Date.now(),seriesMetadataVersion:1};
  if(episodeName){
    patch.episodeTitle=String(episodeName).slice(0,300);
    patch.title=`${meta.name} — S${String(info.season).padStart(2,'0')}E${String(info.episode).padStart(2,'0')} — ${episodeName}`.slice(0,300);
    patch.titleSource='cinemeta-series';patch.description=String(episode.overview||episode.description||'').slice(0,10000);
    patch.episodeDescription=patch.description;
    if(released&&Number.isFinite(Date.parse(released))){patch.episodeAirDate=new Date(released).toISOString();patch.year=new Date(released).getUTCFullYear();}
    if(safeUrl(episode.thumbnail))patch.episodeThumbnailUrl=episode.thumbnail;
  }
  return patch;
}
