import fs from 'node:fs';
import path from 'node:path';
import { readJson, writeJson } from '../paths.mjs';
import { agentRow } from './row.mjs';

const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const states = new Set(['idle', 'running', 'question', 'done', 'failed', 'aborted']);
const failures = new Set(['ERROR', 'MAX_INVOCATIONS', 'MAX_FORCED_INVOCATIONS', 'MAX_TOKEN_BUDGET_EXCEEDED']);
const plain = (value, max) => typeof value === 'string' ? value.replace(/[\x00-\x1f]/g, '').slice(0, max) : '';
const folder = dataDir => path.join(dataDir, 'antigravity', 'sessions');

// Extract the monitoring fields inside the hook process. Prompts, tool arguments,
// answers and transcript paths are never sent to the widget or written to disk.
export function hookEvent(input, at = Date.now()) {
  if (typeof input?.conversationId !== 'string' || !uuid.test(input.conversationId)) return null;
  let state;
  switch (input.hookEventName) {
    case 'SessionStart': state = 'idle'; break;
    case 'PreInvocation': state = 'running'; break;
    case 'PreToolUse':
    case 'PostToolUse':
      if (input.toolName !== 'ask_question') return null;
      state = input.hookEventName === 'PreToolUse' ? 'question' : 'running';
      break;
    case 'Stop':
      if (input.terminationReason === 'USER_CANCELED') state = 'aborted';
      else if (failures.has(input.terminationReason)) state = 'failed';
      else state = input.fullyIdle === false ? 'running' : 'done';
      break;
    default: return null;
  }
  return { sessionId: input.conversationId, state, at, model: plain(input.modelName, 100),
    cwd: plain(input.cwd || input.workspacePaths?.[0], 4096) };
}

export function modelLabel(model) {
  if (!model) return 'Gemini';
  return model.replace(/^gemini-(\d+(?:\.\d+)?)-([a-z]+)(?:-(low|medium|high|xhigh))?$/i,
    (_, version, name, effort) => 'Gemini ' + version + ' ' + name[0].toUpperCase() + name.slice(1) + (effort ? ' (' + effort + ')' : ''));
}

export function recordAntigravity(dataDir, event) {
  if (typeof event?.sessionId !== 'string' || !uuid.test(event.sessionId) || !states.has(event.state) || !Number.isSafeInteger(event.at)) return null;
  const file = path.join(folder(dataDir), event.sessionId.toLowerCase() + '.json');
  const prior = readJson(file, null);
  if (prior && (event.at < prior.activeAt || (event.at === prior.activeAt && event.state === prior.state) ||
      (event.state === 'idle' && ['running', 'question'].includes(prior.state)))) return null;
  const changed = prior?.state !== event.state;
  const record = { sessionId: event.sessionId.toLowerCase(), model: plain(event.model, 100) || prior?.model || '',
    cwd: plain(event.cwd, 4096) || prior?.cwd || '', state: event.state, activeAt: event.at, since: changed ? event.at : prior.since };
  writeJson(file, record);
  return changed ? record : null;
}

export function antigravityRows(dataDir, now, { staleMs, keepDoneMs, names: sessionNames }) {
  const dir = folder(dataDir), rows = [];
  let names;
  try { names = fs.readdirSync(dir); } catch { return rows; }
  for (const name of names) {
    if (!name.endsWith('.json') || !uuid.test(name.slice(0, -5))) continue;
    const file = path.join(dir, name);
    try {
      const entry = readJson(file, null);
      if (!entry || !states.has(entry.state) || !Number.isFinite(entry.activeAt)) continue;
      if (now - entry.activeAt > staleMs) {
        // The live dispatcher serializes hook writes and directory maintenance.
        if (now - entry.activeAt > 86400000) fs.unlinkSync(file);
        continue;
      }
      const state = entry.state === 'done' && now - entry.since >= keepDoneMs ? 'idle' : entry.state;
      const chat = sessionNames?.get('antigravity', entry.sessionId, now);
      rows.push(agentRow({ ...entry, id: 'antigravity:' + entry.sessionId, tool: 'antigravity', app: false,
        title: chat?.title || '', cwd: entry.cwd || chat?.cwd || '',
        modelLabel: modelLabel(entry.model), key: entry.state + ':' + entry.since, state, tokens: null, contextWindow: null }));
    } catch { /* An unreadable session must not hide the others. */ }
  }
  return rows;
}
