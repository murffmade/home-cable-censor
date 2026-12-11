import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createLoadingEffect} from '../public/loading-effect.js';
test('loading effect waits three seconds, cancels quick loads, and keeps one deadline through preparation',()=>{
 const classes=new Set(),pending=new Map();let id=0,delay;
 const element={hidden:false,classList:{add:c=>classes.add(c),remove:c=>classes.delete(c)}};
 const update=createLoadingEffect(element,{setTimer:(fn,ms)=>{delay=ms;pending.set(++id,fn);return id;},clearTimer:i=>pending.delete(i)});
 update(true);assert.equal(delay,3000);assert.equal(classes.size,0);update(true);assert.equal(pending.size,1);
 const stale=pending.get(id);update(false);stale();assert.equal(classes.size,0);assert.equal(pending.size,0);
 update(true);pending.get(id)();assert.ok(classes.has('is-loading'));update(false);assert.equal(classes.size,0);
 update(true);element.hidden=true;pending.get(id)();assert.equal(classes.size,0);
});
