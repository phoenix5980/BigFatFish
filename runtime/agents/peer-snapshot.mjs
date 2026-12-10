import { createCipheriv, createDecipheriv, createHash, createPrivateKey, createPublicKey, diffieHellman, hkdfSync, randomBytes } from 'node:crypto';
import { COLOR } from './row.mjs';
import { isClaudeBridgeId } from './remote-links.mjs';

const MAX_ROWS = 256;
export const MAX_FILE = 1024 * 1024;
export const STALE_MS = 120_000, KEEP_MS = 24 * 60 * 60_000;
const idPattern = /^[A-Za-z0-9_-]{1,128}$/;
const platformNames = { darwin: 'Mac', win32: 'Windows', linux: 'Linux' };
const label = (value, max) => typeof value === 'string' ? value.replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '';
const time = value => Number.isSafeInteger(value) && value > 0;

export function peerCode(publicKey) {
  return 'whale1.' + publicKey.export({ type: 'spki', format: 'der' }).toString('base64url');
}
function parseCode(code) {
  if (typeof code !== 'string' || !/^whale1\.[A-Za-z0-9_-]{59}$/.test(code)) throw new Error('配对码格式无效');
  const key = createPublicKey({ key: Buffer.from(code.slice(7), 'base64url'), format: 'der', type: 'spki' });
  if (key.asymmetricKeyType !== 'x25519' || peerCode(key) !== code) throw new Error('配对码无效');
  return key;
}
export function channelKeys(privatePem, otherCode) {
  const privateKey = createPrivateKey(privatePem), ownCode = peerCode(createPublicKey(privateKey));
  if (ownCode === otherCode) throw new Error('请输入另一台机器的配对码');
  const secret = diffieHellman({ privateKey, publicKey: parseCode(otherCode) });
  const direction = (from, to) => {
    const info = Buffer.from('BigFatFish peer sessions v1\n' + from + '\n' + to);
    return { id: createHash('sha256').update(info).digest('hex').slice(0, 32),
      key: hkdfSync('sha256', secret, '', info, 32) };
  };
  return { out: direction(ownCode, otherCode), incoming: direction(otherCode, ownCode) };
}

function session(fields) {
  if (!fields || !['codex', 'claude'].includes(fields.tool) || !idPattern.test(typeof fields.id === 'string' ? fields.id : '')
    || typeof fields.state !== 'string' || !Object.hasOwn(COLOR, fields.state) || !time(fields.since) || !time(fields.activeAt)
    || typeof fields.revision !== 'string' || !/^[a-f0-9]{16}$/.test(fields.revision)) return null;
  return { tool: fields.tool, id: fields.id, state: fields.state, since: fields.since, activeAt: fields.activeAt,
    ...(fields.tool === 'claude' && isClaudeBridgeId(fields.bridgeSessionId) ? { bridgeSessionId: fields.bridgeSessionId } : {}),
    chatTitle: label(fields.chatTitle, 256), projectName: label(fields.projectName, 128).split(/[\\/]/).filter(Boolean).at(-1) || '',
    modelLabel: label(fields.modelLabel, 100), app: fields.tool === 'codex' && fields.app === true, revision: fields.revision };
}
export function localSnapshot(rows, { name, platform, at }) {
  const sessions = new Map();
  for (const row of rows) {
    if (row.source === 'remote' || !['codex', 'claude'].includes(row.tool)) continue;
    const revision = createHash('sha256').update(row.key || row.state + ':' + row.since).digest('hex').slice(0, 16);
    const item = session({ ...row, id: row.sessionId, revision });
    if (item) sessions.set(item.tool + ':' + item.id, item);
  }
  return { v: 1, at, name: label(name, 80), platform: Object.hasOwn(platformNames, platform) ? platform : 'other',
    sessions: [...sessions.values()].sort((a, b) => b.activeAt - a.activeAt || a.id.localeCompare(b.id)).slice(0, MAX_ROWS) };
}
export function seal(snapshot, direction) {
  const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', direction.key, iv);
  cipher.setAAD(Buffer.from(direction.id));
  const bytes = Buffer.concat([cipher.update(JSON.stringify(snapshot), 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), bytes]);
}
export function unseal(bytes, direction, now) {
  if (bytes.length < 30 || bytes.length > MAX_FILE) throw new Error('状态文件大小无效');
  const cipher = createDecipheriv('aes-256-gcm', direction.key, bytes.subarray(0, 12));
  cipher.setAAD(Buffer.from(direction.id));
  cipher.setAuthTag(bytes.subarray(12, 28));
  const value = JSON.parse(Buffer.concat([cipher.update(bytes.subarray(28)), cipher.final()]).toString('utf8'));
  if (!value || value.v !== 1 || !time(value.at) || value.at > now + 30_000 || !Array.isArray(value.sessions)
    || value.sessions.length > MAX_ROWS || !label(value.name, 80)) throw new Error('状态文件内容或设备时间无效');
  const sessions = value.sessions.map(session);
  if (sessions.some(item => !item) || new Set(sessions.map(item => item.tool + ':' + item.id)).size !== sessions.length) throw new Error('会话记录无效');
  if (sessions.some(item => Math.max(item.since, item.activeAt) > value.at + 30_000)) throw new Error('会话时间无效');
  return { at: value.at, name: label(value.name, 80), platform: Object.hasOwn(platformNames, value.platform) ? platformNames[value.platform] : '远程', sessions };
}
export function remoteRows(snapshot, peerId, now, unavailable = false) {
  if (!snapshot || now - snapshot.at > KEEP_MS) return [];
  const stale = unavailable || now - snapshot.at >= STALE_MS;
  return snapshot.sessions.map(item => ({
    id: 'remote:' + peerId + ':' + item.tool + ':' + item.id, key: item.revision,
    sessionId: item.id, tool: item.tool, source: 'remote', machineName: snapshot.name, machinePlatform: snapshot.platform,
    ...(item.tool === 'claude' && isClaudeBridgeId(item.bridgeSessionId) ? { bridgeSessionId: item.bridgeSessionId } : {}),
    machineLabel: snapshot.platform + ' · ' + snapshot.name, remoteAt: snapshot.at,
    app: item.app, state: stale ? 'unconfirmed' : item.state, lastState: item.state, color: stale ? 'gray' : COLOR[item.state],
    since: item.since, activeAt: item.activeAt, chatTitle: item.chatTitle, projectName: item.projectName,
    modelLabel: item.modelLabel || (item.tool === 'codex' ? 'Codex' : 'Claude'), tokens: null, contextPercent: null,
  }));
}
