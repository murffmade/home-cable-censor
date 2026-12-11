import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,rm,realpath} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {browseFolders} from '../server/folder-browser.js';
test('folder browser lists directories and keeps private roots out of shared channels',async()=>{
 const root=await mkdtemp(path.join(os.tmpdir(),'home-cable-folders-'));
 try{
  await Promise.all(['Season 10','Season 2','Private'].map(name=>mkdir(path.join(root,name))));
  await writeFile(path.join(root,'movie.mp4'),'fixture');
  const privateRoot=path.join(root,'Private');
  const shared=await browseFolders(root,{privateRoots:[privateRoot]});
  assert.deepEqual(shared.folders.map(f=>f.name),['Season 2','Season 10']);
  assert.equal(shared.path,await realpath(root));
  assert.equal(shared.parent,path.dirname(shared.path));
  await assert.rejects(browseFolders(privateRoot,{privateRoots:[privateRoot]}),/Private folders/);
  const hidden=await browseFolders(root,{privateRoots:[privateRoot],allowPrivate:true});
  assert.ok(hidden.folders.some(f=>f.name==='Private'));
  await assert.rejects(browseFolders('relative/path'),/full folder path/);
 }finally{await rm(root,{recursive:true,force:true});}
});
