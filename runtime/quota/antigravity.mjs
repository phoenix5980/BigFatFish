import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { WINDOW_MINUTES } from './windows.mjs';

const exec = promisify(execFile);
const REFRESH_MS = 5 * 60000;
const NO_GROUP = 'Google 没有返回 Gemini 模型组的订阅额度';

export function agyExecutable({ platform = process.platform, home = os.homedir(), env = process.env, exists = fs.existsSync } = {}) {
  const paths = platform === 'win32' ? path.win32 : path.posix;
  const standard = platform === 'win32'
    ? paths.join(env.LOCALAPPDATA || paths.join(home, 'AppData', 'Local'), 'agy', 'bin', 'agy.exe')
    : paths.join(home, '.local', 'bin', 'agy');
  if (exists(standard)) return standard;
  const binary = platform === 'win32' ? 'agy.exe' : 'agy';
  for (const dir of (env.PATH || env.Path || '').split(paths.delimiter)) {
    if (paths.isAbsolute(dir) && exists(paths.join(dir, binary))) return paths.join(dir, binary);
  }
  return null;
}

export function geminiQuota(data, observedAt) {
  const groups = data?.command?.data?.groups;
  const group = Array.isArray(groups) && groups.find(item => Array.isArray(item?.buckets) &&
    (item.buckets.some(bucket => /^gemini-(?:weekly|5h)$/.test(bucket?.id)) || /^gemini models$/i.test(item.name)));
  if (data?.status !== 'SUCCESS' || data.command?.name !== 'usage' || !group) throw new Error(NO_GROUP);
  const snapshot = { observedAt, fiveHour: null, sevenDay: null };
  for (const bucket of group.buckets) {
    const key = { '5h': 'fiveHour', weekly: 'sevenDay' }[bucket?.window];
    const fraction = bucket?.remaining_fraction;
    if (!key || !Number.isFinite(fraction) || fraction < 0 || fraction > 1) continue;
    const reset = bucket.reset_time ? Date.parse(bucket.reset_time) : null;
    if (bucket.reset_time && !Number.isFinite(reset)) continue;
    // Google may return a full, unused window without a reset date.
    snapshot[key] = { remainingPercent: fraction * 100, usedPercent: (1 - fraction) * 100,
      windowMinutes: WINDOW_MINUTES[key], resetsAt: reset === null ? null : new Date(reset).toISOString() };
  }
  if (!snapshot.fiveHour && !snapshot.sevenDay) throw new Error(NO_GROUP);
  return snapshot;
}

async function readUsage() {
  const binary = agyExecutable();
  if (!binary) throw new Error('请安装 Antigravity CLI 1.5.22 或更新版本');
  try {
    const { stdout } = await exec(binary, ['usage', '--json'], { timeout: 15000, maxBuffer: 1024 * 1024, windowsHide: true });
    return JSON.parse(stdout);
  } catch {
    throw new Error('暂时读不到 Google 订阅，请用订阅账户登录 Antigravity CLI，并检查 agy usage --json');
  }
}

export class AntigravityQuota {
  constructor({ read = readUsage, now = Date.now } = {}) {
    this.read = read; this.now = now; this.attempted = -Infinity; this.pending = null; this.last = null; this.error = '';
  }
  refresh(force = false) {
    if (this.pending) return this.pending;
    if (!force && this.now() - this.attempted < REFRESH_MS) return;
    this.attempted = this.now();
    this.pending = Promise.resolve().then(() => this.read()).then(data => {
      this.last = geminiQuota(data, this.now()); this.error = '';
    }).catch(error => {
      this.last = null; this.error = error.message;
    }).finally(() => { this.pending = null; });
    return this.pending;
  }
  view() {
    const valid = window => window && (!window.resetsAt || Date.parse(window.resetsAt) > this.now()) ? window : null;
    const fiveHour = valid(this.last?.fiveHour), sevenDay = valid(this.last?.sevenDay);
    return { available: !!(fiveHour || sevenDay), observedAt: this.last ? new Date(this.last.observedAt).toISOString() : null,
      fiveHour, sevenDay, error: this.error };
  }
}
