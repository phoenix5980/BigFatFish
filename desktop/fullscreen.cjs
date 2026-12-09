const { spawn } = require('node:child_process');
const { createInterface } = require('node:readline');
const path = require('node:path');

function readFullscreen(input, changed) {
  const lines = createInterface({ input, terminal: false });
  lines.on('line', line => {
    const value = line.trim();
    if (value === 'fullscreen:1' || value === 'fullscreen:0') changed(value === 'fullscreen:1');
  });
  return lines;
}

function watchMacFullscreen(changed) {
  let child, retry, stopped = false;
  function start() {
    child = spawn('/usr/bin/osascript', ['-l', 'JavaScript', path.join(__dirname, 'macos', 'fullscreen.js'), String(process.pid)],
      { stdio: ['ignore', 'pipe', 'ignore'] });
    readFullscreen(child.stdout, value => { if (!stopped) changed(value); });
    child.on('error', () => {}); // The close event also runs after a spawn error.
    child.once('close', () => {
      if (stopped) return;
      changed(false);
      retry = setTimeout(start, 3000);
      retry.unref();
    });
  }
  start();
  return () => { stopped = true; clearTimeout(retry); child.kill(); };
}

module.exports = { readFullscreen, watchMacFullscreen };
