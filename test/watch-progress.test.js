import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import os from 'node:os';import path from 'node:path';
import {createWatchProgress} from '../server/watch-progress.js';
test('resume progress survives restart and decorates movies and episodes without leaking other entries',async t=>{
 const dir=await mkdtemp(path.join(os.tmpdir(),'home-cable-progress-'));t.after(()=>rm(dir,{recursive:true,force:true}));const item={id:'movie',kind:'program',duration:3600};let store=await createWatchProgress(dir);
 await store.set(item,1340);store=await createWatchProgress(dir);assert.equal(store.get('movie'),1340);
 assert.equal(store.decorate({type:'movie',item}).item.resumePosition,1340);
 assert.equal(store.decorate({type:'series',seasons:[{episodes:[item,{id:'other'}]}]}).seasons[0].episodes[1].resumePosition,0);
 await assert.rejects(store.set(item,-5),/Invalid/);await assert.rejects(store.set(item,NaN),/Invalid/);
 await store.set(item,3590);assert.equal(store.get('movie'),0);
 await store.set(item,450);await store.set(item,450,true);assert.equal(store.get('movie'),0);
 await Promise.all([store.set(item,800),store.set({...item,id:'episode'},200)]);store=await createWatchProgress(dir);assert.equal(store.get('movie'),800);assert.equal(store.get('episode'),200);
});
