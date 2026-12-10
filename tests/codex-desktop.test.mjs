import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { CodexDesktopSessions, mergeCodexRemoteRows } from '../runtime/agents/codex-desktop.mjs';
import { jumpTo } from '../runtime/agents/jump.mjs';
import { KEEP_MS, STALE_MS } from '../runtime/agents/peer-snapshot.mjs';
import { remoteSessionUrl } from '../runtime/agents/remote-links.mjs';
import { createDispatcher } from '../runtime/dispatcher.mjs';
import { WhaleService } from '../runtime/service.mjs';

const now = Math.floor(Date.now() / 1000) * 1000;
const ownerKey = 'electron-renderer-content-owner';
const pc = 'remote-control:env_windows01', laptop = 'remote-control:env_laptop02', other = 'remote-control:env_different';
const uuid = n => '01234567-89ab-4cde-8012-' + String(n).padStart(12, '0');
const summaryKey = (host, version = 3) => 'remote-thread-summaries-v' + version + ':' + host;
const summary = (n, status, extra = {}) => ({ hostId: pc, conversationId: uuid(n), cwd: 'C:\\Projects\\Sample',
  updatedAt: now, title: 'Cached title', threadSource: 'user', threadRuntimeStatus: status, ...extra });

function fixture(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'whale-native-codex-'));
  fs.mkdirSync(path.join(home, 'sqlite'));
  const settings = new DatabaseSync(path.join(home, '.codex-global-state.sqlite'));
  const catalog = new DatabaseSync(path.join(home, 'sqlite', 'codex.db'));
  settings.exec('PRAGMA journal_mode = WAL; CREATE TABLE settings(scope TEXT, key TEXT, value TEXT, PRIMARY KEY(scope,key))');
  catalog.exec("PRAGMA journal_mode = WAL; CREATE TABLE local_thread_catalog_hosts(host_id TEXT PRIMARY KEY, host_kind TEXT);" +
    "CREATE TABLE local_thread_catalog(host_id TEXT, thread_id TEXT, display_title TEXT, cwd TEXT, source_updated_at REAL," +
    "source_recency_at REAL, missing_candidate INTEGER, source_kind TEXT, thread_source TEXT, PRIMARY KEY(host_id,thread_id))");
  t.after(() => { settings.close(); catalog.close(); fs.rmSync(home, { recursive: true, force: true }); });
  function set(key, value, scope = 'global') {
    settings.prepare('INSERT OR REPLACE INTO settings VALUES(?,?,?)').run(scope, key, JSON.stringify(value));
  }
  function add(n, { host = pc, title = 'Catalog title', cwd = 'C:\\Projects\\Sample', updated = now,
    activity = updated, missing = 0, kind = 'vscode', threadSource = 'user' } = {}) {
    catalog.prepare('INSERT OR REPLACE INTO local_thread_catalog VALUES(?,?,?,?,?,?,?,?,?)')
      .run(host, uuid(n), title, cwd, updated / 1000, activity / 1000, missing, kind, threadSource);
  }
  for (const host of [pc, laptop, other, 'localhost', 'chatgpt']) {
    catalog.prepare('INSERT INTO local_thread_catalog_hosts VALUES(?,?)').run(host,
      host === 'localhost' ? 'local' : host === 'chatgpt' ? 'chatgpt' : 'remote-control');
  }
  set(ownerKey, 'account-a');
  set('electron-account-remote-preference:selected-remote-host-id:account-a', laptop);
  set('electron-account-remote-preference:remote-connection-auto-connect-by-host-id:account-a', { [pc]: true, [laptop]: false });
  set('electron-account-remote-preference:selected-remote-host-id:account-b', other);
  return { home, catalog, add, set, reader: new CodexDesktopSessions(home) };
}

