import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawn, execFile } from 'node:child_process';
import { once } from 'node:events';
import { promisify } from 'node:util';

test('periodic scans update linked channels without a rescan click, preserve removals, and survive restarts', async t => {
  try { await promisify(execFile)(process.env.FFPROBE_PATH || 'ffprobe', ['-version'], { windowsHide: true }); }
  catch { t.skip('ffprobe is not installed.'); return; }
  const dir = await mkdtemp(path.join(tmpdir(), 'home-cable-auto-sync-'));
  const original = path.join(dir, 'original'), videos = path.join(dir, 'videos');
  await mkdir(original); await mkdir(videos); await mkdir(path.join(videos, 'nested'));
  const sample = await readFile(new URL('./fixtures/one-second.mp4', import.meta.url));
  let child;
  const stop = async () => { if (child && child.exitCode === null) { const exited = once(child, 'exit'); child.kill(); await exited; } };
  t.after(async () => { await stop(); await rm(dir, { recursive: true, force: true }); });
  async function start() {
    child = spawn(process.execPath, ['server/index.js'], { env: { ...process.env, MEDIA_ENRICHMENT: '0', AUTO_IMPORT: '1', SCAN_INTERVAL_MS: '250', PORT: '0', MEDIA_DIR: original, LIBRARY_FILE: path.join(dir, 'catalog.json') }, stdio: ['ignore', 'pipe', 'pipe'] });
    return await new Promise((resolve, reject) => {
      let output = ''; const timer = setTimeout(() => reject(Error('Startup timed out')), 10000);
      child.stdout.on('data', chunk => { output += chunk; const match = /HOME CABLE: (http:\/\/localhost:\d+)/.exec(output); if (match) { clearTimeout(timer); resolve(match[1]); } });
      child.once('error', reject); child.stderr.on('data', chunk => { clearTimeout(timer); reject(Error(String(chunk))); });
    });
  }
  let base = await start();
  const getCatalog = async () => (await fetch(base + '/api/library')).json();
  async function waitForCatalog(predicate) {
    for (let i = 0; i < 400; i++) { const catalog = await getCatalog(); if (predicate(catalog)) return catalog; await new Promise(resolve => setTimeout(resolve, 25)); }
    throw Error('Automatic channel sync timed out.');
  }
  let response = await fetch(base + '/api/sources', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path: videos }) }); assert.equal(response.status, 200);
  const source = (await response.json()).find(s => s.id !== 'default');
  const changeLink = async (channel, method = 'POST') => fetch(`${base}/api/channels/${channel}/folder`, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sourceId: source.id, folder: '' }) });
  response = await changeLink('rewind'); assert.equal(response.status, 200, 'an empty folder can be linked');
  response = await changeLink('home'); assert.equal(response.status, 200);
  // The periodic scan is the only trigger after copying these files.
  await writeFile(path.join(videos, 'nested', 'episode_2.mp4'), sample);
  await writeFile(path.join(videos, 'nested', 'episode_10.mp4'), sample);
  let catalog = await waitForCatalog(c => c.media.length === 2 && c.channels.find(x => x.id === 'rewind').playlist.length === 2 && c.channels.find(x => x.id === 'home').playlist.length === 2);
  const first = catalog.media.find(m => m.title === 'episode 2'), second = catalog.media.find(m => m.title === 'episode 10');
  assert.deepEqual(catalog.channels.find(c => c.id === 'rewind').playlist, [first.id, second.id], 'batch uses natural filename order');
  const channel = catalog.channels.find(c => c.id === 'rewind'); channel.playlist = [second.id];
  response = await fetch(base + '/api/library', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(catalog) }); assert.equal(response.status, 200);
  await writeFile(path.join(videos, 'third.mp4'), sample);
  catalog = await waitForCatalog(c => c.media.length === 3 && c.channels.find(x => x.id === 'home').playlist.length === 3);
  assert.equal(catalog.channels.find(c => c.id === 'rewind').playlist.length, 2); assert.ok(!catalog.channels.find(c => c.id === 'rewind').playlist.includes(first.id), 'removed channel tape is not re-added');
  const beforeUnlink = catalog.channels.find(c => c.id === 'rewind').playlist;
  response = await changeLink('rewind', 'DELETE'); assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).library.channels.find(c => c.id === 'rewind').playlist, beforeUnlink, 'unlink keeps the current lineup');
  await stop(); base = await start();
  await writeFile(path.join(videos, 'fourth.mp4'), sample);
  catalog = await waitForCatalog(c => c.media.length === 4 && c.channels.find(x => x.id === 'home').playlist.length === 4);
  assert.equal(catalog.channels.find(c => c.id === 'home').folderLinks.length, 1);
  assert.deepEqual(catalog.channels.find(c => c.id === 'rewind').playlist, beforeUnlink, 'stopped link stays stopped after restart');
  response = await fetch(base + '/api/sources/' + source.id, { method: 'DELETE' }); assert.equal(response.status, 409);
  assert.match((await response.json()).error, /Stop syncing/);
});
