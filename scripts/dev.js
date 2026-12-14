// Starts the API, the worker and the Vite dev server together for local development.
// Uses only Node built-ins so the repo needs no extra process-runner package.
import { spawn } from 'node:child_process';

const processes = [
  { name: 'api', color: '\x1b[36m', args: ['run', 'dev', '-w', 'backend'] },
  { name: 'worker', color: '\x1b[35m', args: ['run', 'dev:worker', '-w', 'backend'] },
  { name: 'web', color: '\x1b[32m', args: ['run', 'dev', '-w', 'frontend'] },
];

const reset = '\x1b[0m';
const children = [];
let shuttingDown = false;

function prefixLines(name, color, chunk) {
  return chunk
    .toString()
    .split(/\r?\n/)
    .filter((line) => line.length > 0)
    .map((line) => `${color}[${name}]${reset} ${line}`)
    .join('\n');
}

function stopAll(exitCode) {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const child of children) {
    if (child.exitCode === null) child.kill('SIGTERM');
  }
  setTimeout(() => process.exit(exitCode), 500).unref();
}

for (const { name, color, args } of processes) {
  const child = spawn('npm', args, { shell: true, env: process.env });
  child.stdout.on('data', (chunk) => console.log(prefixLines(name, color, chunk)));
  child.stderr.on('data', (chunk) => console.error(prefixLines(name, color, chunk)));
  child.on('exit', (code) => {
    if (!shuttingDown) {
      console.error(`${color}[${name}]${reset} exited with code ${code}; stopping the others.`);
      stopAll(code ?? 1);
    }
  });
  children.push(child);
}

process.on('SIGINT', () => stopAll(0));
process.on('SIGTERM', () => stopAll(0));
