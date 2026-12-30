// Everything the end-to-end tests run against (S11-09), in one process tree that Playwright starts
// and stops: a fresh database, a fake Razorpay, the real API and worker, and the built frontend.
import { execFileSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { build, preview } from 'vite';
import { startFakeRazorpay } from './fakeRazorpay.js';
import { API_PORT, backendEnv, WEB_PORT } from './settings.js';

const backendFile = (path) => fileURLToPath(new URL(`../../backend/${path}`, import.meta.url));
const options = {
  cwd: backendFile(''),
  env: { ...process.env, ...backendEnv },
  stdio: 'inherit',
};

execFileSync(process.execPath, [backendFile('tests/e2e/prepareDatabase.js')], options);
startFakeRazorpay();

const servers = ['src/apiServer.js', 'src/workerServer.js'].map((path) => {
  const child = spawn(process.execPath, [backendFile(path)], options);
  child.on('exit', (code) => {
    console.error(`${path} stopped (${code})`);
    process.exit(1);
  });
  return child;
});
process.on('exit', () => servers.forEach((child) => child.kill()));
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => process.exit(0));

process.env.VITE_DEV_API_TARGET = `http://localhost:${API_PORT}`; // read by vite.config.js
const site = {
  root: fileURLToPath(new URL('..', import.meta.url)),
  logLevel: 'warn',
  // Not dist/, which belongs to `npm run build`.
  build: { outDir: 'node_modules/.e2e-dist', emptyOutDir: true },
};
await build(site);
await preview({ ...site, preview: { port: WEB_PORT, strictPort: true } });
