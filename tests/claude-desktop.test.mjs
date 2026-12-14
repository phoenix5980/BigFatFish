import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { serialize } from 'node:v8';
import { test } from 'node:test';
import { readClaudeCache } from '../runtime/agents/claude-desktop-cache.mjs';
import { claudeSidebarRows, ClaudeDesktopSessions } from '../runtime/agents/claude-desktop.mjs';
import { AgentBoard } from '../runtime/agents/board.mjs';
import { STALE_MS, KEEP_MS } from '../runtime/agents/peer-snapshot.mjs';

const at = Date.now(), org = 'sample-org';
const session = { id: 'session_fixtureA', environment_kind: 'bridge', connection_status: 'connected', lifecycle_status: 'active',
  title: 'A chat', status_bucket: 'completed', worker_status: 'idle', tags: ['machine-id:test-pc'], updated_at: new Date(at - 1000).toISOString() };
const query = (sessions, orgUuid = org) => ({ queryKey: ['sessions_api_list_sessions', { orgUuid, statuses: ['active', 'paused'] }],
  state: { dataUpdatedAt: at, data: { pages: [{ data: sessions }] } } });
const cache = (...queries) => ({ clientState: { queries } });
const cat = (...pieces) => Buffer.concat(pieces.map(part => Buffer.from(part)));
function integer(value) {
  const bytes = [];
  while (value >= 128) { bytes.push((value % 128) + 128); value = Math.floor(value / 128); }
  return Buffer.from([...bytes, value]);
}
const sized = bytes => cat(integer(bytes.length), bytes);
function physical(bytes, type = 1) {
  const head = Buffer.alloc(7);
  head.writeUInt16LE(bytes.length, 4); head[6] = type;
  return cat(head, bytes);
}
const key = cat([0, 1, 1, 1, 1, 17], Buffer.from('react-query-cache', 'utf16le').swap16());
function batch(seq, value, recordKey = key) {
  const head = Buffer.alloc(12);
  head.writeBigUInt64LE(BigInt(seq)); head.writeUInt32LE(1, 8);
  return cat(head, [value ? 1 : 0], sized(recordKey), value ? sized(value) : []);
}
function store(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'whale-claude-index-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const folder = path.join(root, 'Claude', 'IndexedDB', 'https_claude.ai_0.indexeddb.leveldb');
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, 'CURRENT'), 'MANIFEST-000001\n');
  fs.writeFileSync(path.join(folder, 'MANIFEST-000001'), physical(Buffer.from([2, 2])));
  return { folder, root, log: path.join(folder, '000002.log') };
}
const encoded = object => cat([1, 255, 21, 254], Buffer.alloc(12), serialize(object));
function literalSnappy(bytes) {
  assert.ok(bytes.length >= 61 && bytes.length <= 65536);
  const length = Buffer.alloc(2); length.writeUInt16LE(bytes.length - 1);
  return cat(integer(bytes.length), [61 << 2], length, bytes);
}

test('Claude desktop index reads a committed fragmented WAL record, external Snappy blob and deletion', t => {
  const { folder, log } = store(t), value = cache(query([session]));
  const encodedValue = encoded(value);
  // The first physical record fills the block, so the next block can finish
  // the batch. An unfinished later append must not hide the completed value.
  const large = batch(7, encoded({ ...value, padding: 'p'.repeat(34000) }));
  fs.writeFileSync(log, cat(physical(large.subarray(0, 32761), 2), physical(large.subarray(32761), 4), [0, 0]));
  const result = readClaudeCache(folder);
  assert.deepEqual(result.cache.clientState, value.clientState);
  assert.deepEqual(readClaudeCache(folder, result.signature), { signature: result.signature });
  const blob = cat([255, 17, 2], literalSnappy(encodedValue.subarray(1)));
  const blobDir = path.join(folder.replace(/\.leveldb$/, '.blob'), '1', '00');
  fs.mkdirSync(blobDir, { recursive: true }); fs.writeFileSync(path.join(blobDir, '3'), blob);
  const blobKey = Buffer.from(key); blobKey[3] = 3;
  fs.writeFileSync(log, cat(physical(batch(8, cat([1, 255, 17, 1], integer(blob.length), [0]))),
    physical(batch(9, cat([0, 3, 0], integer(blob.length)), blobKey))));
  assert.deepEqual(readClaudeCache(folder).cache, value);
  fs.appendFileSync(log, physical(batch(10, null)));
  assert.equal(readClaudeCache(folder).cache, null);
});