test('a non-selected Windows chat is visible without pairing and follows the current account and release catalog', t => {
  const f = fixture(t);
  f.add(1, { activity: now - 20_000 }); f.add(2, { host: other }); f.add(3, { host: 'localhost' });
  f.add(4, { host: 'chatgpt' }); f.add(5, { updated: now - KEEP_MS }); f.add(6, { missing: 1 });
  f.add(7, { threadSource: 'subagent' }); f.add(8, { threadSource: null, kind: 'subAgentReview' });
  f.set(summaryKey(pc, 2), [summary(1, { type: 'active' }, { updatedAt: now - KEEP_MS })], 'electron-owner-atoms:account-a');
  f.set(summaryKey(other), [summary(2, { type: 'idle' }, { hostId: other })], 'electron-owner-atoms:account-b');
  const dev = new DatabaseSync(path.join(f.home, 'sqlite', 'codex-dev.db')); dev.close();
  const rows = f.reader.rows(now);
  assert.equal(rows.length, 1);
  const [row] = rows;
  assert.deepEqual([row.chatTitle, row.projectName, row.source, row.machinePlatform], ['Catalog title', 'Sample', 'remote', 'Windows']);
  assert.equal(row.activeAt, now - 20_000); assert.equal(row.remoteAt, now);
  assert.deepEqual([row.state, row.lastState], ['unconfirmed', null]);
  assert.equal(remoteSessionUrl(row), 'codex://threads/' + uuid(1) + '?hostId=remote-control%3Aenv_windows01');
  assert.equal(remoteSessionUrl({ ...row, codexHostId: pc + '&unsafe=true' }), 'codex://threads/' + uuid(1));
  f.set(ownerKey, 'account-b');
  assert.deepEqual(f.reader.rows(now + 5000).map(r => r.sessionId), [uuid(2)]);
  f.set(ownerKey, null);
  assert.deepEqual(f.reader.rows(now + 10000), []);
});

test('live catalog changes are picked up, and removed conversations stay removed despite a cached summary', t => {
  const f = fixture(t);
  f.add(1);
  f.set(summaryKey(pc), [summary(1, { type: 'active', activeFlags: ['waitingOnApproval'] })], 'electron-owner-atoms:account-a');
  assert.equal(f.reader.rows(now)[0].state, 'permission');
  f.add(1, { title: 'Renamed', updated: now + 4000 });
  assert.equal(f.reader.rows(now + 1000)[0].chatTitle, 'Catalog title');
  const [renamed] = f.reader.rows(now + 5000);
  assert.equal(renamed.chatTitle, 'Renamed');
  assert.equal(renamed.lastState, null);
  f.add(1, { missing: 1 });
  assert.deepEqual(f.reader.rows(now + 10000), []);
  f.catalog.exec('DELETE FROM local_thread_catalog');
  assert.deepEqual(f.reader.rows(now + 15000), []);
});

test('summary-only clients prefer the latest format, honor identity and distinguish old, unknown and live reports', t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'whale-codex-summaries-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  fs.writeFileSync(path.join(home, '.codex-global-state.json'), JSON.stringify({
    [ownerKey]: 'account-a', 'electron-owner-atoms:account-a': {
      [summaryKey(pc, 2)]: [summary(9, { type: 'active' })],
      [summaryKey(pc)]: [
        summary(1, { type: 'active', activeFlags: ['waitingOnUserInput'] }), summary(2, { type: 'notLoaded' }),
        summary(3, { type: 'systemError' }), summary(4, { type: 'idle' }, { updatedAt: now - STALE_MS }),
        summary(5, { type: 'active' }, { archived: true }), summary(6, { type: 'active' }, { parentThreadId: uuid(1) }),
        summary(7, { type: 'active' }, { hostId: other }), summary(8, { type: 'idle' }, { updatedAt: now - KEEP_MS }),
        summary(10, { type: 'active' }, { title: '', cwd: null }),
      ],
    }, 'electron-owner-atoms:account-b': { [summaryKey(other)]: [summary(11, { type: 'active' }, { hostId: other })] },
  }));
  const reader = new CodexDesktopSessions(home);
  const rows = reader.rows(now);
  assert.deepEqual(rows.map(r => [r.sessionId, r.state, r.lastState]), [
    [uuid(1), 'question', 'question'], [uuid(2), 'unconfirmed', null], [uuid(3), 'failed', 'failed'],
    [uuid(4), 'unconfirmed', 'idle'], [uuid(10), 'running', 'running'],
  ]);
  assert.deepEqual([rows.at(-1).chatTitle, rows.at(-1).projectName, rows.at(-1).modelLabel], ['', '', 'Codex']);
  fs.mkdirSync(path.join(home, 'sqlite'));
  new DatabaseSync(path.join(home, 'sqlite', 'codex.db')).close();
  assert.deepEqual(reader.rows(now + 5000).map(r => r.id), rows.map(r => r.id));
});

