import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
import test from 'node:test';
import { AgentBoard } from '../runtime/agents/board.mjs';
import { hookEvent, recordAntigravity } from '../runtime/agents/antigravity.mjs';
import { AntigravityQuota, agyExecutable, geminiQuota } from '../runtime/quota/antigravity.mjs';
import { configureAntigravity } from '../scripts/manage-antigravity.mjs';
import { hookCommand } from '../runtime/agents/hook-command.mjs';

const id = 'a1234567-1234-4321-9876-0123456789ab';
const base = { conversationId: id, cwd: '/work/example', modelName: 'gemini-4-neon-high', lastUserInput: 'private user text' };
const now = Date.now();
const later = new Date(now + 300000).toISOString();
function temp(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'whale-agy-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}
function usage() {
  return { status: 'SUCCESS', command: { name: 'usage', data: { groups: [
    { name: 'Claude and GPT models', buckets: [{ id: '3p-weekly', window: 'weekly', remaining_fraction: 0.1 }] },
    { name: 'Gemini Models', buckets: [
      { id: 'gemini-5h', window: '5h', remaining_fraction: 1 },
      { id: 'gemini-weekly', window: 'weekly', remaining_fraction: 0.875, reset_time: later },
    ] },
  ] } } };
}

test('Antigravity labels follow title edits, workspace metadata and workspace-less sessions', t => {
  const dataDir = temp(t), geminiHome = temp(t), dir = path.join(geminiHome, 'antigravity-cli');
  fs.mkdirSync(dir);
  const db = new DatabaseSync(path.join(dir, 'conversation_summaries.db'));
  let at = now;
  try {
    db.exec('CREATE TABLE conversation_summaries (conversation_id TEXT PRIMARY KEY, title TEXT, workspace_uris TEXT, preview TEXT)');
    db.prepare('INSERT INTO conversation_summaries VALUES (?, ?, ?, ?)').run(id, 'Neon chat', '', 'private prompt');
    const board = new AgentBoard({ dataDir, geminiHome, now: () => at });
    recordAntigravity(dataDir, hookEvent({ ...base, cwd: '', hookEventName: 'PreInvocation' }, at));
    const row = () => board.rows()[0];
    assert.deepEqual([row().title, row().projectName, row().modelLabel], ['Neon chat', '', 'Gemini 4 Neon (high)']);
    db.prepare('UPDATE conversation_summaries SET title = ?, workspace_uris = ?').run('', JSON.stringify([pathToFileURL(path.join(dir, 'test project')).href]));
    at += 6000;
    assert.deepEqual([row().title, row().projectName], ['', 'test project']);
    db.exec('DROP TABLE conversation_summaries');
    at += 6000;
    assert.deepEqual([row().title, row().projectName, row().modelLabel], ['', '', 'Gemini 4 Neon (high)']);
    for (const [client, title, date] of [['antigravity-cli', 'Old title', '2026-01-01'], ['antigravity', 'New title', '2026-01-02']]) {
      const clientDir = path.join(geminiHome, client);
      fs.mkdirSync(clientDir, { recursive: true });
      const mirror = new DatabaseSync(path.join(clientDir, 'conversation_summaries.db'));
      try {
        mirror.exec('CREATE TABLE conversation_summaries (conversation_id, title, workspace_uris, last_modified_time)');
        mirror.prepare('INSERT INTO conversation_summaries VALUES (?, ?, ?, ?)').run(id, title, '', date);
      } finally { mirror.close(); }
    }
    at += 6000;
    assert.equal(row().chatTitle, 'New title');
  } finally { db.close(); }
});

test('Antigravity states share the Codex board without retaining conversation content', t => {
  const dataDir = temp(t);
  let at = now;
  const board = new AgentBoard({ dataDir, now: () => at });
  board.codexSession({ sessionId: 'codex-one', cwd: '/work/app', state: 'running', activeAt: now, since: now });
  const save = (name, extra = {}) => recordAntigravity(dataDir, hookEvent({ ...base, hookEventName: name, ...extra }, ++at));
  save('SessionStart'); save('PreInvocation');
  assert.deepEqual(board.rows().map(row => row.tool).sort(), ['antigravity', 'codex']);
  const find = () => board.find('antigravity:' + id);
  assert.equal(find().modelLabel, 'Gemini 4 Neon (high)');
  assert.equal(find().state, 'running');
  save('PreToolUse', { toolName: 'ask_question' }); assert.equal(find().state, 'question');
  save('PostToolUse', { toolName: 'ask_question' }); assert.equal(find().state, 'running');
  save('Stop', { fullyIdle: false, terminationReason: 'NO_TOOL_CALL' }); assert.equal(find().state, 'running');
  assert.equal(save('Stop', { fullyIdle: true }).state, 'done');
  assert.equal(save('Stop', { fullyIdle: true }), null);
  save('PreInvocation'); save('Stop', { terminationReason: 'ERROR' }); assert.equal(find().state, 'failed');
  save('PreInvocation'); save('Stop', { terminationReason: 'USER_CANCELED' }); assert.equal(find().state, 'aborted');
  assert.equal(hookEvent({ ...base, conversationId: '../other', hookEventName: 'Stop' }), null);
  assert.equal(hookEvent({ ...base, hookEventName: 'PreToolUse', toolName: 'read_file' }), null);
  assert.doesNotMatch(fs.readFileSync(path.join(dataDir, 'antigravity', 'sessions', id + '.json'), 'utf8'), /private user text|lastUserInput/);
  assert.equal(recordAntigravity(dataDir, hookEvent({ ...base, hookEventName: 'PreInvocation' }, now - 1)), null);
  assert.equal(board.hide('antigravity:' + id), true);
  assert.equal(board.rows().some(row => row.tool === 'antigravity'), false);
  save('PreInvocation');
  assert.equal(board.rows().some(row => row.tool === 'antigravity'), true);
});

test('Google quota uses the Gemini group, handles missing resets and shares concurrent refreshes', async () => {
  let at = now, calls = 0, result = usage();
  const quota = new AntigravityQuota({ now: () => at, read: async () => { calls++; return result; } });
  await Promise.all([quota.refresh(), quota.refresh(true)]);
  assert.equal(calls, 1);
  assert.equal(quota.view().fiveHour.remainingPercent, 100);
  assert.equal(quota.view().fiveHour.resetsAt, null);
  assert.equal(quota.view().sevenDay.remainingPercent, 87.5);
  at += 300001;
  assert.equal(quota.view().sevenDay, null);
  result = { status: 'ERROR' }; await quota.refresh();
  assert.equal(quota.view().available, false);
  assert.ok(quota.view().error);
  const invalid = usage(); invalid.command.data.groups.pop();
  assert.throws(() => geminiQuota(invalid, now));
  const depleted = usage(); depleted.command.data.groups[1].buckets[0].remaining_fraction = 0;
  assert.equal(geminiQuota(depleted, now).fiveHour.remainingPercent, 0);
});

test('install preserves other hooks, repeats cleanly, and removes only its own entry', t => {
  const dataDir = temp(t), configDir = path.join(dataDir, 'Google 用户');
  fs.mkdirSync(configDir);
  const file = path.join(configDir, 'hooks.json');
  const other = { custom: { enabled: false, Stop: [{ type: 'command', command: 'my-command' }] } };
  fs.writeFileSync(file, JSON.stringify(other));
  const options = { dataDir, configDir, root: path.join(dataDir, "鲸鱼's folder") };
  configureAntigravity('install', options);
  const installed = fs.readFileSync(file, 'utf8');
  configureAntigravity('install', options);
  assert.equal(fs.readFileSync(file, 'utf8'), installed);
  assert.deepEqual(JSON.parse(installed).custom, other.custom);
  assert.equal(JSON.parse(installed)['bigfatfish-task-monitor'].Stop.length, 1);
  configureAntigravity('uninstall', options);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), other);
  assert.equal(configureAntigravity('uninstall', options), false);
  fs.writeFileSync(file, '{bad');
  assert.throws(() => configureAntigravity('install', options));
  assert.equal(fs.readFileSync(file, 'utf8'), '{bad');
});

test('Windows uses the official CLI location and literal paths for hook arguments', () => {
  const bin = 'C:\\Users\\测试\\AppData\\Local\\agy\\bin\\agy.exe';
  assert.equal(agyExecutable({ platform: 'win32', home: 'C:\\Users\\测试', env: {}, exists: file => file === bin }), bin);
  const cmd = hookCommand(['C:\\Program Files\\node.exe', "C:\\鲸鱼's & fish\\hook.mjs"], 'win32');
  const decoded = Buffer.from(cmd.split(' ').at(-1), 'base64').toString('utf16le');
  assert.ok(decoded.includes("& 'C:\\Program Files\\node.exe' 'C:\\鲸鱼''s & fish\\hook.mjs'"));
});
