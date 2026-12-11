import {channelTapeIds} from '../public/library-series.js';
import {parsePromoId} from '../public/auto-promos.js';
import {schedule} from './schedule.js';
const cache=new WeakMap();
export function viewerCatalog(library){
 if(cache.has(library))return cache.get(library);
 const restricted=c=>c.mature===true||c.adult===true||c.hidden===true;
 const blocked=new Set(library.channels.filter(restricted).flatMap(c=>[...channelTapeIds(c,library.media)]));
 const blockedUrls=new Set(library.media.filter(m=>m.private||m.mature||m.adult||blocked.has(m.id)).map(m=>m.url));
 const allowed=new Set(library.channels.filter(c=>!restricted(c)).flatMap(c=>[...channelTapeIds(c,library.media)]));
 const media=library.media.filter(m=>!m.private&&!m.mature&&!m.adult&&!blocked.has(m.id)&&!blockedUrls.has(m.url)&&(allowed.has(m.id)||m.kind!=='program'));
 const ids=new Set(media.map(m=>m.id));
 const channels=library.channels.filter(c=>!restricted(c)).map(c=>({id:c.id,name:c.name,number:c.number,type:c.type,weather:c.weather,epoch:c.epoch,playlist:c.playlist.filter(id=>ids.has(id)),seriesSchedules:c.seriesSchedules||[]}));
 const result={revision:library.revision,media,channels};cache.set(library,result);return result;
}
export function viewerItemAllowed(catalog,id){const promo=parsePromoId(id);if(promo)return catalog.channels.some(c=>c.id===promo.channelId)&&(!promo.targetId||catalog.media.some(m=>m.id===promo.targetId));return catalog.media.some(m=>m.id===id)||catalog.channels.some(c=>c.type==='weather'&&id==='weather:'+c.id);}
export function viewerSlots(library,channelId,at,count=12){
 const catalog=viewerCatalog(library),channel=library.channels.find(c=>c.id===channelId);
 if(!channel||!catalog.channels.some(c=>c.id===channelId))return [];
 return schedule(channel,library.media,at,count).map(slot=>viewerItemAllowed(catalog,slot.id)?slot:{id:'unavailable',title:'Not available for this account',start:slot.start,end:slot.end,duration:slot.duration,offset:slot.offset});
}
