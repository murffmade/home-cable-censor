import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,rm} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {resolveChannelFolder} from '../server/connect-folder.js';
import {appendFolder} from '../server/channel-folders.js';
test('connecting retries reuse roots, nested folders link before import, and private folders stay isolated',async()=>{
 const root=await mkdtemp(path.join(os.tmpdir(),'channel-connect-'));
 try{
  const shared=path.join(root,'shared'),nested=path.join(shared,'new'),privateRoot=path.join(root,'private');
  await mkdir(nested,{recursive:true});await mkdir(privateRoot);
  const sources=[{id:'shared',name:'Shared',path:shared},{id:'private',name:'Private',path:privateRoot,private:true}];
  assert.equal((await resolveChannelFolder({path:shared},sources)).created,false);
  const resolved=await resolveChannelFolder({path:nested},sources);
  assert.equal(resolved.source.id,'shared');assert.equal(resolved.folder,'new');
  const library={media:[],channels:[{id:'channel',playlist:[],epoch:0}]};
  const result=appendFolder(library,'channel',sources,{sourceId:'shared',folder:'new'},{allowEmpty:true});
  assert.equal(result.library.channels[0].folderLinks.length,1);
  assert.equal(appendFolder(result.library,'channel',sources,{sourceId:'shared',folder:'new'},{allowEmpty:true}).changed,false);
  await assert.rejects(resolveChannelFolder({path:privateRoot},sources),/Private folders/);
  await assert.rejects(resolveChannelFolder({path:nested},sources,true),/Private folders/);
  await assert.rejects(resolveChannelFolder({path:path.join(root,'missing')},sources),/Cannot read/);
 }finally{await rm(root,{recursive:true,force:true});}
});
