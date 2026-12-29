import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';

await build({ entryPoints: ['tests/all.test.ts'], bundle: true, platform: 'node', format: 'esm', outfile: 'dist-electron/test.mjs' });
execFileSync(process.execPath, ['--test', 'dist-electron/test.mjs'], { stdio: 'inherit' });
