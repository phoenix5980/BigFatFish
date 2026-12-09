import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { readDshBalance } from '../runtime/quota/dsh-balance.mjs';

test('DSH balance follows the active book, preserves currency and labels stale observations', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'whale-dsh-balance-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, '.dshw-usage.json'), at = Date.now(), day = '2026-12-09';
  assert.equal(readDshBalance(dir, at), null);
  const book = (currency, lastUnits) => ({ currency, lastAt: at, days: { [day]: { lastAt: at, lastUnits } } });
  const ledger = { date: day, lastBalance: 999, accounting: { version: 1, active: 'second',
    books: { first: book('USD', 9900000000), second: book('CNY', 0) } } };
  fs.writeFileSync(file, JSON.stringify(ledger));
  assert.deepEqual(readDshBalance(dir, at).balance, { currency: 'CNY', amount: 0 });
  assert.equal(readDshBalance(dir, at + 600001).stale, true);
  ledger.accounting.active = 'first'; fs.writeFileSync(file, JSON.stringify(ledger));
  assert.deepEqual(readDshBalance(dir, at).balance, { currency: 'USD', amount: 99 });
  ledger.accounting.active = 'missing'; fs.writeFileSync(file, JSON.stringify(ledger));
  assert.equal(readDshBalance(dir, at), null);
  fs.writeFileSync(file, '{'); assert.equal(readDshBalance(dir, at), null);
});
