import path from 'node:path';
import {readdir,realpath,stat} from 'node:fs/promises';
const inside=(root,target)=>{const relative=path.relative(root,target);return !relative||relative!=='..'&&!relative.startsWith('..'+path.sep)&&!path.isAbsolute(relative);};
export async function browseFolders(requested='',{privateRoots=[],allowPrivate=false}={}){
 const allowed=target=>allowPrivate||!privateRoots.some(root=>inside(root,target));
 if(!requested){
  const candidates=process.platform==='win32'?Array.from({length:26},(_,i)=>String.fromCharCode(65+i)+':\\'):[path.parse(process.cwd()).root];
  const folders=(await Promise.all(candidates.map(async target=>{try{if(allowed(target)&&(await stat(target)).isDirectory())return {name:target,path:target};}catch{}return null;}))).filter(Boolean);
  return {path:'',parent:null,folders};
 }
 if(!path.isAbsolute(requested))throw Error('Enter a full folder path.');
 const current=await realpath(requested);
 if(!allowed(current))throw Error('Private folders are available only from a Hidden channel.');
 const entries=await readdir(current,{withFileTypes:true}),folders=[];
 for(const entry of entries){
  if(!entry.isDirectory()||['$RECYCLE.BIN','System Volume Information'].includes(entry.name))continue;
  const target=path.join(current,entry.name);if(allowed(target))folders.push({name:entry.name,path:target});
 }
 folders.sort((a,b)=>a.name.localeCompare(b.name,undefined,{numeric:true,sensitivity:'base'}));
 return {path:current,parent:path.dirname(current)===current?'':path.dirname(current),folders};
}
