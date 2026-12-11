import path from 'node:path';
import {realpath,readdir} from 'node:fs/promises';
import {newSource} from './sources.js';

// Reuse an existing root (including a parent folder) so retries never duplicate imports.
export async function resolveChannelFolder(input,sources,privateOnly=false){
 if(typeof input.path!=='string'||!path.isAbsolute(input.path.trim()))throw Error('Choose a folder or enter its full path.');
 let target;
 try{target=await realpath(input.path.trim());await readdir(target);}catch{throw Error('Cannot read that folder. Check the path and drive connection.');}
 const matches=sources.flatMap(source=>{
  const relative=path.relative(source.path,target);
  return relative!=='..'&&!relative.startsWith('..'+path.sep)&&!path.isAbsolute(relative)?[{source,relative}]:[];
 }).sort((a,b)=>b.source.path.length-a.source.path.length);
 const match=matches.find(m=>(m.source.private===true)===privateOnly);
 if(match)return {source:match.source,folder:match.relative.split(path.sep).join('/'),created:false};
 if(matches.length)throw Error('Private folders must be separate from shared library folders.');
 const source=await newSource({...input,path:target,private:privateOnly},sources);
 return {source,folder:'',created:true};
}
