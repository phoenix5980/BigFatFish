import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { label } from './row.mjs';

// One index serves all visible Codex chats. Later records include renames.
let index;
export function codexTitle(home, id) {
  if (!home || !id) return '';
  const file = path.join(home, 'session_index.jsonl');
  try {
    const { size, mtimeMs } = fs.statSync(file);
    if (index?.file !== file || index.size !== size || index.mtimeMs !== mtimeMs) {
      const names = new Map();
      for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
        if (!line.trim()) continue;
        try {
          const entry = JSON.parse(line);
          if (typeof entry.id === 'string' && typeof entry.thread_name === 'string') names.set(entry.id, label(entry.thread_name));
        } catch { /* A partial append must not hide the other chats. */ }
      }
      index = { file, size, mtimeMs, names };
    }
    return index.names.get(id) || '';
  } catch { return ''; }
}

function metadata(file, sql, id, fallbackSql) {
  if (!fs.existsSync(file)) return null;
  let db;
  try {
    db = new DatabaseSync(file, { readOnly: true });
    let statement;
    try { statement = db.prepare(sql); }
    catch (error) { if (!fallbackSql) throw error; statement = db.prepare(fallbackSql); }
    return statement.get(id);
  } catch { return null; }
  finally { db?.close(); }
}

function geminiNames(home, id) {
  // The App and CLI can mirror the same chat. Prefer its latest metadata.
  const where = ' FROM conversation_summaries WHERE conversation_id = ?';
  let latest, modified = -Infinity;
  for (const client of ['antigravity-cli', 'antigravity', 'antigravity-ide']) {
    const row = metadata(path.join(home, client, 'conversation_summaries.db'),
      'SELECT title, workspace_uris, last_modified_time' + where, id, 'SELECT title, workspace_uris' + where);
    if (!row) continue;
    const time = Date.parse(row.last_modified_time) || 0;
    if (!latest || time > modified || (time === modified && !latest.title && row.title)) {
      latest = row; modified = time;
    }
  }
  let cwd = '';
  try {
    const uris = JSON.parse(latest?.workspace_uris || '[]');
    if (Array.isArray(uris) && uris[0]) cwd = fileURLToPath(uris[0]);
  } catch { /* Workspace-less chats still have titles. */ }
  return { cwd, title: label(latest?.title) };
}

// Only query metadata for visible sessions. A subsequent poll picks up newly
// generated titles and project changes even when the task state stays idle.
export class SessionNames {
  constructor({ codexHome, geminiHome }) {
    this.codexHome = codexHome;
    this.geminiHome = geminiHome;
    this.cache = new Map();
  }
  get(tool, id, now) {
    if (!id || !(tool === 'codex' ? this.codexHome : this.geminiHome)) return {};
    const key = tool + ':' + id;
    let entry = this.cache.get(key);
    if (!entry || now >= entry.until) {
      let names;
      if (tool === 'codex') {
        const row = metadata(path.join(this.codexHome, 'state_5.sqlite'),
          'SELECT p.name AS project, t.model FROM threads t LEFT JOIN projects p ON p.id = t.project_id WHERE t.id = ?', id);
        names = { projectName: label(row?.project), modelLabel: label(row?.model) };
      } else names = geminiNames(this.geminiHome, id);
      entry = { names, until: now + 5000 };
      this.cache.delete(key);
      this.cache.set(key, entry);
      if (this.cache.size > 256) this.cache.delete(this.cache.keys().next().value);
    }
    return tool === 'codex' ? { ...entry.names, title: codexTitle(this.codexHome, id) } : entry.names;
  }
}
