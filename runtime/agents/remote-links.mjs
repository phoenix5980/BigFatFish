import fs from 'node:fs';
import path from 'node:path';

export const isThreadUuid = id => typeof id === 'string' && /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(id);
export const isCodexRemoteHost = id => typeof id === 'string' && /^remote-control:[A-Za-z0-9_-]{1,180}$/.test(id);
export const isClaudeBridgeId = id => typeof id === 'string' && /^(?:session|cse)_[A-Za-z0-9_-]{6,120}$/.test(id);

// Build links from the provider's session ID. A peer's device ID or display
// name is not a host ID in the receiving Codex app's connection catalog.
export function remoteSessionUrl(row) {
  if (row?.source !== 'remote') return null;
  if (row.tool === 'codex' && isThreadUuid(row.sessionId)) {
    const host = isCodexRemoteHost(row.codexHostId) ? '?hostId=' + encodeURIComponent(row.codexHostId) : '';
    return 'codex://threads/' + row.sessionId + host;
  }
  if (row.tool === 'claude') {
    const id = isClaudeBridgeId(row.sessionId) ? row.sessionId : row.bridgeSessionId;
    if (isClaudeBridgeId(id)) return 'claude://claude.ai/code/' + id;
  }
  return null;
}

// Claude Code publishes the CLI UUID and its Remote Control ID together in
// sessions/<pid>.json on the executing machine. Keep only the ID mapping.
export function readClaudeBridgeIds(claudeHome) {
  const ids = new Map();
  if (!claudeHome) return ids;
  const dir = path.join(claudeHome, 'sessions');
  let files;
  try { files = fs.readdirSync(dir, { withFileTypes: true }); } catch { return ids; }
  for (const file of files) {
    if (!file.isFile() || !/^\d+\.json$/.test(file.name)) continue;
    try {
      const name = path.join(dir, file.name);
      if (fs.statSync(name).size > 65536) continue;
      const { sessionId, bridgeSessionId } = JSON.parse(fs.readFileSync(name, 'utf8'));
      if (!isThreadUuid(sessionId) || !isClaudeBridgeId(bridgeSessionId)) continue;
      // Multiple processes can resume a CLI session. Skip an ambiguous link.
      ids.set(sessionId, ids.has(sessionId) && ids.get(sessionId) !== bridgeSessionId ? null : bridgeSessionId);
    } catch { /* A CLI may exit or update its record while the peer snapshot is collected. */ }
  }
  return ids;
}
