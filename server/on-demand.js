import {episodeInfo,televisionSeries,seriesEpisodes} from '../public/tv-series.js';
import {channelMedia} from '../public/content-visibility.js';
export function onDemandChannelMedia(library,channelId){
 const channel=library.channels.find(c=>c.id===channelId);if(!channel)return null;
 const media=channelMedia(channel,library.media),ids=new Set([...(channel.playlist||[]),...(channel.seriesSchedules||[]).flatMap(rule=>seriesEpisodes(rule,media).map(item=>item.id))]);
 return media.filter(item=>item.kind==='program'&&ids.has(item.id));
}
export function onDemandChannel(library,channelId){
 const media=onDemandChannelMedia(library,channelId);if(!media)return null;
 const seen=new Set(),items=[];
 for(const item of media){const episode=episodeInfo(item),key=episode?'series:'+episode.key:'movie:'+item.id;if(seen.has(key))continue;seen.add(key);
 items.push({...card(item),title:episode?episode.name:item.title,type:episode?'series':'movie'});}
 items.sort((a,b)=>a.title.localeCompare(b.title,undefined,{numeric:true,sensitivity:'base'}));
 return {channelId,items};
}
const card=item=>({id:item.id,title:item.title,description:item.description||'',posterUrl:item.seriesPosterUrl||item.posterUrl||'',duration:item.duration,year:item.year,subtitleTracks:item.subtitleTracks||[]});
export function onDemandDetails(media,id){
  const item=media.find(m=>m.id===id&&m.kind==='program');if(!item)return null;
  media=media.filter(m=>(m.private===true)===(item.private===true));
  const episode=episodeInfo(item);
  if(!episode)return {requestedId:id,type:'movie',title:item.title,description:item.description||'',posterUrl:item.posterUrl||'',item:card(item)};
  const series=televisionSeries(media).find(s=>s.key===episode.key);
  return {requestedId:id,type:'series',title:series.name,description:series.description,posterUrl:series.posterUrl,currentId:id,currentSeason:episode.season,seasons:series.seasons.map(number=>({number,title:number===0?'Specials':`Season ${number}`,episodes:series.episodes.filter(e=>e.season===number).map(e=>({...card(e.item),episode:e.episode}))}))};
}
