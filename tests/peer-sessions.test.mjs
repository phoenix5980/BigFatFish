import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AgentBoard } from '../runtime/agents/board.mjs';
import { recordClaudeHook } from '../runtime/agents/claude-hooks.mjs';
import { ClaudeTitles, transcriptProject } from '../runtime/agents/claude-titles.mjs';
import { PeerMonitor, identity, pair, disable } from '../runtime/agents/peer-monitor.mjs';
import { channelKeys, localSnapshot, seal, unseal, STALE_MS, KEEP_MS } from '../runtime/agents/peer-snapshot.mjs';
import { configureClaudeStatusline, claudeIntegrationStatus } from '../runtime/claude-integration.mjs';

function temp(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'whale-peers-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}
function fixture(t) {
  const root = temp(t), shared = path.join(root, 'shared');
  fs.mkdirSync(shared);
  const mac = path.join(root, 'mac'), pc = path.join(root, 'pc');
  pair(mac, shared, identity(pc));
  pair(pc, shared, identity(mac));
  return { mac, pc, shared };
}

test('two endpoints exchange actual board rows with host attribution, renames, fallback, hiding and no echoes', async t => {
  const { mac, pc, shared } = fixture(t);
  let at = Date.now();
  const now = () => at;
  const board = home => new AgentBoard({ dataDir: home, codexHome: home, now });
  const a = board(mac), b = board(pc);
  for (const [home, side, title] of [[mac, a, 'Mac 聊天'], [pc, b, 'PC 聊天']]) {
    fs.writeFileSync(path.join(home, 'session_index.jsonl'), JSON.stringify({ id: 'same', thread_name: title }) + '\n');
    side.codexSession({ sessionId: 'same', state: 'running', cwd: 'C:\\private\\hello', since: at, activeAt: at, tokens: 25740, app: true });
  }
  recordClaudeHook(pc, { session_id: 'same', cwd: 'C:\\private\\claude-work', hook_event_name: 'PermissionRequest', tool_input: { content: 'secret' } }, at);
  const endpoint = (board, dir, platform, name) => new PeerMonitor({ dataDir: dir, localRows: time => board.localRows(time, { peerOnly: true }), now, name, platform });
  a.remote = endpoint(a, mac, 'darwin', 'test-mac');
  b.remote = endpoint(b, pc, 'win32', 'test-pc');
  await a.remote.tick();
  assert.equal(a.remote.status().state, 'waiting');
  await b.remote.tick(); await a.remote.tick();
  const incoming = a.rows().filter(row => row.source === 'remote');
  assert.deepEqual(incoming.map(row => [row.tool, row.chatTitle, row.projectName, row.state, row.machineLabel]), [
    ['claude', '', 'claude-work', 'permission', 'Windows · test-pc'], ['codex', 'PC 聊天', 'hello', 'running', 'Windows · test-pc'] ]);
  assert.equal(incoming[1].tokens, null);
  assert.equal(b.remote.rows()[0].chatTitle, 'Mac 聊天');
  assert.equal(b.remote.rows()[0].machineLabel, 'Mac · test-mac');
  assert.equal(a.rows().filter(row => row.sessionId === 'same').length, 3);
  assert.ok(a.hide(incoming[0].id));
  at += 3000;
  fs.appendFileSync(path.join(pc, 'session_index.jsonl'), JSON.stringify({ id: 'same', thread_name: 'renamed' }) + '\n');
  recordClaudeHook(pc, { session_id: 'same', session_name: 'Claude Remote', hook_event_name: 'Stop' }, at);
  await b.remote.tick(); await a.remote.tick();
  assert.equal(a.find(incoming[1].id).chatTitle, 'renamed');
  assert.equal(a.rows().find(row => row.id === incoming[0].id).chatTitle, 'Claude Remote');
  assert.equal(a.find(incoming[0].id).state, 'done');
  for (const file of fs.readdirSync(shared)) {
    assert.match(file, /^whale-[a-f0-9]{32}\.bin$/);
    const content = fs.readFileSync(path.join(shared, file));
    for (const value of ['renamed', 'private', 'test-pc', 'Claude Remote', 'PRIVATE KEY']) assert.equal(content.includes(value), false);
  }
  recordClaudeHook(pc, { session_id: 'same', hook_event_name: 'SessionEnd' }, ++at);
  b.codex.clear(); await b.remote.tick(); await a.remote.tick();
  assert.equal(a.remote.status().state, 'online');
  assert.deepEqual(a.remote.rows(), []);
});

test('stale/absent peer never claims to be running; cache, replay, damage, reconnection and disabling', async t => {
  const { mac, pc, shared } = fixture(t);
  let at = Date.now(), state = 'running';
  const now = () => at;
  const data = () => [{ tool: 'codex', sessionId: 'one', state, since: at - 1000, activeAt: at, chatTitle: 'title' }];
  const endpoint = dir => new PeerMonitor({ dataDir: dir, now, localRows: data });
  let a = endpoint(mac);
  const b = endpoint(pc);
  await b.tick(); await a.tick();
  const source = path.join(shared, 'whale-' + a.keys.incoming.id + '.bin'), older = fs.readFileSync(source);
  state = 'done'; at += 1000; await b.tick(); await a.tick();
  assert.equal(a.rows()[0].state, 'done');
  fs.writeFileSync(source, older);
  a = endpoint(mac); await a.tick();
  assert.equal(a.rows()[0].state, 'done', 'older snapshot cannot roll back the persistent cache');
  at += STALE_MS; await a.tick();
  assert.equal(a.status().state, 'offline');
  assert.deepEqual([a.rows()[0].state, a.rows()[0].color, a.rows()[0].lastState], ['unconfirmed', 'gray', 'done']);
  fs.writeFileSync(source, Buffer.from('invalid'));
  await a.tick(); assert.equal(a.status().state, 'error'); assert.equal(a.rows()[0].state, 'unconfirmed');
  at += KEEP_MS; assert.deepEqual(a.rows(), []);
  fs.rmSync(source); await a.tick();
  state = 'permission'; await b.tick(); await a.tick();
  assert.equal(a.status().state, 'online'); assert.equal(a.rows()[0].state, 'permission');
  disable(mac); await a.tick();
  assert.equal(a.status().state, 'disabled'); assert.deepEqual(a.rows(), []);
});

test('pairing is directional, private, bounded and repeatable; share carries only approved fields', t => {
  const { mac, pc, shared } = fixture(t), at = Date.now();
  const code = identity(pc);
  assert.equal(pair(mac, shared, code), identity(mac));
  assert.throws(() => pair(mac, shared, identity(mac))); assert.throws(() => pair(mac, shared, 'malformed'));
  assert.throws(() => pair(mac, path.join(mac, 'peer-sessions'), code));
  assert.throws(() => pair(mac, path.dirname(mac), code));
  assert.throws(() => pair(mac, shared, identity(temp(t))), /disable/);
  const keys = dir => fs.readFileSync(path.join(dir, 'peer-sessions', 'identity.pem'));
  const a = channelKeys(keys(mac), identity(pc)), b = channelKeys(keys(pc), identity(mac));
  const fields = { tool: 'claude', sessionId: 'one', state: 'running', since: at, activeAt: at, projectName: 'C:\\private\\project',
    prompt: 'private prompt', latest: 'private answer', cwd: '/private/path', tokens: 123, secret: 'password', title: 'private prompt' };
  const value = localSnapshot([fields, { ...fields, source: 'remote', sessionId: 'echo' }, { ...fields, tool: 'dsh' }, { ...fields, tool: 'antigravity' }], { at, name: 'test-mac', platform: 'darwin' });
  const encrypted = seal(value, a.out), opened = unseal(encrypted, b.incoming, at);
  assert.equal(opened.sessions.length, 1);
  assert.equal(opened.sessions[0].chatTitle, ''); assert.equal(opened.sessions[0].projectName, 'project');
  assert.doesNotMatch(JSON.stringify(opened), /private|password|tokens/);
  assert.throws(() => unseal(encrypted, a.incoming, at));
  assert.throws(() => unseal(encrypted, b.incoming, at - 60000));
  encrypted[30] ^= 1; assert.throws(() => unseal(encrypted, b.incoming, at));
});

test('headless Claude titles come only from matching title metadata, including late appends and renames', async t => {
  const dir = temp(t), id = 'test-remote', project = '-C--Work';
  const pathToLog = path.join(dir, 'projects', project, id + '.jsonl');
  fs.mkdirSync(path.dirname(pathToLog), { recursive: true });
  assert.equal(transcriptProject('C:\\User\\.claude\\projects\\' + project + '\\' + id + '.jsonl', id), project);
  assert.equal(transcriptProject('/arbitrary/path/' + id + '.jsonl', id), '');
  const line = obj => JSON.stringify(obj) + '\n';
  fs.writeFileSync(pathToLog, line({ type: 'user', content: 'private'.repeat(22000) }) +
    line({ type: 'ai-title', aiTitle: '另一个聊天', sessionId: 'other' }) +
    line({ type: 'ai-title', aiTitle: '自动标题', sessionId: id }));
  const names = new ClaudeTitles(dir);
  const entry = names.get(project, id, 1000);
  await entry.pending;
  assert.equal(entry.auto, '自动标题');
  const changed = line({ type: 'custom-title', customTitle: '手动改名', sessionId: id });
  fs.appendFileSync(pathToLog, changed.slice(0, -3));
  await names.get(project, id, 5000).pending; assert.equal(entry.custom, '');
  fs.appendFileSync(pathToLog, changed.slice(-3));
  await names.get(project, id, 9000).pending; assert.equal(entry.custom, '手动改名');
  recordClaudeHook(dir, { session_id: id, hook_event_name: 'UserPromptSubmit', transcript_path: pathToLog }, 10_000);
  const board = new AgentBoard({ dataDir: dir, claudeHome: dir, now: () => 11_000 });
  board.rows(); await board.claudeTitles.get(project, id, 11_000).pending;
  assert.equal(board.rows()[0].chatTitle, '手动改名');
  assert.equal(board.rows()[0].state, 'running');
  assert.equal(JSON.stringify(board.rows()).includes('private'), false);
});

test('hooks-only Claude setup preserves the existing status line and tracks Remote Control events', t => {
  const claudeHome = temp(t), options = { claudeHome, dataDir: temp(t), nodePath: process.execPath };
  const file = path.join(claudeHome, 'settings.json'), existing = { type: 'command', command: 'my-custom-status' };
  fs.writeFileSync(file, JSON.stringify({ statusLine: existing }));
  assert.equal(configureClaudeStatusline('install-hooks', options), 'installed');
  assert.equal(configureClaudeStatusline('install-hooks', options), 'already-installed');
  assert.deepEqual(JSON.parse(fs.readFileSync(file)).statusLine, existing);
  assert.equal(claudeIntegrationStatus(options).tracking, true);
});
