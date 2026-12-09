import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { createPrivateKey, createPublicKey, generateKeyPairSync, randomBytes } from 'node:crypto';
import { writeJson } from '../paths.mjs';
import { MACHINE_NAME } from './row.mjs';
import { channelKeys, localSnapshot, MAX_FILE, peerCode, remoteRows, seal, STALE_MS, unseal } from './peer-snapshot.mjs';

const POLL_MS = 3000, HEARTBEAT_MS = 30_000;
const localDir = dataDir => path.join(dataDir, 'peer-sessions');
const identityFile = dataDir => path.join(localDir(dataDir), 'identity.pem');
const configFile = dataDir => path.join(localDir(dataDir), 'config.json');
const fileFor = (folder, id) => path.join(folder, 'whale-' + id + '.bin');

export function identity(dataDir) {
  const file = identityFile(dataDir);
  fs.mkdirSync(localDir(dataDir), { recursive: true, mode: 0o700 });
  if (!fs.existsSync(file)) {
    const { privateKey } = generateKeyPairSync('x25519');
    try { fs.writeFileSync(file, privateKey.export({ type: 'pkcs8', format: 'pem' }), { flag: 'wx', mode: 0o600 }); }
    catch (error) { if (error.code !== 'EEXIST') throw error; }
  }
  return peerCode(createPublicKey(createPrivateKey(fs.readFileSync(file))));
}
export function pair(dataDir, folder, peer) {
  if (!folder || !peer) throw new Error('需要共享目录和对方的公开配对码');
  folder = fs.realpathSync(path.resolve(folder));
  if (!fs.statSync(folder).isDirectory()) throw new Error('请选择现有的共享目录');
  const own = identity(dataDir);
  const privateFolder = fs.realpathSync(localDir(dataDir));
  const relative = path.relative(folder, privateFolder);
  const within = value => !value || (value !== '..' && !value.startsWith('..' + path.sep) && !path.isAbsolute(value));
  if (within(relative) || within(path.relative(privateFolder, folder))) throw new Error('共享目录与私钥目录必须分开');
  channelKeys(fs.readFileSync(identityFile(dataDir)), peer);
  const file = configFile(dataDir);
  if (fs.existsSync(file)) {
    const current = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (current.peer !== peer) throw new Error('已与另一台机器配对，请先 disable');
  }
  fs.accessSync(folder, fs.constants.R_OK | fs.constants.W_OK);
  writeJson(file, { folder, peer });
  return own;
}
export function disable(dataDir) {
  fs.rmSync(configFile(dataDir), { force: true });
}

async function readSmall(file, limit) {
  const handle = await fsp.open(file, fs.constants.O_RDONLY | (fs.constants.O_NONBLOCK || 0));
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size > limit) throw new Error('状态文件大小无效');
    const bytes = Buffer.alloc(stat.size);
    let offset = 0;
    while (offset < bytes.length) {
      const { bytesRead } = await handle.read(bytes, offset, bytes.length - offset, offset);
      if (!bytesRead) throw new Error('状态文件尚未同步完整');
      offset += bytesRead;
    }
    return bytes;
  } finally { await handle.close(); }
}
async function replaceFile(file, bytes) {
  const temp = file + '.' + randomBytes(6).toString('hex') + '.tmp';
  try {
    await fsp.writeFile(temp, bytes, { flag: 'wx', mode: 0o600 });
    await fsp.rename(temp, file);
  } finally { await fsp.rm(temp, { force: true }).catch(() => {}); }
}

export class PeerMonitor {
  constructor({ dataDir, localRows, name = MACHINE_NAME, platform = process.platform, now = Date.now }) {
    Object.assign(this, { dataDir, localRows, name, platform, now });
    this.reset();
  }
  reset() {
    this.config = ''; this.keys = null; this.snapshot = null;
    this.lastPayload = ''; this.lastSent = 0; this.readIssue = ''; this.writeIssue = '';
  }
  start() {
    this.tick();
    this.timer = setInterval(() => this.tick(), POLL_MS);
    this.timer.unref();
  }
  close() { this.closed = true; clearInterval(this.timer); }
  tick() {
    if (!this.pending) this.pending = this.exchange().catch(() => { this.readIssue = '配对配置不可读'; }).finally(() => { this.pending = null; });
    return this.pending;
  }
  async exchange() {
    if (this.closed) return;
    let raw;
    try { raw = (await readSmall(configFile(this.dataDir), 8192)).toString('utf8'); }
    catch (error) { if (error.code !== 'ENOENT') throw error; if (this.config) this.reset(); return; }
    const now = this.now();
    if (this.config !== raw) {
      this.reset();
      const { folder, peer } = JSON.parse(raw);
      const keys = channelKeys(await readSmall(identityFile(this.dataDir), 4096), peer);
      this.keys = keys; this.folder = folder; this.config = raw;
      this.cacheFile = fileFor(localDir(this.dataDir), keys.incoming.id);
      try { this.snapshot = unseal(await readSmall(this.cacheFile, MAX_FILE), keys.incoming, now); } catch {}
    }
    if (!this.closed) await Promise.all([this.receive(now), this.publish(now)]);
  }
  async receive(now) {
    const incoming = this.keys.incoming;
    try {
      const bytes = await readSmall(fileFor(this.folder, incoming.id), MAX_FILE);
      const next = unseal(bytes, incoming, now);
      this.readIssue = '';
      if (next.at <= (this.snapshot?.at || 0)) return;
      this.snapshot = next;
      await replaceFile(this.cacheFile, bytes);
    } catch (error) {
      this.readIssue = error.code === 'ENOENT' ? (this.snapshot ? '等待对端重新同步' : '') : '无法读取对端状态';
    }
  }
  async publish(now) {
    try {
      const next = localSnapshot(this.localRows(now), { name: this.name, platform: this.platform, at: now });
      const payload = JSON.stringify(next.sessions);
      if (payload === this.lastPayload && now >= this.lastSent && now - this.lastSent < HEARTBEAT_MS) return;
      await replaceFile(fileFor(this.folder, this.keys.out.id), seal(next, this.keys.out));
      this.lastPayload = payload; this.lastSent = now; this.writeIssue = '';
    } catch { this.writeIssue = '无法写入共享目录'; }
  }
  rows(now = this.now()) {
    return remoteRows(this.snapshot, this.keys?.incoming.id, now, !!this.readIssue);
  }
  status(now = this.now()) {
    const issue = this.readIssue || this.writeIssue;
    if (!this.keys) return { state: issue ? 'error' : 'disabled', issue };
    const { at = null, name = '', platform = '' } = this.snapshot || {};
    return { state: issue ? 'error' : !at ? 'waiting' : now - at >= STALE_MS ? 'offline' : 'online',
      machineName: name, machinePlatform: platform, receivedAt: at, sentAt: this.lastSent || null, issue };
  }
}