test('a cold Claude index reads a live sorted table and ignores an obsolete table', t => {
  const { folder } = store(t), value = cache(query([session]));
  function block(k, v) { return cat([0], integer(k.length), integer(v.length), k, v, [0, 0, 0, 0, 1, 0, 0, 0]); }
  const trailer = Buffer.alloc(8); trailer.writeBigUInt64LE(3n << 8n | 1n);
  const data = block(cat(key, trailer), encoded(value));
  const index = block(Buffer.from('last'), cat([0], integer(data.length)));
  const footer = Buffer.alloc(48);
  cat([0, 0], integer(data.length + 5), integer(index.length)).copy(footer);
  Buffer.from('57fb808b247547db', 'hex').copy(footer, 40);
  fs.writeFileSync(path.join(folder, '000003.ldb'), cat(data, Buffer.alloc(5), index, Buffer.alloc(5), footer));
  fs.writeFileSync(path.join(folder, '000001.ldb'), Buffer.from('obsolete table'));
  fs.appendFileSync(path.join(folder, 'MANIFEST-000001'), physical(cat([7, 0, 3], integer(footer.length + data.length + index.length + 10), [0, 0])));
  assert.deepEqual(readClaudeCache(folder).cache, value);
});

test('Remote Control rows follow account, device, identity and Claude timestamps', () => {
  const rows = [session, { ...session, id: 'session_fixtureB', status_bucket: 'blocked' },
    { ...session, id: 'session_cloud', environment_kind: 'anthropic_cloud' },
    { ...session, id: 'session_offline', connection_status: 'disconnected' }, { ...session, lifecycle_status: 'archived', id: 'session_archived' }];
  const source = cache(query(rows)), actual = claudeSidebarRows(source);
  assert.deepEqual(actual.map(r => r.state), ['done', 'waiting']);
  assert.equal(actual[0].machineLabel, 'Claude Remote');
  assert.notEqual(actual[0].id, actual[1].id, 'identical titles belong to separate sessions');
  const named = claudeSidebarRows(source, { [actual[0].desktopMachineKey]: 'Windows PC' });
  assert.ok(named.every(r => r.machineLabel === 'Windows PC' && r.remoteAt === at));
  assert.deepEqual(claudeSidebarRows(source, {}, 'test-pc'), []);
  assert.deepEqual(claudeSidebarRows(source, {}, ['hex-machine-id', 'test-pc']), []);
  assert.deepEqual(claudeSidebarRows(cache(query(rows), { queryKey: ['current_account', 'new-account'], state: { data: {} } })), []);
  assert.deepEqual(claudeSidebarRows(cache(query(rows), query(rows, 'another-org'))), []);
  const untitled = { ...session, title: '', session_context: { model: 'Opus', sources: [{ type: 'git_repository', url: 'https://example.org/org/project.git' }] } };
  assert.equal(claudeSidebarRows(cache(query([untitled])))[0].projectName, 'project');
  assert.equal(claudeSidebarRows(cache(query([{ ...untitled, session_context: { model: 'Opus' } }])))[0].modelLabel, 'Opus');
  assert.equal(claudeSidebarRows(cache(query([{ ...session, worker_status: '', status_bucket: '' }])))[0].state, 'connected');
  const service = Object.create(ClaudeDesktopSessions.prototype);
  service.snapshot = named;
  assert.equal(service.rows(at + STALE_MS)[0].state, 'unconfirmed');
  assert.equal(service.rows(at + STALE_MS)[0].lastState, 'done');
  assert.deepEqual(service.rows(at + KEEP_MS), []);
  const board = new AgentBoard({ now: () => at });
  board.remote = { rows: () => [{ ...named[0], id: 'paired-row', state: 'permission' }] };
  board.claudeDesktop = service;
  assert.deepEqual(board.remoteRows(at).map(r => r.state), ['permission', 'waiting']);
  assert.equal(board.find(named[1].id)?.chatTitle, 'A chat');
});
