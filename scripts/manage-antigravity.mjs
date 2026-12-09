import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DATA_HOME, ROOT, readJson, writeJson } from '../runtime/paths.mjs';
import { agyExecutable } from '../runtime/quota/antigravity.mjs';
import { hookCommand } from '../runtime/agents/hook-command.mjs';

const NAME = 'bigfatfish-task-monitor';
const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);

export function configureAntigravity(action, { dataDir = DATA_HOME, configDir = path.join(os.homedir(), '.gemini', 'config'),
  nodePath = process.execPath, root = ROOT, platform = process.platform } = {}) {
  if (!['install', 'auto', 'uninstall'].includes(action)) throw new Error('Use install, auto or uninstall');
  const file = path.join(configDir, 'hooks.json');
  const receipt = path.join(dataDir, 'antigravity', 'integration.json');
  const previous = readJson(receipt, null);
  if (action === 'uninstall' && !previous) return false;
  if (action === 'auto' && !previous && !fs.existsSync(configDir) && !agyExecutable()) return false;
  const config = readJson(file, {});
  if (!config || Array.isArray(config) || typeof config !== 'object') throw new Error('Antigravity hooks.json 格式无效');
  const command = hookCommand([nodePath, path.join(root, 'scripts', 'antigravity-hook.mjs'), '--data-dir', dataDir], platform);
  const handler = { type: 'command', command, timeout: 3 };
  const asked = [{ matcher: '^ask_question$', hooks: [handler] }];
  const group = { SessionStart: [handler], PreInvocation: [handler], PreToolUse: asked, PostToolUse: asked, Stop: [handler] };
  const current = config[NAME];
  const comparable = value => { const { enabled, ...definition } = value || {}; return definition; };
  if (current && !equal(comparable(current), previous?.group) && !equal(comparable(current), group)) {
    throw new Error('Antigravity 中的同名 hook 已有其他内容，保留原设置');
  }
  if (action === 'uninstall') {
    if (current) { delete config[NAME]; writeJson(file, config); }
    fs.rmSync(receipt, { force: true });
    return true;
  }
  const desired = current?.enabled === false ? { ...group, enabled: false } : group;
  if (!equal(current, desired)) writeJson(file, { ...config, [NAME]: desired });
  if (!equal(previous?.group, group)) writeJson(receipt, { group });
  return true;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dir = process.argv[3];
  configureAntigravity(process.argv[2], dir ? { dataDir: path.resolve(dir) } : {});
}
