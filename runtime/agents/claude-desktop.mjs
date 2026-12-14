import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createHash } from 'node:crypto';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { readClaudeCache } from './claude-desktop-cache.mjs';
import { readJson, writeJson } from '../paths.mjs';
import { COLOR, label } from './row.mjs';
import { STALE_MS, KEEP_MS } from './peer-snapshot.mjs';
import { isClaudeBridgeId } from './remote-links.mjs';

const machineKey = (org, id) => createHash('sha256').update(org + '\0' + id).digest('hex').slice(0, 24);
const namesFile = dataDir => path.join(dataDir, 'peer-sessions', 'claude-machine-names.json');

export function nameClaudeMachine(dataDir, key, name) {
  if (!/^[a-f0-9]{24}$/.test(key) || !label(name)) throw new Error('需要设备标识和显示名称');
  writeJson(namesFile(dataDir), { ...readJson(namesFile(dataDir), {}), [key]: label(name).slice(0, 80) });
}
function taskState(s) {
  const bucket = s.status_bucket, worker = s.worker_status;
  if (['requires_permission', 'permission_required'].includes(worker)) return 'permission';
  if (['requires_input', 'waiting_for_input'].includes(worker) || bucket === 'blocked') return 'waiting';
  if (worker === 'failed' || s.session_status === 'failed') return 'failed';
  if (worker === 'running' || bucket === 'working' || s.session_status === 'running') return 'running';
  if (bucket === 'completed' || bucket === 'review_ready') return 'done';
  if (worker === 'idle' || s.session_status === 'idle') return 'idle';
  return 'connected';
}
function projectName(s) {
  const name = label(s.project_name), sources = s.session_context?.sources;
  if (name) return name;
  const repo = Array.isArray(sources) && sources.find(source => source?.type === 'git_repository');
  if (typeof repo?.url !== 'string') return '';
  try { return label(new URL(repo.url).pathname.split('/').filter(Boolean).at(-1)).replace(/\.git$/i, ''); }
  catch { return ''; }
}
// Use the sidebar list only. Each page's query timestamp is the time Claude
// observed the statuses. Reading the same cached value again is not a heartbeat.
export function claudeSidebarRows(cache, names = {}, localMachineIds = '') {
  const localIds = new Set((Array.isArray(localMachineIds) || localMachineIds instanceof Set ? [...localMachineIds] : [localMachineIds]).filter(Boolean));
  const queries = cache?.clientState?.queries;
  if (!Array.isArray(queries)) return [];
  const lists = queries.filter(q => q?.queryKey?.[0] === 'sessions_api_list_sessions' && q.queryKey[1]?.orgUuid &&
    Array.isArray(q.state?.data?.pages) && Number.isSafeInteger(q.state.dataUpdatedAt));
  const orgs = new Set(lists.map(q => q.queryKey[1].orgUuid));
  const account = queries.filter(q => q?.queryKey?.[0] === 'current_account' && typeof q.queryKey[1] === 'string')
    .sort((a, b) => b.state?.dataUpdatedAt - a.state?.dataUpdatedAt)[0];
  if (account && !account.state?.data) return [];
  const org = account?.queryKey[1] ?? (orgs.size === 1 ? lists[0].queryKey[1].orgUuid : null);
  if (typeof org !== 'string') return [];
  const query = lists.filter(q => q.queryKey[1].orgUuid === org && (!Array.isArray(q.queryKey[1].statuses) || q.queryKey[1].statuses.includes('active')))
    .sort((a, b) => b.state.dataUpdatedAt - a.state.dataUpdatedAt)[0];
  if (!query) return [];
  const observed = query.state.dataUpdatedAt, rows = new Map();
  for (const page of query.state.data.pages) {
    for (const s of Array.isArray(page?.data) ? page.data : []) {
      if (!isClaudeBridgeId(s?.id) || s.environment_kind !== 'bridge' || s.connection_status !== 'connected' ||
          ['archived', 'deleted'].includes(s.lifecycle_status) || rows.has(s.id)) continue;
      const tag = Array.isArray(s.tags) && s.tags.find(t => typeof t === 'string' && /^machine-id:[\w-]{1,128}$/.test(t));
      const machine = tag ? tag.slice('machine-id:'.length) : '';
      if (machine && localIds.has(machine)) continue; // The local hooks own this device's rows.
      const key = machine ? machineKey(org, machine) : '';
      const name = label(names?.[key]), state = taskState(s), title = label(s.title);
      const time = Date.parse(s.updated_at);
      const activeAt = time > 0 && time <= observed ? time : observed;
      rows.set(s.id, {
        id: 'remote:claude-desktop:' + machineKey(org, s.id), sessionId: s.id,
        source: 'remote', remoteVia: 'claude-desktop', desktopMachineKey: key, tool: 'claude',
        machineName: name, machineLabel: name || 'Claude Remote', remoteAt: observed,
        chatTitle: title, projectName: projectName(s), modelLabel: label(s.session_context?.model) || 'Claude',
        state, lastState: state, color: COLOR[state] || (state === 'waiting' ? 'yellow' : 'gray'),
        since: activeAt, activeAt, key: [state, activeAt, title].join(':'), tokens: null, contextPercent: null,
      });
    }
  }
  return [...rows.values()];
}

