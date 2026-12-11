import {readFile,writeFile,rename} from 'node:fs/promises';
import path from 'node:path';
export async function createWatchProgress(dataDir){
 const file=path.join(dataDir,'watch-progress.json');let values={};try{values=JSON.parse(await readFile(file,'utf8'));}catch(e){if(e.code!=='ENOENT')throw e;}let writes=Promise.resolve();
 const get=id=>Number(values[id]?.position)||0;
 return {get,known:id=>Object.hasOwn(values,id),decorate(details){if(!details)return details;const decorate=item=>({...item,resumePosition:get(item.id),resumeKnown:Object.hasOwn(values,item.id)});return details.type==='movie'?{...details,item:decorate(details.item)}:{...details,seasons:details.seasons.map(s=>({...s,episodes:s.episodes.map(decorate)}))};},async set(item,position,completed=false){
  if(!item||item.kind!=='program')throw Error('Program not available.');if(!Number.isFinite(position)||position<0)throw Error('Invalid playback position.');
  values[item.id]={position:completed||position>=item.duration-15?0:Math.min(position,item.duration),updated:Date.now()};
  const snapshot=JSON.stringify(values);const next=writes.catch(()=>{}).then(async()=>{await writeFile(file+'.tmp',snapshot);await rename(file+'.tmp',file);});writes=next;await next;return {itemId:item.id,position:get(item.id)};
 }};
}
