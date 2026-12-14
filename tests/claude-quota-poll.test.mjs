import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { claudeSubscription, saveClaudeUsage } from '../runtime/claude-usage.mjs';
import { createDispatcher } from '../runtime/dispatcher.mjs';
import { cachedClaudeQuota, claudeExecutable, ClaudeQuota, queryClaudeUsage } from '../runtime/quota/claude.mjs';

const MINUTE = 60000;
function report(at, shortReset = at + 5 * 60 * MINUTE) {
  return { source: 'claude-usage', observedAt: at, fiveHour: { usedPercent: 53, resetsAt: shortReset },
    sevenDay: { usedPercent: 2, resetsAt: at + 7 * 24 * 60 * MINUTE } };
}
function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'whale-claude-quota-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('Claude usage accepts the signed-in account and original fetch time, and selects the all-model weekly quota', () => {
  const at = Date.now(), end = new Date(at + 5 * MINUTE).toISOString();
  const utilization = { five_hour: { utilization: 0, resets_at: null }, limits: [
    { kind: 'weekly_scoped', percent: 77, resets_at: end }, { kind: 'weekly_all', percent: 2, resets_at: end }] };
  const cache = { accountUuid: 'fixture-user', fetchedAtMs: at, utilization };
  const profile = { oauthAccount: { accountUuid: 'fixture-user' }, cachedUsageUtilization: cache };
  const read = () => cachedClaudeQuota(profile, at + MINUTE);
  assert.deepEqual(read(), { source: 'claude-usage', observedAt: at, fiveHour: { usedPercent: 0, resetsAt: null },
    sevenDay: { usedPercent: 2, resetsAt: Date.parse(end) } });
  utilization.five_hour.utilization = null;
  assert.equal(read().fiveHour, null);
  utilization.seven_day = { utilization: 100, resets_at: end };
  assert.equal(read().sevenDay.usedPercent, 100);
  utilization.seven_day.resets_at = new Date(at).toISOString();
  assert.equal(read(), null, 'an expired cycle or missing percentage never implies full quota');
  utilization.seven_day.resets_at = end;
  profile.oauthAccount.accountUuid = 'different-user';
  assert.equal(read(), null);
  profile.oauthAccount.accountUuid = cache.accountUuid;
  cache.fetchedAtMs = at - 60 * MINUTE;
  assert.equal(read(), null);
  cache.fetchedAtMs = at + 3 * MINUTE;
  assert.equal(read(), null);
});

test('Claude CLI discovery handles a desktop PATH and native Windows directories with spaces', () => {
  const winHome = 'C:/Users/Test User', native = path.win32.join(winHome, '.local', 'bin', 'claude.exe');
  assert.equal(claudeExecutable({ platform: 'win32', home: winHome, env: {}, exists: file => file === native }), native);
  const fromPath = path.win32.join('D:/My Tools', 'claude.exe');
  assert.equal(claudeExecutable({ platform: 'win32', home: winHome, env: { Path: ';relative;D:/My Tools' }, exists: file => file === fromPath }), fromPath);
  const npmBin = path.win32.join('C:/Users/Test User/AppData/Roaming/npm', 'node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe');
  assert.equal(claudeExecutable({ platform: 'win32', home: winHome, env: { APPDATA: 'C:/Users/Test User/AppData/Roaming' }, exists: file => file === npmBin }), npmBin);
  assert.equal(claudeExecutable({ platform: 'darwin', home: '/Users/test', env: { PATH: '.' }, exists: f => f === '/opt/homebrew/bin/claude' }), '/opt/homebrew/bin/claude');
  assert.equal(claudeExecutable({ platform: 'darwin', home: '/Users/test', env: { PATH: '.' }, exists: f => f === 'claude' }), undefined);
});

test('the collector runs only the built-in usage command for subscription login and preserves the CLI cache date on failure', async t => {
  const claudeHome = tempDir(t), file = path.join(claudeHome, '.claude.json'), calls = [];
  const auth = { loggedIn: true, authMethod: 'claude.ai', apiProvider: 'firstParty' };
  const profile = { oauthAccount: { accountUuid: 'fixture' }, cachedUsageUtilization: { accountUuid: 'fixture',
    fetchedAtMs: 0, utilization: { seven_day: { utilization: 2, resets_at: new Date(Date.now() + 6 * 86400000).toISOString() } } } };
  let online = true;
  const run = async (args, { env }) => {
    assert.equal(env.CLAUDE_CONFIG_DIR, claudeHome);
    calls.push(args);
    if (args[0] === 'auth') return auth;
    if (!online) throw new Error('simulated network failure');
    const at = Date.now();
    profile.cachedUsageUtilization.fetchedAtMs = at;
    fs.writeFileSync(file, JSON.stringify(profile));
    return { type: 'result', subtype: 'success', num_turns: 0, total_cost_usd: 0 };
  };
  const query = () => queryClaudeUsage({ claudeHome }, { binary: 'fixture', run });
  const fresh = await query();
  assert.deepEqual(calls, [['auth', 'status', '--json'], ['-p', '--safe-mode', '--no-session-persistence', '--strict-mcp-config', '--tools', '', '--output-format', 'json', '/usage']]);
  assert.equal(fresh.stale, false);
  assert.equal(fresh.snapshot.sevenDay.usedPercent, 2);
  online = false;
  const cached = await query();
  assert.equal(cached.stale, true);
  assert.deepEqual(cached.snapshot, fresh.snapshot);
  auth.authMethod = 'api_key'; calls.length = 0;
  await assert.rejects(query, /订阅账户/);
  assert.deepEqual(calls, [['auth', 'status', '--json']]);
});

