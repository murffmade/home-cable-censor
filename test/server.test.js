import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, readFile, rm, mkdir, rename } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { once } from 'node:events';

test('LAN server persists edits, serves ranges, rejects unsafe paths, and exposes the clock', async t => {
  const dir = await mkdtemp(path.join(tmpdir(),'home-cable-test-'));
  const libraryPath = path.join(dir,'catalog.json');
  await writeFile(path.join(dir,'tape.mp4'),'0123456789');
  const child = spawn(process.execPath,['server/index.js'],{env:{...process.env,MEDIA_ENRICHMENT:'0',PORT:'0',MEDIA_DIR:dir,LIBRARY_FILE:libraryPath},stdio:['ignore','pipe','pipe']});
  t.after(async()=>{const exited=once(child,'exit');child.kill();await exited;await rm(dir,{recursive:true,force:true});});
  const base = await new Promise((resolve,reject)=>{
    let output=''; const timeout=setTimeout(()=>reject(Error('Server startup timed out')),10000);
    child.stdout.on('data',chunk=>{output+=chunk;const match=/HOME CABLE: (http:\/\/localhost:\d+)/.exec(output);if(match){clearTimeout(timeout);resolve(match[1]);}});
    child.on('error',reject); child.stderr.on('data',chunk=>{clearTimeout(timeout);reject(Error(String(chunk)));});
  });
  let response=await fetch(base+'/'); assert.equal(response.status,200); assert.match(await response.text(),/HOME/);
  const library={revision:0,media:[{id:'tape',title:'Test',kind:'program',duration:10,url:'/media/tape.mp4',format:'mp4'}],channels:[{id:'one',number:2,name:'One',epoch:0,playlist:['tape']}]};
  response=await fetch(base+'/api/library',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(library)});assert.equal(response.status,200);
  assert.deepEqual(JSON.parse(await readFile(libraryPath,'utf8')),{...library,revision:1,excludedUrls:[]});
  const gif='data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
  response=await fetch(base+'/api/channels/one/logo',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({image:gif})});assert.equal(response.status,200);const logo=await response.json();assert.match(logo.url,/\.gif$/);
  for(const [extension,type] of [['gif','image/gif'],['png','image/png'],['webp','image/webp']]){response=await fetch(base+logo.url.replace(/\.gif$/,'.'+extension));assert.equal(response.status,200);assert.equal(response.headers.get('content-type'),type);assert.ok((await response.arrayBuffer()).byteLength>0);}
  response=await fetch(base+'/api/tune?channel=one');const tune=await response.json();assert.equal(tune.current.id,'tape');assert.ok(tune.current.offset>=0&&tune.current.offset<10);
  response=await fetch(base+'/media/tape.mp4',{headers:{Range:'bytes=2-5'}});assert.equal(response.status,206);assert.equal(response.headers.get('content-range'),'bytes 2-5/10');assert.equal(await response.text(),'2345');
  response=await fetch(base+'/media/tape.mp4',{headers:{Range:'bytes=-3'}});assert.equal(await response.text(),'789');
  response=await fetch(base+'/media/tape.mp4',{headers:{Range:'bytes=99-'}});assert.equal(response.status,416);
  response=await fetch(base+'/media/..%5cpackage.json');assert.notEqual(response.status,200);
  response=await fetch(base+'/api/library',{method:'PUT',headers:{'Content-Type':'application/json',Origin:'http://untrusted.example'},body:JSON.stringify(library)});assert.equal(response.status,403);
  response=await fetch(base+'/api/library',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({...library,media:[]})});assert.equal(response.status,400);
  response=await fetch(base+'/api/files');assert.deepEqual((await response.json()).files.map(f=>f.name),['tape.mp4']);
  const guideStart=Math.floor(Date.now()/1000/1800)*1800;
  response=await fetch(base+`/api/guide?grid=1&start=${guideStart}`); assert.equal(response.status,200);
  const grid=await response.json(); assert.equal(grid.windowStart,guideStart); assert.equal(grid.windowEnd,guideStart+5400);
  assert.ok(grid.channels.every(c=>c.type!=='antenna'),'browser guide has no TV-local antenna rows');
  const unsupported=await(await fetch(base+'/api/guide?grid=1&device=roku-tv')).json();assert.ok(unsupported.channels.every(c=>c.type!=='antenna'),'claiming a Roku TV does not enable a tuner on unsupported hardware');
  const antenna=await(await fetch(base+'/api/antenna')).json();assert.equal(antenna.supported,false);
  const rejectedAntenna=await fetch(base+'/api/antenna/tune',{method:'POST',headers:{'Content-Type':'application/json',Origin:base},body:JSON.stringify({itemId:'antenna:6.1',clientId:'roku-test'})});assert.equal(rejectedAntenna.status,403);
  assert.equal(grid.channels[0].slots[0].id,'tape'); assert.ok(grid.channels[0].listings.at(-1).end>=grid.windowEnd);
  response=await fetch(base+`/api/guide?grid=1&start=${guideStart+5400}`);const later=await response.json();
  assert.ok(later.channels[0].listings[0].start>grid.now); assert.ok(later.channels[0].slots[0].start<=later.now);
  response=await fetch(base+'/api/guide?grid=1&start=NaN');assert.equal(response.status,400);
  response=await fetch(base+`/api/guide?grid=1&start=${guideStart+172800}`);assert.equal(response.status,400);
});

