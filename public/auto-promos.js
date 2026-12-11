import {episodeInfo} from './tv-series.js';
export const promoDuration=12;
export function promoDisplayTitle(item){
  if(item.titleSource==='manual'||!/robotech/i.test(item.originalFilename||item.title))return item.title;
  return item.title.replace(/^(?:CO\s+)?\d+\s+(?=Robotech\b)/i,'').replace(/\s+[a-f0-9]{8}$/i,'').replace(/\s+-\s+/,' — ');
}
export function promoTitle(item){
  if(item.seriesTitle)return item.seriesTitle;
  const episode=episodeInfo(item);if(episode)return episode.name;
  if(/robotech/i.test(item.originalFilename||item.title))return 'Robotech';
  const numbered=/^(.+?)\s+E\d{1,3}\b/i.exec(item.title);if(numbered)return numbered[1].trim();
  return item.title;
}
export function promoId(channelId,targetId=''){return `promo:${encodeURIComponent(channelId)}:${encodeURIComponent(targetId)}`;}
export function parsePromoId(id){
  const match=typeof id==='string'&&/^promo:([^:]+):(.*)$/.exec(id);if(!match)return null;
  try{return{channelId:decodeURIComponent(match[1]),targetId:decodeURIComponent(match[2])};}catch{return null;}
}
export function promoItem(channel,target){
  return{id:promoId(channel.id,target?.id),title:target?`Up next · ${promoTitle(target)}`:`${channel.name} · Station break`,kind:'bumper',duration:promoDuration,format:'mp4',url:'',generatedPromo:true,promoChannelId:channel.id,promoTargetId:target?.id||'',description:target?`Coming up next on ${channel.name}: ${target.title}`:`You're watching ${channel.name}.`};
}
export function validatePromos(value){
  if(!value||typeof value!=='object'||Array.isArray(value)||typeof value.enabled!=='boolean')throw Error('Invalid automatic promo settings.');
  if(typeof value.voiceId!=='string'||! /^[a-zA-Z0-9]{10,50}$/.test(value.voiceId)||typeof value.voiceName!=='string'||!value.voiceName.trim()||value.voiceName.length>150)throw Error('Choose a valid ElevenLabs narrator.');
  if(value.voiceSettings!==undefined){
    for(const [key,min,max]of [['stability',0,1],['similarity_boost',0,1],['style',0,1],['speed',.7,1.2]])if(value.voiceSettings[key]!==undefined&&(!Number.isFinite(value.voiceSettings[key])||value.voiceSettings[key]<min||value.voiceSettings[key]>max))throw Error('Invalid narrator delivery setting.');
  }
  return value;
}