test('background polling coalesces callers, checks at reset, then waits five minutes between queries', async () => {
  const start = Date.now();
  let at = start, calls = 0;
  const first = Promise.withResolvers();
  const quota = new ClaudeQuota({ enabled: () => true, now: () => at, read: async () => {
    calls++;
    if (calls === 1) await first.promise;
    return { snapshot: report(at, calls === 1 ? at + 2 * MINUTE : undefined), stale: false };
  } });
  const pending = quota.refresh();
  assert.equal(quota.refresh(true), pending);
  first.resolve(); await pending;
  at += MINUTE; await quota.refresh();
  assert.equal(calls, 1);
  at += MINUTE; await quota.refresh();
  assert.equal(calls, 2);
  const afterReset = quota.snapshot.observedAt;
  at += 5 * MINUTE - 1; await quota.refresh();
  assert.equal(calls, 2);
  at++; await quota.refresh();
  assert.equal(calls, 3);
  assert.equal(quota.snapshot.observedAt, afterReset + 5 * MINUTE);
});

test('a cached response retains its age, a failed query hides private errors and opt-out cancels late results', async () => {
  let at = Date.now(), enabled = true, calls = 0, signal;
  const fetched = at - 50 * MINUTE, pending = Promise.withResolvers();
  const quota = new ClaudeQuota({ enabled: () => enabled, now: () => at, read: async options => {
    calls++;
    if (calls === 1) return { snapshot: report(fetched), stale: true };
    if (calls === 2) throw new Error('private server output');
    signal = options.signal;
    await pending.promise;
    return { snapshot: report(at), stale: false };
  } });
  await quota.refresh();
  assert.equal(quota.snapshot.observedAt, fetched);
  assert.match(quota.error, /上次/);
  at += 11 * MINUTE;
  assert.equal(quota.snapshot, null);
  await quota.refresh();
  assert.match(quota.error, /暂时无法查询/);
  const late = quota.refresh(true);
  await Promise.resolve();
  enabled = false;
  await quota.refresh(true);
  assert.equal(signal.aborted, true);
  pending.resolve(); await late;
  assert.equal(quota.snapshot, null);
  assert.equal(quota.error, '');
  assert.equal(calls, 3);
});

test('idle status-line updates cannot undo a newer weekly account reading after Remote use or reset', t => {
  const dir = tempDir(t), at = Math.floor(Date.now() / 1000) * 1000, account = report(at, at + 300 * MINUTE + 750);
  const shortEnd = Math.floor(account.fiveHour.resetsAt / 1000), longEnd = account.sevenDay.resetsAt / 1000;
  const push = (rates, when) => saveClaudeUsage(dir, { rate_limits: rates }, when);
  push({ seven_day: { used_percentage: 80, resets_at: longEnd - 100 } }, at - MINUTE);
  push({ five_hour: { used_percentage: 30, resets_at: shortEnd } }, at + 1000);
  const view = () => claudeSubscription(dir, at + MINUTE, { snapshot: account });
  assert.deepEqual([view().fiveHour.remainingPercent, view().sevenDay.remainingPercent], [47, 98]);
  assert.equal(view().observedAt, new Date(at).toISOString());
  push({ five_hour: { used_percentage: 60, resets_at: shortEnd }, seven_day: { used_percentage: 83, resets_at: longEnd - 100 } }, at + 2000);
  assert.deepEqual([view().fiveHour.remainingPercent, view().sevenDay.remainingPercent], [40, 98]);
  assert.equal(view().observedAt, new Date(at + 2000).toISOString());
});

test('the Claude manager refreshes all quota views without a local chat and honors a custom status line and removal', async t => {
  const dataDir = tempDir(t), claudeHome = path.join(dataDir, 'claude-home'), settings = path.join(claudeHome, 'settings.json');
  fs.mkdirSync(claudeHome); fs.writeFileSync(settings, JSON.stringify({ statusLine: { type: 'command', command: 'my-status' } }));
  let calls = 0;
  const dispatcher = createDispatcher({ dataDir, claudeHome, monitor: false, autoRefresh: false, claudeQuotaOptions: { read: async () => {
    calls++; return { snapshot: { ...report(Date.now()), fiveHour: { usedPercent: 0, resetsAt: null } }, stale: false };
  } } });
  t.after(() => dispatcher.close());
  const get = async (route, opts) => JSON.parse((await dispatcher.dispatch(route, opts)).body);
  const configure = action => get('/api/claude/integration', { method: 'POST', body: { action } });
  const refresh = () => get('/api/quotas?refresh=claude');
  await refresh(); assert.equal(calls, 0);
  assert.equal((await configure('install-hooks')).tracking, true);
  assert.equal(JSON.parse(fs.readFileSync(settings)).statusLine.command, 'my-status');
  const account = (await refresh()).accounts.find(a => a.id === 'claude');
  assert.equal(calls, 1);
  assert.deepEqual(account.windows.map(w => w.remainingPercent), [100, 98]);
  assert.equal(account.windows[0].resetsAt, null);
  assert.equal(account.lastActiveAt, null);
  const direct = await get('/api/claude/subscription');
  assert.equal(direct.source, 'claude-usage');
  assert.deepEqual((await get('/api/agents')).limits.claude, direct);
  assert.deepEqual((await get('/api/workbench/tasks')).limits.claude, direct);
  assert.equal((await get('/api/claude/last-turn')).available, false);
  assert.equal(fs.existsSync(path.join(dataDir, 'claude-subscription.json')), false);
  await configure('uninstall'); await refresh();
  assert.equal((await get('/api/claude/subscription')).available, false);
  assert.equal(calls, 1);
});
