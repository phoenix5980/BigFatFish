import fs from 'node:fs';
import path from 'node:path';
import { readJson } from '../paths.mjs';

// dsh-whale-widget's v1 ledger keeps each wallet and currency in its own book.
// Its integer money fields have eight decimal places. Read only the active book.
export function readDshBalance(dshHome, now = Date.now()) {
  if (!dshHome) return null;
  const file = path.join(dshHome, '.dshw-usage.json');
  try {
    if (fs.statSync(file).size > 16 * 1024 * 1024) return null;
    const ledger = readJson(file, null), accounting = ledger?.accounting;
    if (accounting?.version !== 1 || typeof accounting.active !== 'string' || !Object.hasOwn(accounting.books || {}, accounting.active)) return null;
    const book = accounting.books[accounting.active], day = book?.days?.[ledger.date];
    if (!/^[A-Z]{3}$/.test(book?.currency || '') || !Number.isSafeInteger(day?.lastUnits) ||
        !Number.isSafeInteger(day.lastAt) || day.lastAt <= 0 || day.lastAt !== book.lastAt || day.lastAt > now + 60000) return null;
    const stale = now - day.lastAt > 10 * 60000;
    return { id: 'dsh-balance', name: 'DeepSeek（DSH）', provider: 'dsh', type: 'api', host: '', uses: ['dsh'],
      available: true, windows: [], balance: { amount: day.lastUnits / 100000000, currency: book.currency },
      observedAt: new Date(day.lastAt).toISOString(), stale, error: stale ? '等待 DSH 小鲸鱼更新' : '' };
  } catch { return null; }
}
