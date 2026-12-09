import { parseArgs } from 'node:util';
import { DATA_HOME } from '../runtime/paths.mjs';
import { bridgeRequest } from '../runtime/bridge.mjs';
import { disable, identity, pair } from '../runtime/agents/peer-monitor.mjs';

try {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { folder: { type: 'string' }, peer: { type: 'string' } } });
  switch (positionals.join(' ')) {
    case 'identity': console.log(identity(DATA_HOME)); break;
    case 'pair':
      console.log('已保存配对。请在对方机器上登记本机的公开配对码。\n' + pair(DATA_HOME, values.folder, values.peer));
      break;
    case 'status': {
      const { remote } = await bridgeRequest('/api/agents', { timeoutMs: 5000 });
      if (!remote) throw new Error('请启动新版鲸鱼后重试');
      console.log(JSON.stringify(remote, null, 2));
      break;
    }
    case 'disable': disable(DATA_HOME); console.log('已关闭本机的跨机同步'); break;
    default: throw new Error('用法：node scripts/peer-sessions.mjs identity | pair --folder <共享目录> --peer <对端公开配对码> | status | disable');
  }
} catch (error) { console.error(error.message); process.exitCode = 1; }
