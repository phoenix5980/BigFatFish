import fs from 'node:fs/promises';
import path from 'node:path';
import { label } from './row.mjs';

const safeId = id => typeof id === 'string' && /^[\w-]{1,96}$/.test(id);
const safeFolder = dir => typeof dir === 'string' && dir.length > 0 && dir.length <= 255 && !/[\\/:\x00-\x1f]/.test(dir) && dir !== '.' && dir !== '..';
// A hook provides the transcript location. Retain just its project directory
// name and rebuild the location under Claude's configured projects root.
export function transcriptProject(file, id) {
  if (typeof file !== 'string' || !safeId(id)) return '';
  const parts = file.split(/[\\/]/), dir = parts.at(-2);
  return parts.at(-3) === 'projects' && parts.at(-1) === id + '.jsonl' && safeFolder(dir) ? dir : '';
}

// Headless Remote Control sessions can omit the interactive status line.
// Read only title records, incrementally, outside the desktop's render path.
export class ClaudeTitles {
  constructor(claudeHome) {
    this.root = claudeHome && path.join(claudeHome, 'projects');
    this.cache = new Map();
  }
  get(project, id, now) {
    if (!this.root || !safeFolder(project) || !safeId(id)) return {};
    const file = path.join(this.root, project, id + '.jsonl');
    let entry = this.cache.get(file);
    if (!entry) {
      entry = { checked: -Infinity, offset: 0, custom: '', auto: '' };
      this.cache.set(file, entry);
      if (this.cache.size > 256) this.cache.delete(this.cache.keys().next().value);
    }
    if (now - entry.checked >= 3000 && !entry.pending) {
      entry.checked = now;
      entry.pending = this.scan(file, id, entry).catch(() => {}).finally(() => { entry.pending = null; });
    }
    return entry;
  }
  async scan(file, id, entry) {
    const [root, target] = await Promise.all([fs.realpath(this.root), fs.realpath(file)]);
    const relative = path.relative(root, target);
    if (path.isAbsolute(relative) || relative.startsWith('..' + path.sep) || relative.split(path.sep).length !== 2 || path.basename(target) !== id + '.jsonl') return;
    const handle = await fs.open(target, 'r');
    try {
      const stat = await handle.stat();
      if (!stat.isFile() || (stat.ino === entry.ino && stat.size === entry.size && stat.mtimeMs === entry.mtime)) return;
      const reset = stat.ino !== entry.ino || stat.size <= (entry.size || 0);
      let offset = reset ? 0 : entry.offset, complete = offset;
      let custom = reset ? '' : entry.custom, auto = reset ? '' : entry.auto;
      const block = Buffer.alloc(64 * 1024);
      let line = '', skip = false;
      while (offset < stat.size) {
        const { bytesRead } = await handle.read(block, 0, Math.min(block.length, stat.size - offset), offset);
        if (!bytesRead) return;
        for (let start = 0; start < bytesRead;) {
          const nl = block.subarray(start, bytesRead).indexOf(10);
          const end = nl < 0 ? bytesRead : start + nl;
          if (line.length + end - start > 8192) skip = true;
          if (!skip) line += block.toString('latin1', start, end);
          if (nl < 0) break;
          if (!skip && /"type"\s*:\s*"(?:custom|ai)-title"/.test(line)) {
            try {
              const record = JSON.parse(Buffer.from(line, 'latin1').toString('utf8'));
              if (record.sessionId === id && record.type === 'custom-title') custom = label(record.customTitle);
              if (record.sessionId === id && record.type === 'ai-title') auto = label(record.aiTitle);
            } catch { /* Incomplete title records can occur during a rewrite. */ }
          }
          complete = offset + end + 1; line = ''; skip = false; start = end + 1;
        }
        offset += bytesRead;
      }
      Object.assign(entry, { custom, auto, offset: complete, ino: stat.ino, size: stat.size, mtime: stat.mtimeMs });
    } finally { await handle.close(); }
  }
}
