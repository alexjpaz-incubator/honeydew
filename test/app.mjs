// Starts test/worker.js in `wrangler dev`, on an empty local database.
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export async function startApp(port) {
  const base = `http://127.0.0.1:${port}`;
  const state = mkdtempSync(join(tmpdir(), 'honeydew-'));
  execFileSync('npx', ['wrangler', 'd1', 'migrations', 'apply', 'food-inventory', '--local', '--persist-to', state], { stdio: 'ignore' });
  const dev = spawn('npx', ['wrangler', 'dev', 'test/worker.js', '--local', '--port', String(port), '--inspector-port', String(port + 1000), '--ip', '127.0.0.1', '--persist-to', state], {
    stdio: 'ignore', detached: true,
  });
  const stop = () => {
    try { process.kill(-dev.pid); } catch {}
    rmSync(state, { recursive: true, force: true });
  };
  for (let i = 0; i < 120; i++) {
    try { if ((await fetch(`${base}/api/items`)).status === 403) return { base, stop }; } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  stop();
  throw new Error('wrangler dev did not start');
}
