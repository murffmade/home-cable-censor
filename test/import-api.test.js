import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawn, execFile } from 'node:child_process';
import { once } from 'node:events';
import { promisify } from 'node:util';

test('connecting a folder imports real videos; rescans add only new tapes and respect removals', async t => {
  try { await promisify(execFile)(process.env.FFPROBE_PATH || 'ffprobe', ['-version'], { windowsHide: true }); }
  catch { t.skip('ffprobe is not installed; importer logic is covered separately.'); return; }
  const dir = await mkdtemp(path.join(tmpdir(), 'home-cable-import-api-'));
  const original = path.join(dir, 'original'), videos = path.join(dir, 'videos');
  await mkdir(original); await mkdir(videos); await mkdir(path.join(videos, 'nested'));
  const sample = await readFile(new URL('./fixtures/one-second.mp4', import.meta.url));
  await writeFile(path.join(videos, 'nested', 'first_tape.mp4'), sample);
  await writeFile(path.join(videos, 'broken.mp4'), 'not a video');
  let child;
  const stop = async () => { if (child && child.exitCode === null) { const exited = once(child, 'exit'); child.kill(); await exited; } };
  t.after(async () => { await stop(); await rm(dir, { recursive: true, force: true }); });
  async function start() {
    child = spawn(process.execPath, ['server/index.js'], { env: { ...process.env, MEDIA_ENRICHMENT: '0', PORT: '0', MEDIA_DIR: original, LIBRARY_FILE: path.join(dir, 'catalog.json') }, stdio: ['ignore', 'pipe', 'pipe'] });
    return await new Promise((resolve, reject) => {
      let output = ''; const timer = setTimeout(() => reject(Error('Startup timed out')), 10000);
      child.stdout.on('data', chunk => { output += chunk; const match = /HOME CABLE: (http:\/\/localhost:\d+)/.exec(output); if (match) { clearTimeout(timer); resolve(match[1]); } });
      child.once('error', reject); child.stderr.on('data', chunk => { clearTimeout(timer); reject(Error(String(chunk))); });
    });
  }
  let base = await start();
  async function completed() {
    for (let i = 0; i < 400; i++) {
      const state = await (await fetch(base + '/api/import')).json();
      if (state.status !== 'running') { assert.equal(state.status, 'complete'); return state; }
      await new Promise(resolve => setTimeout(resolve, 25));
    }
    throw Error('Import timed out.');
  }
  let response = await fetch(base + '/api/sources', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path: videos, kind: 'commercial' }) }); assert.equal(response.status, 200);
  const source = (await response.json()).find(s => s.id !== 'default');
  await completed();
  let catalog = await (await fetch(base + '/api/library')).json();
  assert.equal(catalog.media.length, 1); assert.equal(catalog.media[0].title, 'first tape'); assert.equal(catalog.media[0].kind, 'commercial'); assert.ok(Math.abs(catalog.media[0].duration - 1) < 0.05);
  const firstId = catalog.media[0].id;
  const addFolder = (folder = '', channel = 'rewind') => fetch(`${base}/api/channels/${channel}/folder`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sourceId: source.id, folder }) });
  const choices = await (await fetch(base + '/api/channel-folders')).json();
  assert.equal(choices.find(f => f.sourceId === source.id && f.folder === 'nested').count, 1);
  response = await addFolder('nested'); assert.equal(response.status, 200);
  let addition = await response.json(); assert.equal(addition.added, 1); assert.deepEqual(addition.library.channels.find(c => c.id === 'rewind').playlist, [firstId]);
  response = await addFolder('nested'); addition = await response.json(); assert.equal(addition.added, 0); assert.equal(addition.skipped, 1);
  response = await addFolder('', 'missing'); assert.equal(response.status, 404);
  response = await addFolder('../'); assert.equal(response.status, 400);
  response = await fetch(base + '/api/channels/rewind/folder', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'http://elsewhere.example' }, body: JSON.stringify({ sourceId: source.id }) }); assert.equal(response.status, 403);
  await writeFile(path.join(videos, 'new_tape.mp4'), sample);
  response = await fetch(base + '/api/import', { method: 'POST' }); assert.equal(response.status, 202);
  let state = await completed(); assert.equal(state.added, 1); assert.equal(state.failed.length, 1); assert.ok(state.existing >= 1);
  response = await addFolder(); addition = await response.json(); assert.equal(addition.added, 1); assert.equal(addition.skipped, 1);
  response = await addFolder(); addition = await response.json(); assert.equal(addition.added, 0); assert.equal(addition.skipped, 2);
  response = await fetch(base + '/api/library', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(catalog) }); assert.equal(response.status, 409, 'stale edits cannot erase imported tapes');
  catalog = await (await fetch(base + '/api/library')).json(); assert.equal(catalog.media.length, 2);
  catalog.media = catalog.media.filter(m => m.id !== firstId);
  catalog.channels.forEach(c => { c.playlist = c.playlist.filter(id => id !== firstId); });
  response = await fetch(base + '/api/library', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(catalog) }); assert.equal(response.status, 200);
  await fetch(base + '/api/import', { method: 'POST' }); state = await completed(); assert.equal(state.added, 0); assert.equal(state.ignored, 1);
  await stop(); base = await start(); await completed();
  catalog = await (await fetch(base + '/api/library')).json(); assert.equal(catalog.media.length, 1); assert.equal(catalog.media[0].title, 'new tape');
  assert.deepEqual(catalog.channels.find(c => c.id === 'rewind').playlist, [catalog.media[0].id], 'bulk-added lineup persists across server restart');
  assert.equal((await readFile(path.join(videos, 'nested', 'first_tape.mp4'))).length, sample.length, 'source file is untouched');
});
