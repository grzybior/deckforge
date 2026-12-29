import { spawn } from 'node:child_process';
import { createServer } from 'vite';
import electronPath from 'electron';

await import('./build-electron.mjs');
const server = await createServer();
await server.listen();
const child = spawn(electronPath, ['.'], {
  stdio: 'inherit',
  env: { ...process.env, VITE_DEV_SERVER_URL: 'http://localhost:5173' },
});
child.on('exit', async () => {
  await server.close();
  process.exit(0);
});
