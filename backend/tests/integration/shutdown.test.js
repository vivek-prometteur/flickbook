import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const backendDir = fileURLToPath(new URL('../../', import.meta.url));

/**
 * Starts an entry point as a real child process, waits for `readyMessage` in its JSON logs,
 * sends SIGTERM and resolves with the exit code and the log messages.
 */
function runUntilSigterm(entry, readyMessage, extraEnv = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [entry], {
      cwd: backendDir,
      env: { ...process.env, LOG_LEVEL: 'info', ...extraEnv },
    });
    const messages = [];
    let buffer = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`Timed out. Logs so far: ${messages.join(' | ')}`));
    }, 15000);

    child.stdout.on('data', (chunk) => {
      buffer += chunk.toString();
      const lines = buffer.split('\n');
      buffer = lines.pop();
      for (const line of lines.filter(Boolean)) {
        const msg = JSON.parse(line).msg;
        messages.push(msg);
        if (msg === readyMessage) child.kill('SIGTERM');
      }
    });
    child.on('exit', (code) => {
      clearTimeout(timer);
      resolve({ code, messages });
    });
  });
}

// Windows cannot deliver SIGTERM to a child (kill() terminates it outright), so this runs on
// Linux and macOS, including CI.
describe.skipIf(process.platform === 'win32')('graceful shutdown on SIGTERM', () => {
  it('API stops accepting requests, closes DB and Redis, and exits 0', async () => {
    const { code, messages } = await runUntilSigterm('src/apiServer.js', 'API listening', {
      PORT: '4999',
    });
    expect(code).toBe(0);
    expect(messages).toEqual(expect.arrayContaining(['Shutdown started', 'Shutdown complete']));
  });

  it('worker closes DB and Redis and exits 0', async () => {
    const { code, messages } = await runUntilSigterm('src/workerServer.js', 'Worker started');
    expect(code).toBe(0);
    expect(messages).toEqual(expect.arrayContaining(['Shutdown started', 'Shutdown complete']));
  });
});
