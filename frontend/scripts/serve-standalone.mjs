// Serves the standalone build (as in production): copies static assets next to server.js, then starts it on 3880.
import { cpSync, existsSync } from 'node:fs';
import { spawn } from 'node:child_process';

const root = '.next/standalone';
if (!existsSync(`${root}/server.js`)) throw new Error('Run `npm run build` first.');
cpSync('.next/static', `${root}/.next/static`, { recursive: true });
if (existsSync('public')) cpSync('public', `${root}/public`, { recursive: true });
const child = spawn('node', [`${root}/server.js`], {
  stdio: 'inherit',
  env: { ...process.env, PORT: process.env.PORT ?? '3880', HOSTNAME: '127.0.0.1' },
});
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => child.kill(sig));
child.on('exit', (code) => process.exit(code ?? 0));
