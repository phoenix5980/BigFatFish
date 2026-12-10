import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { COLOR, label } from './row.mjs';
import { KEEP_MS, STALE_MS } from './peer-snapshot.mjs';
import { isCodexRemoteHost, isThreadUuid } from './remote-links.mjs';

const OWNER = 'electron-renderer-content-owner';
const SUMMARY = /^remote-thread-summaries-v([23]):(.+)$/;
const POLL_MS = 5000;
const parse = text => { try { return JSON.parse(text); } catch { return null; } };

// The catalog is shared by the desktop app. Scope every lookup to hosts the
// active account knows, including its other computers when the user changes tabs.
function ownedHosts(owner, get, summaries) {
  const hosts = new Map();
  if (typeof owner !== 'string' || !owner) return hosts;
  function add(id) {
    if (!isCodexRemoteHost(id)) return;
    if (!hosts.has(id)) hosts.set(id, { version: 0, chats: new Map() });
    return hosts.get(id);
  }
  const pref = name => get('electron-account-remote-preference:' + name + ':' + owner);
  add(pref('selected-remote-host-id'));
  for (const id of Object.keys(pref('remote-connection-auto-connect-by-host-id') || {})) add(id);
  for (const [key, rows] of summaries('electron-owner-atoms:' + owner)) {
    const match = SUMMARY.exec(key);
    if (!match || !Array.isArray(rows)) continue;
    const host = add(match[2]), version = Number(match[1]);
    if (!host || host.version >= version) continue;
    host.version = version; host.chats.clear();
    for (const r of rows) {
      if (r?.hostId !== match[2] || !isThreadUuid(r.conversationId) || r.parentThreadId || r.source?.subagent ||
          r.archived || r.isArchived || (r.threadSource && r.threadSource !== 'user')) continue;
      host.chats.set(r.conversationId, r);
    }
  }
  return hosts;
}

function accountHosts(home) {
  const file = path.join(home, '.codex-global-state.sqlite');
  if (!fs.existsSync(file)) {
    const state = parse(fs.readFileSync(path.join(home, '.codex-global-state.json'), 'utf8'));
    return ownedHosts(state?.[OWNER], key => state[key], scope => Object.entries(state[scope] || {}));
  }
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    db.exec('BEGIN');
    const setting = db.prepare("SELECT value FROM settings WHERE scope = 'global' AND key = ?");
    const get = key => parse(setting.get(key)?.value);
    return ownedHosts(get(OWNER), get, scope => db.prepare(
      "SELECT key, value FROM settings WHERE scope = ? AND key GLOB 'remote-thread-summaries-v[23]:remote-control:*'"
    ).all(scope).map(r => [r.key, parse(r.value)]));
  } finally { db.close(); }
}

function runtimeState(status) {
  if (status?.type === 'idle') return 'idle';
  if (status?.type === 'systemError') return 'failed';
  if (status?.type !== 'active') return null;
  const flags = Array.isArray(status.activeFlags) ? status.activeFlags : [];
  if (flags.includes('waitingOnApproval')) return 'permission';
  if (flags.includes('waitingOnUserInput')) return 'question';
  return 'running';
}

function makeRow(hostId, id, title, cwd, updated, activity, summary, now) {
  if (!isThreadUuid(id) || !Number.isFinite(updated) || updated <= 0 || updated > now + 30000) return null;
  const activeAt = Number.isFinite(activity) && activity > 0 && activity <= now + 30000 ? activity : updated;
  const remoteAt = Math.max(updated, activeAt);
  if (now - remoteAt >= KEEP_MS) return null;
  // updatedAt describes the provider's record, never the time we read it.
  // A rename, an old snapshot or notLoaded cannot establish that a task is running.
  const at = summary?.updatedAt;
  const lastState = Number.isFinite(at) && at <= now + 30000 && at >= remoteAt - 1000 ? runtimeState(summary.threadRuntimeStatus) : null;
  const state = lastState && now - at < STALE_MS ? lastState : 'unconfirmed';
  const windows = typeof cwd === 'string' && /^(?:[a-z]:[\\/]|\\\\)/i.test(cwd);
  const platform = windows ? 'Windows' : typeof cwd === 'string' && cwd.startsWith('/Users/') ? 'Mac' : '';
  const hostLabel = (platform || 'Codex Remote') + ' · ' + hostId.split(':')[1].slice(-6);
  const chatTitle = label(title);
  const projectName = typeof cwd === 'string' ? label((windows ? path.win32 : path.posix).basename(cwd)) : '';
  return { id: 'remote:codex-desktop:' + hostId + ':' + id, sessionId: id, codexHostId: hostId,
    tool: 'codex', app: true, source: 'remote', remoteVia: 'codex-desktop', machinePlatform: platform, machineLabel: hostLabel,
    chatTitle, projectName, modelLabel: 'Codex', state, lastState, color: COLOR[state] || 'gray',
    remoteAt, activeAt, since: lastState ? at : activeAt, key: [activeAt, lastState, chatTitle].join(':'), tokens: null, contextPercent: null };
}

