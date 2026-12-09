import fs from 'node:fs';
import path from 'node:path';
import { deserialize, serialize } from 'node:v8';
import snappy from '../../vendor/snappyjs/snappy_decompressor.js';

// Read one key from Claude's Chromium keyval store without opening or locking
// the live database. A write batch may still be in the WAL or already flushed
// to a sorted table. The manifest identifies the currently live files.
const LIMIT = 32 * 1024 * 1024;
const target = Buffer.concat([Buffer.from([1, 17]), Buffer.from('react-query-cache', 'utf16le').swap16()]);
const tableMagic = Buffer.from('57fb808b247547db', 'hex');
const v8Version = serialize(null)[1];
function requireData(ok) { if (!ok) throw new Error('Claude 会话索引格式暂不可读'); }
function fileBytes(file) {
  const fd = fs.openSync(file, 'r');
  try {
    const stat = fs.fstatSync(fd);
    requireData(stat.isFile() && stat.size <= LIMIT);
    const bytes = Buffer.alloc(stat.size);
    let offset = 0;
    while (offset < bytes.length) {
      const n = fs.readSync(fd, bytes, offset, bytes.length - offset, offset);
      requireData(n > 0); offset += n;
    }
    return bytes;
  } finally { fs.closeSync(fd); }
}
class Cursor {
  constructor(bytes) { this.bytes = bytes; this.at = 0; }
  take(n) {
    requireData(n >= 0 && n <= this.bytes.length - this.at);
    const start = this.at; this.at += n; return this.bytes.subarray(start, this.at);
  }
  int() {
    let value = 0;
    for (let shift = 0; shift < 53; shift += 7) {
      const b = this.take(1)[0];
      value += (b & 127) * 2 ** shift;
      if (b < 128) { requireData(Number.isSafeInteger(value)); return value; }
    }
    throw new Error('Claude 索引整数超出范围');
  }
  string() { return this.take(this.int()); }
}
function inflate(bytes) {
  const decoder = new snappy.SnappyDecompressor(bytes);
  const n = decoder.readUncompressedLength();
  requireData(n >= 0 && n <= LIMIT);
  const out = Buffer.alloc(n);
  requireData(decoder.uncompressToBuffer(out));
  return out;
}
function* logRecords(bytes) {
  let parts = [], collecting = false;
  for (let block = 0; block < bytes.length; block += 32768) {
    const end = Math.min(block + 32768, bytes.length);
    for (let pos = block; pos + 7 <= end;) {
      const n = bytes.readUInt16LE(pos + 4), type = bytes[pos + 6]; pos += 7;
      if (!type || pos + n > end) break; // Padding or an unfinished append.
      const payload = bytes.subarray(pos, pos + n); pos += n;
      if (type === 1) { parts = []; collecting = false; yield payload; }
      else if (type === 2) { parts = [payload]; collecting = true; }
      else if (collecting && (type === 3 || type === 4)) {
        parts.push(payload);
        if (type === 4) { yield Buffer.concat(parts); parts = []; collecting = false; }
      }
    }
  }
}
function manifest(bytes) {
  const tables = new Set();
  let log = 0, previousLog = 0;
  for (const record of logRecords(bytes)) {
    const c = new Cursor(record);
    while (c.at < record.length) {
      const tag = c.int();
      switch (tag) {
        case 1: c.string(); break; // comparator
        case 2: log = c.int(); break;
        case 3: case 4: c.int(); break; // next file, last sequence
        case 5: c.int(); c.string(); break;
        case 6: c.int(); tables.delete(c.int()); break;
        case 7: c.int(); tables.add(c.int()); c.int(); c.string(); c.string(); break;
        case 9: previousLog = c.int(); break;
        default: throw new Error('Claude 索引清单版本暂不可读');
      }
    }
  }
  return { tables, log, previousLog };
}
function blockAt(bytes, handle) {
  const offset = handle.int(), size = handle.int();
  requireData(offset + size + 5 <= bytes.length);
  const block = bytes.subarray(offset, offset + size), type = bytes[offset + size];
  if (type === 1) return inflate(block);
  requireData(type === 0); return block;
}
function* entries(block) {
  requireData(block.length >= 4);
  const restarts = block.readUInt32LE(block.length - 4), end = block.length - 4 * (restarts + 1);
  requireData(restarts > 0 && end >= 0);
  const c = new Cursor(block.subarray(0, end));
  let last = Buffer.alloc(0);
  while (c.at < end) {
    const shared = c.int(), extra = c.int(), size = c.int();
    requireData(shared <= last.length && shared + extra <= LIMIT);
    const part = c.take(extra);
    last = shared ? Buffer.concat([last.subarray(0, shared), part]) : part;
    yield [last, c.take(size)];
  }
}
function scanTable(bytes, accept) {
  requireData(bytes.length >= 48 && bytes.subarray(-8).equals(tableMagic));
  const footer = new Cursor(bytes.subarray(-48));
  footer.int(); footer.int(); // meta-index handle precedes the data index
  for (const [, handle] of entries(blockAt(bytes, footer))) {
    for (const [key, value] of entries(blockAt(bytes, new Cursor(handle)))) {
      requireData(key.length >= 8);
      const trailer = key.readBigUInt64LE(key.length - 8);
      accept(key.subarray(0, -8), Number(trailer >> 8n), Number(trailer & 255n), value);
    }
  }
}
function scanLog(bytes, accept) {
  for (const batch of logRecords(bytes)) {
    requireData(batch.length >= 12);
    const sequence = Number(batch.readBigUInt64LE()), count = batch.readUInt32LE(8);
    const c = new Cursor(batch); c.take(12);
    for (let i = 0; i < count; i++) {
      const kind = c.take(1)[0], key = c.string();
      requireData(kind <= 1);
      accept(key, sequence + i, kind, kind ? c.string() : null);
    }
  }
}
function valueOf(folder, files) {
  let data, blob;
  function accept(key, seq, kind, value) {
    if (key.length < 4 + target.length || !key.subarray(-target.length).equals(target)) return;
    const dbWidth = (key[0] >> 5) + 1, storeWidth = ((key[0] >> 2) & 7) + 1, indexWidth = (key[0] & 3) + 1;
    if (1 + dbWidth + storeWidth + indexWidth + target.length !== key.length || dbWidth > 6) return;
    const index = key.readUIntLE(1 + dbWidth + storeWidth, indexWidth);
    const item = { seq, value: kind ? value : null, db: key.readUIntLE(1, dbWidth), prefix: key.subarray(0, 1 + dbWidth + storeWidth).toString('hex') };
    if (index === 1 && (!data || seq > data.seq)) data = item;
    if (index === 3 && (!blob || seq > blob.seq)) blob = item;
  }
  for (const name of files.logs) scanLog(fileBytes(path.join(folder, name)), accept);
  // WAL entries supersede flushed values. A blob reference also needs its
  // separate object record, which can have been flushed at a different time.
  function payload() {
    if (!data?.value) return null;
    const c = new Cursor(data.value); c.int();
    return c.bytes.subarray(c.at);
  }
  let b = payload();
  if (!data || (b?.subarray(0, 3).equals(Buffer.from([255, 17, 1])) && !blob)) {
    for (const name of files.tables) scanTable(fileBytes(path.join(folder, name)), accept);
    b = payload();
  }
  if (!b) return null;
  if (b.subarray(0, 3).equals(Buffer.from([255, 17, 1]))) {
    requireData(blob?.value && blob.prefix === data.prefix);
    const wrapper = new Cursor(b.subarray(3)), size = wrapper.int(), slot = wrapper.int();
    const ref = new Cursor(blob.value);
    requireData(slot === 0 && size <= LIMIT && ref.take(1)[0] === 0);
    const number = ref.int();
    const base = folder.replace(/\.leveldb$/, '.blob');
    b = fileBytes(path.join(base, data.db.toString(16), (Math.floor(number / 256) % 256).toString(16).padStart(2, '0'), number.toString(16)));
    requireData(b.length === size);
  }
  if (b.subarray(0, 3).equals(Buffer.from([255, 17, 2]))) b = inflate(b.subarray(3));
  const c = new Cursor(b);
  requireData(c.take(1)[0] === 255);
  if (c.int() >= 21) { requireData(c.take(1)[0] === 254); c.take(12); }
  let wire = b.subarray(c.at);
  requireData(wire[0] === 255);
  // Chromium v16 and Node's v15 encode these plain query objects alike.
  // Keep that compatibility limited to this pair of versions.
  if (wire[1] === 16 && v8Version === 15) { wire = Buffer.from(wire); wire[1] = 15; }
  return deserialize(wire);
}
export function readClaudeCache(folder, previous = '') {
  const current = fileBytes(path.join(folder, 'CURRENT')).toString().trim();
  requireData(/^MANIFEST-\d+$/.test(current));
  const live = manifest(fileBytes(path.join(folder, current)));
  const files = { logs: [], tables: [] }, stamp = [current, fs.statSync(folder).ino];
  for (const name of fs.readdirSync(folder).sort()) {
    const match = /^(\d+)\.(log|ldb|sst)$/.exec(name);
    if (!match) continue;
    const number = Number(match[1]), isLog = match[2] === 'log';
    if (isLog ? number < live.log && number !== live.previousLog : !live.tables.has(number)) continue;
    const stat = fs.statSync(path.join(folder, name));
    stamp.push(name, stat.size, stat.mtimeMs);
    (isLog ? files.logs : files.tables).push(name);
  }
  const signature = stamp.join('|');
  return signature === previous ? { signature } : { signature, cache: valueOf(folder, files) };
}
