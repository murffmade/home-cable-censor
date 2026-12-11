import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { createImporter } from '../server/importer.js';
import { sourcePrefix } from '../server/sources.js';
import { validateLibrary } from '../server/schedule.js';

async function finished(importer) {
  for (let i = 0; i < 500; i++) {
    if (importer.getState().status !== 'running') return importer.getState();
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  throw Error('Import did not finish.');
}

test('bulk import detects metadata, preserves edits, deduplicates overlapping folders, and reports bad files', async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'home-cable-import-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await mkdir(path.join(dir, 'Commercials'));
  await writeFile(path.join(dir, 'episode_one.mp4'), 'video');
  await writeFile(path.join(dir, 'Commercials', 'ad.mp4'), 'video');
  await writeFile(path.join(dir, 'broken.mp4'), 'broken');
  const sources = [{ id: 'default', name: 'Programs', path: dir }, { id: '11111111-1111-1111-1111-111111111111', name: 'Ads', path: path.join(dir, 'Commercials'), kind: 'commercial' }];
  let library = { revision: 0, media: [], channels: [] }, probes = 0;
  const importer = createImporter({ getSources: () => sources, getLibrary: () => library,
    updateLibrary: async change => { const next = change(library); if (next) library = validateLibrary({ ...next, revision: library.revision + 1 }); },
    probe: async file => { probes++; if (file.endsWith('broken.mp4')) throw Error('Unreadable video'); return 42.25; }
  });
  importer.start(); let state = await finished(importer);
  assert.equal(state.status, 'complete'); assert.equal(state.added, 2); assert.equal(library.media.length, 2); assert.equal(state.failed.length, 1);
  const ad = library.media.find(m => m.title === 'ad'); assert.equal(ad.kind, 'commercial'); assert.ok(ad.url.startsWith(sourcePrefix(sources[1].id)));
  const episode = library.media.find(m => m.title === 'episode one'); assert.equal(episode.duration, 42.25); assert.equal(episode.format, 'mp4');
  episode.title = 'My custom title'; library.channels.push({ id: 'channel', name: 'My Channel', number: 2, epoch: 0, playlist: [episode.id] });
  importer.start(); state = await finished(importer);
  assert.equal(state.added, 0); assert.equal(library.media.length, 2); assert.equal(library.media.find(m => m.id === episode.id).title, 'My custom title'); assert.deepEqual(library.channels[0].playlist, [episode.id]);
  // Removed tapes stay removed, even through a second overlapping folder alias.
  library.media = library.media.filter(m => m.id !== ad.id); library.excludedUrls = [ad.url];
  await writeFile(path.join(dir, 'new_episode.mp4'), 'video');
  importer.start(); state = await finished(importer);
  assert.equal(state.added, 1); assert.equal(state.ignored, 2); assert.equal(library.media.length, 2); assert.ok(!library.media.some(m => m.title === 'ad')); assert.ok(probes < 10, 'known items do not need repeated probing');
});

test('new folder queued during import is scanned; current edits survive async probing', async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'home-cable-import-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await mkdir(path.join(dir, 'first')); await mkdir(path.join(dir, 'second'));
  await writeFile(path.join(dir, 'first', 'one.mp4'), 'video'); await writeFile(path.join(dir, 'second', 'two.mp4'), 'video');
  const sources = [{ id: 'default', name: 'First', path: path.join(dir, 'first') }];
  let library = { revision: 0, media: [], channels: [] }, release;
  const gate = new Promise(resolve => { release = resolve; });
  let started; const entered = new Promise(resolve => { started = resolve; });
  const importer = createImporter({ getSources: () => [...sources], getLibrary: () => library,
    updateLibrary: async change => { const next = change(library); if (next) library = validateLibrary(next); },
    probe: async () => { started(); await gate; return 30; }
  });
  importer.start(); await entered;
  library.channels = [{ id: 'custom', name: 'Edited during import', number: 3, epoch: 0, playlist: [] }];
  sources.push({ id: '22222222-2222-2222-2222-222222222222', name: 'Second', path: path.join(dir, 'second') }); importer.start(); release();
  const state = await finished(importer); assert.equal(state.added, 2); assert.equal(library.media.length, 2); assert.equal(library.channels[0].name, 'Edited during import');
});