test('receiver catalog and paired host produce one clickable row without guessing the host of a copied chat', t => {
  const f = fixture(t); f.add(1);
  f.set(summaryKey(pc), [summary(1, { type: 'active' })], 'electron-owner-atoms:account-a');
  const [native] = f.reader.rows(now);
  const peer = { id: 'remote:peer:codex:' + uuid(1), sessionId: uuid(1), source: 'remote', tool: 'codex', app: true,
    key: 'abc', state: 'permission', lastState: 'permission', color: 'yellow', remoteAt: now, activeAt: now - 1000,
    machinePlatform: 'Windows', machineName: 'My PC', machineLabel: 'Windows · My PC', modelLabel: 'Model', chatTitle: '' };
  const [merged] = mergeCodexRemoteRows([peer], [native]);
  assert.deepEqual([merged.id, merged.catalogId, merged.chatTitle, merged.state, merged.machineLabel, merged.modelLabel],
    [peer.id, native.id, native.chatTitle, 'permission', peer.machineLabel, 'Model']);
  assert.equal(remoteSessionUrl(merged), remoteSessionUrl(native));
  const stale = { ...peer, state: 'unconfirmed', remoteAt: now - STALE_MS };
  assert.equal(mergeCodexRemoteRows([stale], [native])[0].state, 'running');
  f.add(1, { host: laptop });
  const distinct = mergeCodexRemoteRows([peer], f.reader.rows(now + 5000));
  assert.equal(new Set(distinct.map(r => r.id)).size, 3);
  assert.equal(distinct[0].codexHostId, undefined);
  assert.notEqual(remoteSessionUrl(distinct[1]), remoteSessionUrl(distinct[2]));
});

test('the installed dispatcher uses native Remote rows in both panels and resolves the click locally', async t => {
  const f = fixture(t); f.add(1);
  const dataDir = path.join(f.home, 'whale'), opened = [];
  const service = new WhaleService({ dataDir, codexHome: f.home, env: {} });
  const d = createDispatcher({ dataDir, service, claudeHome: f.home, autoRefresh: false,
    agentOptions: { now: () => now },
    agentJump: row => jumpTo(row, { platform: 'darwin', run: async (_cmd, args) => { opened.push(args.at(-1)); } }) });
  try {
    const get = async route => JSON.parse((await d.dispatch(route)).body);
    const snapshot = await get('/api/agents');
    assert.equal(snapshot.remote.state, 'disabled');
    assert.equal(snapshot.rows.length, 1);
    const [row] = snapshot.rows;
    assert.equal((await get('/api/workbench/tasks')).rows[0].id, row.id);
    assert.equal(d.agents.localRows(now, { peerOnly: true }).length, 0);
    const jump = await d.dispatch('/api/agents/jump', { method: 'POST', body: { id: row.id, codexHostId: other } });
    assert.equal(JSON.parse(jump.body).target, 'codex-remote');
    assert.deepEqual(opened, [remoteSessionUrl(row)]);
    d.agents.codexSession({ sessionId: row.sessionId, app: true, cwd: f.home, state: 'running', since: now, activeAt: now });
    assert.equal((await get('/api/agents')).rows.length, 2);
    assert.equal(d.agents.hide(row.id), true);
    assert.deepEqual((await get('/api/agents')).rows.map(r => r.id), ['codex:' + row.sessionId]);
  } finally { await d.close(); }
});
