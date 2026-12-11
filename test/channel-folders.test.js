import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { channelFolders, appendFolder, syncChannelFolders, unlinkFolder } from '../server/channel-folders.js';
import { schedule, validateLibrary } from '../server/schedule.js';
const root = path.resolve('test/virtual-video-root');
const sourceId = '33333333-3333-3333-3333-333333333333';
const sources = [{ id: 'default', name: 'Shows', path: root }, { id: sourceId, name: 'Season One', path: path.join(root, 'Season 1') }];
const tape = (id, url) => ({ id, title: id, kind: 'program', duration: 10, format: 'mp4', url });
const media = [
  tape('ten', '/media/Season%201/Episode%2010.mp4'),
  tape('two', `/media/@sources/${sourceId}/Episode%202.mp4`),
  tape('one', '/media/Season%201/Episode%201.mp4'),
  tape('other', '/media/Season%2010/Other.mp4'),
  tape('remote', 'https://example.com/video.mp4')
];
const library = { media, channels: [{ id: 'channel', name: 'Channel', number: 2, epoch: 0, playlist: ['remote', 'two'] }] };

test('folder choices include connected roots, nested folders, and videos imported through overlapping roots', () => {
  const folders = channelFolders(sources, media);
  assert.equal(folders.find(f => f.sourceId === 'default' && f.folder === '').count, 4);
  assert.equal(folders.find(f => f.sourceId === 'default' && f.folder === 'Season 1').count, 3);
  assert.equal(folders.find(f => f.sourceId === sourceId && f.folder === '').count, 3);
  assert.equal(folders.filter(f => f.folder === 'Season 10').length, 1);
});

test('adding a folder preserves the lineup, appends naturally ordered missing tapes, and is idempotent', () => {
  const before = structuredClone(library);
  const result = appendFolder(library, 'channel', sources, { sourceId: 'default', folder: 'Season 1' });
  assert.equal(result.added, 2); assert.equal(result.skipped, 1);
  assert.deepEqual(result.library.channels[0].playlist, ['remote', 'two', 'one', 'ten']);
  assert.deepEqual(library, before, 'input catalog is not mutated');
  const again = appendFolder(result.library, 'channel', sources, { sourceId, folder: '' });
  assert.equal(again.added, 0); assert.equal(again.skipped, 3); assert.deepEqual(again.library.channels[0].playlist, result.library.channels[0].playlist);
});

test('folder boundaries exclude sibling names, bad selections fail, and the playlist limit is atomic', () => {
  const empty = { ...library, channels: [{ ...library.channels[0], playlist: [] }] };
  assert.deepEqual(appendFolder(empty, 'channel', sources, { sourceId: 'default', folder: 'Season 1' }).library.channels[0].playlist, ['one', 'two', 'ten']);
  for (const folder of ['../Season 1', 'Season 1/../Season 10', '/absolute', 'Season 1\\..', 'Season 1/']) assert.throws(() => appendFolder(empty, 'channel', sources, { sourceId: 'default', folder }), /Choose a folder/);
  assert.throws(() => appendFolder(empty, 'channel', sources, { sourceId: 'gone' }), /not connected/);
  assert.throws(() => appendFolder(empty, 'channel', sources, { sourceId: 'default', folder: 'missing' }), /No imported/);
  assert.throws(() => appendFolder(empty, 'missing', sources, { sourceId: 'default' }), /Unknown channel/);
  const full = { ...library, channels: [{ ...library.channels[0], playlist: Array(10000).fill('remote') }] };
  assert.throws(() => appendFolder(full, 'channel', sources, { sourceId: 'default' }), /10,000/);
  assert.equal(full.channels[0].playlist.length, 10000);
});

test('linked folders sync new tapes once while preserving the on-air tape, manual order, and exclusions', () => {
  const channel = { ...library.channels[0], folderLinks: [{ sourceId: 'default', folder: 'Season 1' }, { sourceId, folder: '' }], folderExcludedIds: ['one'] };
  const original = { ...library, channels: [channel] };
  const before = schedule(channel, media, 1015, 1)[0];
  const result = syncChannelFolders(original, sources, 1015);
  assert.equal(result.added, 1); assert.deepEqual(result.library.channels[0].playlist, ['remote', 'two', 'ten']);
  const after = schedule(result.library.channels[0], media, 1015, 1)[0];
  assert.deepEqual({ id: after.id, start: after.start, offset: after.offset }, { id: before.id, start: before.start, offset: before.offset });
  const again = syncChannelFolders(result.library, sources, 1016); assert.equal(again.added, 0); assert.equal(again.library, result.library);
  const stopped = unlinkFolder(result.library, 'channel', { sourceId: 'default', folder: 'Season 1' });
  const unlinked = unlinkFolder(stopped, 'channel', { sourceId, folder: '' });
  assert.deepEqual(unlinked.channels[0].playlist, ['remote', 'two', 'ten']); assert.deepEqual(unlinked.channels[0].folderLinks, []);
  assert.equal(syncChannelFolders(unlinked, sources).added, 0);
});

test('empty roots can be linked, missing sources preserve lineups, and full channels report a sync warning', () => {
  const empty = { media: [], channels: [{ ...library.channels[0], playlist: [] }] };
  const linked = appendFolder(empty, 'channel', sources, { sourceId: 'default', folder: '' });
  assert.equal(linked.changed, true); assert.equal(linked.added, 0); assert.equal(linked.library.channels[0].folderLinks.length, 1);
  const withMedia = { ...linked.library, media };
  assert.equal(syncChannelFolders(withMedia, sources).added, 4);
  assert.equal(syncChannelFolders(withMedia, []).added, 0);
  const full = { media, channels: [{ ...linked.library.channels[0], playlist: Array(10000).fill('remote') }] };
  const result = syncChannelFolders(full, sources); assert.equal(result.added, 0); assert.equal(result.library, full); assert.match(result.warnings[0], /10,000/);
  assert.throws(() => validateLibrary({ ...library, channels: [{ ...library.channels[0], folderLinks: [{ sourceId: 'default', folder: '../private' }] }] }), /linked channel folders/);
});