function indexedDir(home) { return path.join(home, 'IndexedDB', 'https_claude.ai_0.indexeddb.leveldb'); }
function locate(appData) {
  const direct = indexedDir(path.join(appData, 'Claude'));
  if (fs.existsSync(path.join(direct, 'CURRENT')) || process.platform !== 'win32' || !process.env.LOCALAPPDATA) return direct;
  const packages = path.join(process.env.LOCALAPPDATA, 'Packages');
  if (fs.existsSync(packages)) {
    for (const name of fs.readdirSync(packages).filter(n => /^Claude_[\w]+$/i.test(n))) {
      const folder = indexedDir(path.join(packages, name, 'LocalCache', 'Roaming', 'Claude'));
      if (fs.existsSync(path.join(folder, 'CURRENT'))) return folder;
    }
  }
  return direct;
}

export class ClaudeDesktopSessions {
  constructor(appData, dataDir) {
    this.snapshot = [];
    this.worker = new Worker(new URL(import.meta.url), { workerData: { appData, dataDir }, execArgv: [] });
    this.worker.on('message', rows => { this.snapshot = rows; });
    this.worker.on('error', () => { this.snapshot = []; });
    this.worker.unref();
  }
  rows(now) {
    return this.snapshot.flatMap(row => {
      const age = now - row.remoteAt;
      if (age < -30_000 || age >= KEEP_MS) return [];
      return age >= STALE_MS ? [{ ...row, state: 'unconfirmed', color: 'gray' }] : [row];
    });
  }
  close() { return this.worker.terminate(); }
}

if (!isMainThread && workerData?.appData && parentPort) {
  const { appData, dataDir } = workerData;
  const cliFile = path.join(process.env.CLAUDE_CONFIG_DIR || os.homedir(), '.claude.json');
  let stamp = '', aliasStamp = '', lastFolder = '', cliStamp, machines = [];
  function poll() {
    try {
      const folder = locate(appData), aliases = readJson(namesFile(dataDir), {});
      try {
        const stat = fs.statSync(cliFile, { throwIfNoEntry: false });
        if (stat?.mtimeMs !== cliStamp) {
          const cli = stat?.isFile() && stat.size <= 16 * 1024 * 1024 ? readJson(cliFile, {}) : {};
          machines = [...new Set([label(cli.machineID), label(cli.remoteControlMachineId)].filter(Boolean))];
          cliStamp = stat?.mtimeMs;
        }
      } catch { machines = []; cliStamp = undefined; }
      const names = JSON.stringify([aliases, machines]);
      const result = readClaudeCache(folder, names === aliasStamp && folder === lastFolder ? stamp : '');
      if ('cache' in result) parentPort.postMessage(claudeSidebarRows(result.cache, aliases, machines));
      stamp = result.signature; aliasStamp = names; lastFolder = folder;
    } catch {
      if (stamp) parentPort.postMessage([]);
      stamp = '';
    }
  }
  poll();
  setInterval(poll, 5000);
}
