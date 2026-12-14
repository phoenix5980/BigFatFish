import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { CLAUDE_HOME, readJson } from '../paths.mjs';

const exec = promisify(execFile);
const MINUTE = 60000, INTERVAL = 5 * MINUTE, MAX_CACHE_AGE = 60 * MINUTE;
const UNAVAILABLE = '暂时无法查询 Claude 额度，请检查 Claude Code 的订阅登录和网络';
const CACHED = 'Claude 暂时只返回上次取得的额度';
const MISSING_CLI = '请安装 Claude Code CLI 后刷新额度';
const SUBSCRIPTION_LOGIN = '请用订阅账户登录 Claude Code';

export function claudeExecutable({ platform = process.platform, home = os.homedir(), env = process.env, exists = fs.existsSync } = {}) {
  const win = platform === 'win32', paths = win ? path.win32 : path.posix;
  const name = win ? 'claude.exe' : 'claude';
  const dirs = [paths.join(home, '.local', 'bin'), ...(env.PATH || env.Path || '').split(paths.delimiter)];
  if (platform === 'darwin') dirs.push('/opt/homebrew/bin', '/usr/local/bin');
  if (win && env.LOCALAPPDATA) dirs.push(paths.join(env.LOCALAPPDATA, 'Microsoft', 'WinGet', 'Links'));
  if (win && env.APPDATA) dirs.push(paths.join(env.APPDATA, 'npm'));
  const candidates = [];
  for (const dir of dirs) {
    if (!paths.isAbsolute(dir)) continue;
    candidates.push(paths.join(dir, name));
    if (win) candidates.push(paths.join(dir, 'node_modules', '@anthropic-ai', 'claude-code', 'bin', name));
  }
  return candidates.find(exists);
}

// /usage writes an account-bound, timestamped numerical report. Its terminal
// text is localized and rounds reset times. Keep only the two account windows.
export function cachedClaudeQuota(profile, now) {
  const cache = profile?.cachedUsageUtilization, observedAt = cache?.fetchedAtMs;
  if (!cache?.accountUuid || cache.accountUuid !== profile?.oauthAccount?.accountUuid ||
      !Number.isSafeInteger(observedAt) || observedAt <= 0 || observedAt > now + MINUTE || now - observedAt > MAX_CACHE_AGE) return null;
  const data = cache.utilization;
  function window(key, kind) {
    const entry = data?.[key] ?? (Array.isArray(data?.limits) && data.limits.find(item => item?.kind === kind));
    const usedPercent = entry?.utilization ?? entry?.percent;
    if (!Number.isFinite(usedPercent) || usedPercent < 0 || usedPercent > 100) return null;
    // An unused window can have a measured percentage but no reset scheduled.
    if (entry.resets_at === null) return { usedPercent, resetsAt: null };
    const resetsAt = typeof entry.resets_at === 'string' ? Date.parse(entry.resets_at) : NaN;
    return Number.isFinite(resetsAt) && resetsAt > now ? { usedPercent, resetsAt } : null;
  }
  const fiveHour = window('five_hour', 'session'), sevenDay = window('seven_day', 'weekly_all');
  return fiveHour || sevenDay ? { source: 'claude-usage', observedAt, fiveHour, sevenDay } : null;
}

async function runClaude(args, { binary, env, signal }) {
  const job = exec(binary, args, { env, cwd: os.tmpdir(), signal, timeout: 20000, maxBuffer: 512 * 1024, windowsHide: true });
  job.child.stdin?.end();
  return JSON.parse((await job).stdout);
}

export async function queryClaudeUsage({ claudeHome, signal }, { binary = claudeExecutable(), run = runClaude } = {}) {
  if (!binary) throw new Error(MISSING_CLI);
  const custom = process.env.CLAUDE_CONFIG_DIR || claudeHome !== path.join(os.homedir(), '.claude');
  const env = custom ? { ...process.env, CLAUDE_CONFIG_DIR: claudeHome } : process.env;
  const config = path.join(custom ? claudeHome : os.homedir(), '.claude.json');
  const options = { binary, env, signal };
  let auth;
  try { auth = await run(['auth', 'status', '--json'], options); } catch { throw new Error(UNAVAILABLE); }
  if (!auth.loggedIn || auth.authMethod !== 'claude.ai' || auth.apiProvider !== 'firstParty') throw new Error(SUBSCRIPTION_LOGIN);

  const started = Date.now();
  let success = false;
  try {
    // Built-in local command only. Safe mode skips user hooks, skills and MCP,
    // so checking the quota doesn't create a task or a completion notification.
    const result = await run(['-p', '--safe-mode', '--no-session-persistence', '--strict-mcp-config', '--tools', '', '--output-format', 'json', '/usage'], options);
    success = result.type === 'result' && result.subtype === 'success' && !result.is_error &&
      result.num_turns === 0 && result.total_cost_usd === 0;
  } catch { /* The CLI may still have a last-known report for the active account. */ }
  const snapshot = cachedClaudeQuota(readJson(config, null), Date.now());
  if (!snapshot) throw new Error(UNAVAILABLE);
  return { snapshot, stale: !success || snapshot.observedAt < started };
}

export class ClaudeQuota {
  constructor({ claudeHome = CLAUDE_HOME, enabled, read = queryClaudeUsage, now = Date.now }) {
    this.claudeHome = claudeHome; this.enabled = enabled; this.read = read; this.now = now;
    this.last = null; this.error = ''; this.dueAt = 0; this.pending = null; this.controller = null;
  }
  get snapshot() {
    return this.last && this.now() - this.last.observedAt <= MAX_CACHE_AGE ? this.last : null;
  }
  refresh(force = false) {
    if (!this.enabled()) { this.reset(); return; }
    if (this.pending) return this.pending;
    const now = this.now();
    if (!force && now < this.dueAt) return;
    this.dueAt = now + INTERVAL;
    const controller = new AbortController();
    this.controller = controller;
    this.pending = Promise.resolve().then(() => this.read({ claudeHome: this.claudeHome, signal: controller.signal })).then(({ snapshot, stale }) => {
      if (controller.signal.aborted) return;
      this.last = snapshot; this.error = stale ? CACHED : '';
      // On the first minute tick after a known reset, query the new window.
      for (const window of [snapshot.fiveHour, snapshot.sevenDay]) {
        if (window?.resetsAt > this.now()) this.dueAt = Math.min(this.dueAt, window.resetsAt);
      }
    }).catch(error => {
      if (controller.signal.aborted) return;
      this.last = null;
      this.error = [MISSING_CLI, SUBSCRIPTION_LOGIN].includes(error?.message) ? error.message : UNAVAILABLE;
    }).finally(() => {
      if (this.controller === controller) { this.pending = null; this.controller = null; }
    });
    return this.pending;
  }
  reset() {
    this.controller?.abort(); this.controller = null; this.pending = null;
    this.last = null; this.error = ''; this.dueAt = 0;
  }
}
