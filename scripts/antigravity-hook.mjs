import path from 'node:path';
import { bridgeRequest } from '../runtime/bridge.mjs';
import { hookEvent, recordAntigravity } from '../runtime/agents/antigravity.mjs';

// Always exit successfully and silently, including when the desktop pet is off.
const index = process.argv.indexOf('--data-dir');
if (index >= 0 && process.argv[index + 1]) {
  try {
    const dataDir = path.resolve(process.argv[index + 1]);
    const chunks = [];
    let size = 0;
    for await (const chunk of process.stdin) {
      size += chunk.length;
      if (size > 8 * 1024 * 1024) throw new Error('oversize hook');
      chunks.push(chunk);
    }
    const event = hookEvent(JSON.parse(Buffer.concat(chunks).toString('utf8')));
    if (event) {
      try {
        const result = await bridgeRequest('/internal/antigravity-event', { dataDir, method: 'POST', body: event, timeoutMs: 600 });
        if (!result?.ok) throw new Error('widget offline');
      } catch {
        recordAntigravity(dataDir, event);
      }
    }
  } catch { /* Hooks only observe the host. */ }
}