function fromSummaries(hostId, chats, now) {
  return [...chats.values()].map(s => makeRow(hostId, s.conversationId, s.title, s.cwd, s.updatedAt, s.updatedAt, s, now)).filter(Boolean);
}

// Prefer the release catalog. Development builds can have an independent,
// much older copy. Only use summaries for hosts that do not have a catalog yet.
function readRows(home, now) {
  const hosts = accountHosts(home);
  if (!hosts.size) return [];
  const file = ['codex.db', 'codex-dev.db'].map(name => path.join(home, 'sqlite', name)).find(name => fs.existsSync(name));
  const summaries = () => [...hosts].flatMap(([id, h]) => fromSummaries(id, h.chats, now));
  if (!file) return summaries();
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('local_thread_catalog','local_thread_catalog_hosts')").all();
    if (tables.length !== 2) return summaries();
    const indexed = new Map(db.prepare('SELECT host_id, host_kind FROM local_thread_catalog_hosts').all().map(r => [r.host_id, r.host_kind]));
    const cols = new Set(db.prepare('PRAGMA table_info(local_thread_catalog)').all().map(r => r.name));
    if (!['host_id', 'thread_id', 'display_title', 'cwd', 'source_updated_at', 'source_kind', 'missing_candidate'].every(key => cols.has(key))) return summaries();
    const recency = cols.has('source_recency_at') ? 'source_recency_at' : 'source_updated_at';
    const user = cols.has('thread_source') ? "AND (thread_source IS NULL OR thread_source = 'user')" : '';
    const chats = db.prepare(`SELECT thread_id, display_title, cwd, source_updated_at, ${recency} AS activity
      FROM local_thread_catalog WHERE host_id = ? AND missing_candidate = 0 ${user}
      AND lower(replace(coalesce(source_kind, ''), '_', '')) NOT LIKE 'subagent%'
      AND (source_updated_at >= ? OR ${recency} >= ?) ORDER BY ${recency} DESC`);
    const since = (now - KEEP_MS) / 1000;
    return [...hosts].flatMap(([id, h]) => {
      if (!indexed.has(id)) return fromSummaries(id, h.chats, now);
      if (indexed.get(id) !== 'remote-control') return [];
      return chats.all(id, since, since).map(r => makeRow(id, r.thread_id, r.display_title, r.cwd,
        Math.round(r.source_updated_at * 1000), Math.round(r.activity * 1000), h.chats.get(r.thread_id), now)).filter(Boolean);
    });
  } finally { db.close(); }
}

// Pairing identifies the machine and supplies hook events. The receiving
// desktop knows the native host ID. Only join them on an unambiguous chat.
export function mergeCodexRemoteRows(paired, desktop) {
  if (!desktop.length) return paired;
  const remaining = new Set(desktop);
  const rows = paired.map(peer => {
    if (peer.tool !== 'codex') return peer;
    const matches = desktop.filter(row => row.sessionId === peer.sessionId &&
      (!row.machinePlatform || !peer.machinePlatform || peer.machinePlatform === '远程' || row.machinePlatform === peer.machinePlatform));
    if (matches.length !== 1) return peer;
    const [row] = matches;
    remaining.delete(row);
    const status = peer.state === 'unconfirmed' && (row.state !== 'unconfirmed' || row.remoteAt > peer.remoteAt) ? row : peer;
    const title = row.remoteAt >= peer.activeAt ? row.chatTitle : peer.chatTitle;
    return { ...status, id: peer.id, catalogId: row.id, codexHostId: row.codexHostId,
      chatTitle: title || row.chatTitle || peer.chatTitle, projectName: row.projectName || peer.projectName,
      modelLabel: peer.modelLabel || row.modelLabel, machineName: peer.machineName, machineLabel: peer.machineLabel,
      activeAt: Math.max(row.activeAt, peer.activeAt), key: peer.key + ':' + row.key };
  });
  return rows.concat([...remaining]);
}

export class CodexDesktopSessions {
  constructor(home) { this.home = home; this.nextRead = 0; this.cached = []; }
  rows(now = Date.now()) {
    if (now >= this.nextRead || now < this.nextRead - POLL_MS) {
      this.nextRead = now + POLL_MS;
      try { this.cached = readRows(this.home, now); } catch { this.cached = []; }
    }
    return this.cached;
  }
}
