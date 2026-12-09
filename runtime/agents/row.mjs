import os from 'node:os';
import path from 'node:path';

// The status color every task row shares: green for work in progress or done,
// yellow for a question or permission, red for a problem, gray for idle.
export const COLOR = Object.freeze({ running: 'green', done: 'green', question: 'yellow', permission: 'yellow', stuck: 'red', failed: 'red', aborted: 'red', idle: 'gray' });

const HOME = os.homedir();
export const MACHINE_NAME = os.hostname().replace(/\.local$/i, '') || os.type();
const TOOL = { codex: 'Codex', claude: 'Claude', dsh: 'DeepSeek', antigravity: 'Gemini' };
export const label = value => typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, 256) : '';
const folderName = cwd => (/^(?:[A-Za-z]:[\\/]|\\\\)/.test(cwd) ? path.win32 : path).basename(cwd);

// One task-window row. `name` is the project folder and `place` is that folder
// as the user would write it, with the home directory shortened to ~.
export function agentRow({ contextPercent = null, projectDir = '', ...fields }) {
  const percent = contextPercent ?? (fields.tokens && fields.contextWindow ? fields.tokens / fields.contextWindow * 100 : null);
  const cwd = typeof fields.cwd === 'string' ? fields.cwd : '';
  const place = HOME && (cwd === HOME || cwd.startsWith(HOME + path.sep)) ? '~' + cwd.slice(HOME.length) : cwd;
  const name = folderName(cwd);
  return { machineName: MACHINE_NAME, machineLabel: '本机 · ' + MACHINE_NAME, ...fields, name, chatTitle: fields.source === 'dispatched' ? '' : fields.title || '',
    projectName: fields.projectName || fields.workspace || folderName(projectDir) || name,
    modelLabel: fields.modelLabel || TOOL[fields.tool] || fields.tool, place, color: COLOR[fields.state],
    contextPercent: percent === null ? null : Math.min(100, Math.round(percent * 10) / 10) };
}
