// Runs a backend entry point and restarts it when a file in src/ or .env really changes.
// Usage, from the backend folder: node ../scripts/watch.js src/apiServer.js
//
// Not `node --watch`: on Windows that also restarts when a file is only read (its last-access time
// changes), and it watches every imported package, so requests failed with ECONNRESET at random.
// After `npm install`, restart `npm run dev` by hand.
import { spawn } from 'node:child_process';
import { readdirSync, statSync, watch } from 'node:fs';
import { join } from 'node:path';

const entry = process.argv[2];
const ENV_FILE = '.env';
const SETTLE_MS = 200; // one save can raise several events

/** What tells a real change from a read; null when the file does not exist. */
function signature(path) {
  const stats = statSync(path, { throwIfNoEntry: false });
  if (!stats) return null;
  return stats.isDirectory() ? 'directory' : `${stats.mtimeMs}:${stats.size}`;
}

const known = new Map([[ENV_FILE, signature(ENV_FILE)]]);
for (const name of readdirSync('src', { recursive: true })) {
  const path = join('src', name);
  known.set(path, signature(path));
}

let child;
let timer;

function start() {
  const current = spawn(process.execPath, [`--env-file-if-exists=${ENV_FILE}`, entry], {
    stdio: 'inherit',
  });
  child = current;
  current.on('exit', (code) => {
    if (child !== current) return;
    child = null;
    console.log(`${entry} stopped (${code}); waiting for a change`);
  });
}

function restart() {
  const old = child;
  child = null;
  if (!old) return start();
  old.once('exit', start); // the port is free only then
  old.kill();
}

function check(path) {
  let now;
  try {
    now = signature(path);
  } catch {
    return; // locked while it is being saved; the next event reads it
  }
  if (now === (known.get(path) ?? null)) return;
  known.set(path, now);
  if (now === 'directory') return;
  clearTimeout(timer);
  timer = setTimeout(() => {
    console.log(`Change in ${path}; restarting ${entry}`);
    restart();
  }, SETTLE_MS);
}

watch('src', { recursive: true }, (_event, name) => name && check(join('src', name)));
watch('.', (_event, name) => name === ENV_FILE && check(ENV_FILE));

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    if (!child) process.exit(0);
    child.once('exit', () => process.exit(0));
    child.kill(signal);
  });
}

start();
