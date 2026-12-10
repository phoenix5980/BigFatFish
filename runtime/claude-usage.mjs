import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { readJson, writeJson } from './paths.mjs';
import { WINDOW_MINUTES, publicWindows, storedWindow } from './quota/windows.mjs';

const FILE = 'claude-subscription.json';
const TURN_FILE = 'claude-last-turn.json';
// Claude's status line reports each window as a used share and a reset time in
// seconds. A window that has already reset carries nothing worth keeping.
function claudeWindow(value, windowMinutes, now) {
  const resetSeconds = value?.resets_at;
  if (!Number.isSafeInteger(resetSeconds)) return null;
  const window = storedWindow({ usedPercent: value.used_percentage, resetsAt: resetSeconds * 1000 }, windowMinutes);
  return window && window.resetsAt > now ? { usedPercent: window.usedPercent, resetsAt: window.resetsAt } : null;
}

export function captureClaudeUsage(input, now = Date.now()) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const limits = input.rate_limits;
  return { source: 'claude-statusline', observedAt: now,
    fiveHour: claudeWindow(limits?.five_hour, WINDOW_MINUTES.fiveHour, now), sevenDay: claudeWindow(limits?.seven_day, WINDOW_MINUTES.sevenDay, now) };
}

// The stored snapshot, or null when there is none or it cannot be trusted.
export function readClaudeSnapshot(dataDir, now = Date.now(), polled = null) {
  let snapshot;
  try { snapshot = readJson(path.join(dataDir, FILE), null); } catch { return polled; }
  if (snapshot?.source !== 'claude-statusline' || !Number.isFinite(snapshot.observedAt) || snapshot.observedAt > now + 60000) return polled;
  if (!polled) return snapshot;
  // The account query can see use on another device. A later local push can
  // improve an individual window without reviving older data it carried over.
  const result = { ...polled };
  for (const [key, minutes] of Object.entries(WINDOW_MINUTES)) {
    const local = storedWindow(snapshot[key], minutes), at = snapshot[key]?.observedAt ?? snapshot.observedAt;
    if (!local || local.resetsAt <= now || !Number.isFinite(at) || at > now + 60000 || at <= polled.observedAt) continue;
    const account = polled[key];
    // An idle terminal can repeat a previous cycle or an earlier value from
    // this cycle. Status-line reset times have only whole-second precision.
    if (account?.resetsAt) {
      const accountEnd = Math.floor(account.resetsAt / 1000), localEnd = Math.floor(local.resetsAt / 1000);
      if (localEnd < accountEnd || localEnd === accountEnd && local.usedPercent <= account.usedPercent) continue;
    }
    result[key] = { ...local, observedAt: at }; result.observedAt = Math.max(result.observedAt, at);
  }
  return result;
}

// A push without quota, such as one made before the first reply, keeps the
// windows already known instead of replacing them with nothing.
export function saveClaudeUsage(dataDir, input, now = Date.now()) {
  const snapshot = captureClaudeUsage(input, now);
  if (!snapshot || !snapshot.fiveHour && !snapshot.sevenDay) return false;
  const previous = readClaudeSnapshot(dataDir, now);
  for (const [key, minutes] of Object.entries(WINDOW_MINUTES)) {
    if (snapshot[key]) { snapshot[key].observedAt = now; continue; }
    const kept = storedWindow(previous?.[key], minutes);
    if (kept && kept.resetsAt > now) snapshot[key] = { usedPercent: kept.usedPercent, resetsAt: kept.resetsAt,
      observedAt: previous[key].observedAt ?? previous.observedAt };
  }
  writeJson(path.join(dataDir, FILE), snapshot);
  return true;
}

export function claudeSubscription(dataDir, now = Date.now(), poller = null) {
  const snapshot = readClaudeSnapshot(dataDir, now, poller?.snapshot);
  const issue = poller?.error ? { error: poller.error } : {};
  if (!snapshot) return { ok: true, available: false, provider: 'Claude', source: poller?.error ? 'claude-usage' : 'claude-statusline', ...issue };
  const windows = publicWindows(snapshot, now, snapshot.source === 'claude-usage');
  return { ok: true, available: windows.available, source: snapshot.source, provider: 'Claude',
    observedAt: new Date(snapshot.observedAt).toISOString(), fiveHour: windows.fiveHour, sevenDay: windows.sevenDay, ...issue };
}

export function saveClaudeTurn(dataDir, input, now = Date.now()) {
  if (!input || input.hook_event_name !== 'Stop' || typeof input.session_id !== 'string' || !input.session_id ||
    !Number.isFinite(now) || now <= 0) return false;
  writeJson(path.join(dataDir, TURN_FILE), { source: 'claude-stop', id: randomUUID(), completedAt: now });
  return true;
}

export function claudeLastTurn(dataDir, now = Date.now(), poller = null) {
  let turn;
  try { turn = readJson(path.join(dataDir, TURN_FILE), null); } catch { turn = null; }
  if (!turn || turn.source !== 'claude-stop' || typeof turn.id !== 'string' || !Number.isFinite(turn.completedAt) ||
    turn.completedAt > now + 60000) return { ok: true, available: false, provider: 'Claude' };
  return { ok: true, available: true, provider: 'Claude', id: turn.id, completedAt: turn.completedAt,
    subscription: claudeSubscription(dataDir, now, poller) };
}
