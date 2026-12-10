import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { AgentBoard } from '../runtime/agents/board.mjs';
import { recordClaudeHook } from '../runtime/agents/claude-hooks.mjs';
import { jumpTo } from '../runtime/agents/jump.mjs';
import { localSnapshot, remoteRows, seal, unseal } from '../runtime/agents/peer-snapshot.mjs';
import { readClaudeBridgeIds, remoteSessionUrl } from '../runtime/agents/remote-links.mjs';
import { createDispatcher } from '../runtime/dispatcher.mjs';

const thread = '019a4000-6602-7012-9c21-0888a066007a';
const bridge = 'session_01TestRemote123456789';
const remote = (tool, sessionId, extra = {}) => ({ source: 'remote', tool, sessionId, ...extra });
function temp(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'whale-remote-jump-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('a remote click hands the exact Claude or Codex chat to the native handler on Mac and Windows', async () => {
  const claudeUrl = 'claude://claude.ai/code/' + bridge, codexUrl = 'codex://threads/' + thread;
  for (const [row, url, bundle] of [
    [remote('claude', bridge), claudeUrl, 'com.anthropic.claudefordesktop'],
    [remote('claude', thread, { bridgeSessionId: bridge }), claudeUrl, 'com.anthropic.claudefordesktop'],
    [remote('codex', thread, { app: false, machineName: 'not-a-codex-host-id' }), codexUrl, 'com.openai.codex'],
    [remote('codex', thread, { codexHostId: 'remote-control:env_windows' }), codexUrl + '?hostId=remote-control%3Aenv_windows', 'com.openai.codex'],
  ]) {
    for (const platform of ['darwin', 'win32']) {
      const calls = [];
      const result = await jumpTo(row, { platform, run: async (cmd, args) => { calls.push([cmd, args]); } });
      assert.deepEqual(result, { ok: true, target: row.tool + '-remote' });
      assert.equal(calls.length, 1);
      if (platform === 'darwin') assert.deepEqual(calls[0], ['open', ['-b', bundle, url]]);
      else {
        assert.equal(calls[0][0], 'powershell.exe');
        assert.equal(calls[0][1].at(-1), "Start-Process -ErrorAction Stop -FilePath '" + url + "'");
      }
    }
  }
  assert.equal(remoteSessionUrl(remote('claude', 'cse_0123456789')), 'claude://claude.ai/code/cse_0123456789');
});

test('missing or malformed remote IDs never open a terminal, generic app, URL supplied by a peer, or workbench', async () => {
  for (const row of [remote('claude', thread), remote('claude', bridge + '?q=send'), remote('codex', thread + '&hostId=other'),
    remote('claude', thread, { bridgeSessionId: 'https://example.com/chat' })]) {
    let calls = 0;
    assert.equal(remoteSessionUrl({ ...row, url: 'https://example.com', cwd: '/tmp' }), null);
    assert.equal((await jumpTo(row, { platform: 'win32', run: () => { calls++; } })).ok, false);
    assert.equal(calls, 0);
  }
  let calls = 0;
  const result = await jumpTo(remote('claude', bridge), { platform: 'darwin', run: async () => { calls++; throw Error('missing app'); } });
  assert.equal(result.ok, false); assert.match(result.error, /本机无法打开 Claude/); assert.equal(calls, 1);
});

test('paired Claude tasks carry only a verified bridge mapping, and a matching sidebar row is shown once', t => {
  const dir = temp(t), claudeHome = path.join(dir, 'claude'), sessions = path.join(claudeHome, 'sessions'), now = Date.now();
  fs.mkdirSync(sessions, { recursive: true });
  const write = (name, id) => fs.writeFileSync(path.join(sessions, name), JSON.stringify({ sessionId: thread, bridgeSessionId: id, other: 'private-marker' }));
  write('1234.json', bridge); write('ignore.json', 'session_ignored');
  recordClaudeHook(dir, { session_id: thread, hook_event_name: 'UserPromptSubmit', cwd: '/tmp/project' }, now);
  const sender = new AgentBoard({ dataDir: dir, claudeHome });
  assert.equal(sender.localRows(now)[0].bridgeSessionId, undefined);
  const snapshot = localSnapshot(sender.localRows(now, { peerOnly: true }), { name: 'PC', platform: 'win32', at: now });
  assert.equal(snapshot.sessions[0].bridgeSessionId, bridge);
  assert.ok(!JSON.stringify(snapshot).includes('private-marker'));
  const direction = { id: 'test-direction', key: Buffer.alloc(32, 7) };
  const received = unseal(seal(snapshot, direction), direction, now);
  const receiver = new AgentBoard({ dataDir: dir });
  receiver.remote = { rows: () => remoteRows(received, 'pc', now) };
  const sidebar = remote('claude', bridge, { id: 'remote:claude-desktop:fixture', state: 'running' });
  receiver.claudeDesktop = { rows: () => [sidebar] };
  assert.deepEqual(receiver.remoteRows(now).map(r => [r.id, remoteSessionUrl(r)]), [
    ['remote:pc:claude:' + thread, 'claude://claude.ai/code/' + bridge],
  ]);
  receiver.remote.rows = () => remoteRows(received, 'pc', now, true);
  assert.deepEqual(receiver.remoteRows(now).map(r => r.id), [sidebar.id]);
  write('5678.json', 'session_conflicting'); assert.equal(readClaudeBridgeIds(claudeHome).get(thread), null);
  fs.rmSync(path.join(sessions, '1234.json')); write('5678.json', 'not-a-bridge');
  assert.equal(readClaudeBridgeIds(claudeHome).size, 0);
  assert.equal(sender.localRows(now, { peerOnly: true })[0].bridgeSessionId, undefined);
});

test('the jump API resolves its own row and opens the workbench only for an explicit details request', async t => {
  const dir = temp(t), opened = [], workbench = [];
  const d = createDispatcher({ dataDir: dir, claudeHome: dir, monitor: false, autoRefresh: false,
    agentJump: row => jumpTo(row, { platform: 'darwin', run: async (_cmd, args) => { opened.push(args.at(-1)); } }),
    onOpenWorkbench: id => { workbench.push(id); return true; } });
  t.after(() => d.close());
  const row = remote('claude', bridge, { id: 'remote:claude-desktop:fixture', state: 'running' });
  d.agents.claudeDesktop = { rows: () => [row], close() {} };
  const post = async (route, body) => JSON.parse((await d.dispatch(route, { method: 'POST', body })).body);
  assert.equal((await post('/api/agents/jump', { id: row.id, url: 'https://example.com' })).target, 'claude-remote');
  assert.deepEqual(workbench, []);
  assert.deepEqual(opened, ['claude://claude.ai/code/' + bridge]);
  assert.equal((await post('/api/workbench/open', { id: row.id })).opened, true);
  assert.deepEqual(workbench, [row.id]);
  d.agents.claudeDesktop.rows = () => [];
  assert.equal((await post('/api/agents/jump', { id: row.id })).ok, false);
  assert.equal(opened.length, 1);
});
