import { build } from 'esbuild';

const common = { bundle: true, platform: 'node', format: 'cjs', target: 'node22', external: ['electron', 'electron-updater'], outdir: 'dist-electron' };
await build({ ...common, entryPoints: ['electron/main.ts'] });
await build({ ...common, entryPoints: ['electron/preload.ts'] });