test('existing folders stream in place, persist across restarts, and disconnect without deleting files', async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'home-cable-folders-'));
  const original = path.join(dir, 'original'), videos = path.join(dir, 'Existing Videos'), other = path.join(dir, 'Other Videos');
  await Promise.all([mkdir(original), mkdir(videos), mkdir(other)]);
  await mkdir(path.join(videos, 'Season 1'));
  await writeFile(path.join(videos, 'Season 1', 'A #1 & 100%.mp4'), 'abcdefghij');
  await writeFile(path.join(videos, 'playlist.m3u8'), '#EXTM3U\nsegment.ts');
  await writeFile(path.join(videos, 'segment.ts'), 'segment-data');
  await writeFile(path.join(other, 'another.mp4'), 'other-video');
  await writeFile(path.join(dir, 'outside.txt'), 'private');
  let child;
  async function stopServer() {
    if (child && child.exitCode === null) { const exited = once(child, 'exit'); child.kill(); await exited; }
  }
  t.after(async () => { await stopServer(); await rm(dir, { recursive: true, force: true }); });
  async function startServer() {
    child = spawn(process.execPath, ['server/index.js'], { env: { ...process.env, MEDIA_ENRICHMENT: '0', PORT: '0', MEDIA_DIR: original, LIBRARY_FILE: path.join(dir, 'catalog.json') }, stdio: ['ignore', 'pipe', 'pipe'] });
    return await new Promise((resolve, reject) => {
      let output = ''; const timeout = setTimeout(() => reject(Error('Server startup timed out')), 10000);
      child.stdout.on('data', chunk => { output += chunk; const match = /HOME CABLE: (http:\/\/localhost:\d+)/.exec(output); if (match) { clearTimeout(timeout); resolve(match[1]); } });
      child.on('error', reject); child.stderr.on('data', chunk => { clearTimeout(timeout); reject(Error(String(chunk))); });
    });
  }
  let base = await startServer();
  const connect = folder => fetch(base + '/api/sources', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path: folder }) });
  let response = await connect(videos); assert.equal(response.status, 200);
  const source = (await response.json()).find(s => s.id !== 'default');
  response = await connect(other); assert.equal(response.status, 200);
  response = await connect(videos); assert.equal(response.status, 400, 'duplicate folder rejected');
  response = await connect('relative/folder'); assert.equal(response.status, 400);
  response = await connect(path.join(dir, 'missing')); assert.equal(response.status, 400);
  response = await connect(path.join(dir, 'outside.txt')); assert.equal(response.status, 400, 'files are not folders');
  response = await fetch(base + '/api/sources', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'http://elsewhere.example' }, body: JSON.stringify({ path: dir }) }); assert.equal(response.status, 403);
  let scan = await (await fetch(base + '/api/files')).json();
  assert.equal(scan.files.length, 3); assert.deepEqual(scan.warnings, []);
  const tape = scan.files.find(f => f.name.endsWith('.mp4') && f.sourceId === source.id);
  assert.ok(tape.url.includes('%23')); assert.ok(tape.url.includes('%25'));
  response = await fetch(base + tape.url, { headers: { Range: 'bytes=2-5' } }); assert.equal(response.status, 206); assert.equal(await response.text(), 'cdef');
  response = await fetch(new URL('segment.ts', base + scan.files.find(f => f.name === 'playlist.m3u8').url)); assert.equal(await response.text(), 'segment-data');
  response = await fetch(`${base}/media/@sources/${source.id}/..%5coutside.txt`); assert.equal(response.status, process.platform === 'win32' ? 403 : 404, 'Backslash traversal is denied; POSIX treats backslash as a filename character');
  const catalog = { revision: (await (await fetch(base + '/api/library')).json()).revision, media: [{ id: 'tape', title: 'Tape', kind: 'program', duration: 10, url: tape.url, format: 'mp4' }], channels: [] };
  response = await fetch(base + '/api/library', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(catalog) }); assert.equal(response.status, 200);
  response = await fetch(base + '/api/sources/' + source.id, { method: 'DELETE' }); assert.equal(response.status, 409, 'in-use folder is protected');
  await stopServer(); base = await startServer();
  const saved = await (await fetch(base + '/api/sources')).json(); assert.equal(saved.find(s => s.id === source.id).path, videos);
  response = await fetch(base + tape.url); assert.equal(await response.text(), 'abcdefghij', 'stable media URLs survive server restart');
  await rename(other, other + '-offline');
  scan = await (await fetch(base + '/api/files')).json(); assert.equal(scan.files.length, 2); assert.equal(scan.warnings.length, 1, 'offline folder does not hide the other videos');
  response = await fetch(base + '/api/library', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ revision: (await (await fetch(base + '/api/library')).json()).revision, media: [], channels: [] }) }); assert.equal(response.status, 200);
  response = await fetch(base + '/api/sources/' + source.id, { method: 'DELETE' }); assert.equal(response.status, 200);
  response = await fetch(base + tape.url); assert.equal(response.status, 404);
  assert.equal(await readFile(path.join(videos, 'Season 1', 'A #1 & 100%.mp4'), 'utf8'), 'abcdefghij');
});
