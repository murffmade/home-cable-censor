const natural=new Intl.Collator('en',{numeric:true,sensitivity:'base'});
const tidy=text=>text.replace(/[._]/g,' ').replace(/\[[^\]]*\]/g,' ').replace(/\s+/g,' ').replace(/^[\s-]+|[\s-]+$/g,'').trim();
export const seriesKey=name=>tidy(name).toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
export function episodeInfo(item){
  if(item.kind!=='program')return null;
  for(const raw of [item.originalFilename,item.title,(()=>{try{return decodeURIComponent(item.url).split('/').at(-1);}catch{return '';}})()].filter(Boolean)){
    const match=/(?:^|[\s._-])s(\d{1,2})[\s._-]*e(\d{1,3})(?:[\s._-]*e?(\d{2,3}))?/i.exec(raw)||/(?:^|[\s._-])(\d{1,2})x(\d{1,3})\b/i.exec(raw);
    if(!match)continue;
    const rawName=tidy(raw.slice(0,match.index));if(!rawName)continue;
    return {name:item.seriesTitle||rawName,key:item.seriesKey||seriesKey(rawName),season:Number(match[1]),episode:Number(match[2])};
  }
  return null;
}
const seriesCache=new WeakMap();
export function televisionSeries(media){
  if(seriesCache.has(media))return seriesCache.get(media);
  const groups=new Map();
  for(const item of media){const info=episodeInfo(item);if(!info)continue;
    if(!groups.has(info.key))groups.set(info.key,{key:info.key,name:info.name,episodes:[],seasons:[],posterUrl:item.seriesPosterUrl||item.posterUrl||'',description:item.seriesDescription||''});
    if(item.seriesPosterUrl)groups.get(info.key).posterUrl=item.seriesPosterUrl;
    if(item.seriesDescription)groups.get(info.key).description=item.seriesDescription;
    if(item.seriesTitle)groups.get(info.key).name=item.seriesTitle;
    groups.get(info.key).episodes.push({item,...info});
  }
  const result=[...groups.values()].sort((a,b)=>natural.compare(a.name,b.name));
  for(const group of result){group.episodes.sort((a,b)=>a.season-b.season||a.episode-b.episode||natural.compare(a.item.originalFilename||a.item.title,b.item.originalFilename||b.item.title)||a.item.id.localeCompare(b.item.id));group.seasons=[...new Set(group.episodes.map(e=>e.season))];}
  seriesCache.set(media,result);return result;
}
export function seriesEpisodes(rule,media){
  let episodes=televisionSeries(media).find(s=>s.key===rule.seriesKey)?.episodes.filter(e=>rule.seasons==null||rule.seasons.includes(e.season)).map(e=>e.item)||[];
  if(rule.order==='shuffle')episodes=[...episodes].sort((a,b)=>hash(rule.id+a.id)-hash(rule.id+b.id)||a.id.localeCompare(b.id));
  return episodes;
}
function hash(text){let value=2166136261;for(const ch of text)value=Math.imul(value^ch.charCodeAt(0),16777619);return value>>>0;}
