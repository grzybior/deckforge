// Pobiera yt-dlp.exe i deno.exe (runtime JS wymagany przez yt-dlp dla YouTube) do ./bin
import { mkdir, writeFile, rm } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';

async function get(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}: ${url}`);
  return Buffer.from(await res.arrayBuffer());
}

await mkdir('bin', { recursive: true });

const ytBase = 'https://github.com/yt-dlp/yt-dlp/releases/latest/download';
const exe = await get(`${ytBase}/yt-dlp.exe`);
const sums = (await get(`${ytBase}/SHA2-256SUMS`)).toString();
const expected = sums.split('\n').find((l) => l.trim().endsWith(' yt-dlp.exe'))?.split(/\s+/)[0];
const actual = createHash('sha256').update(exe).digest('hex');
if (expected !== actual) throw new Error('Niezgodna suma SHA-256 dla yt-dlp.exe');
await writeFile('bin/yt-dlp.exe', exe);
console.log('OK bin/yt-dlp.exe');

const zip = await get('https://github.com/denoland/deno/releases/latest/download/deno-x86_64-pc-windows-msvc.zip');
await writeFile('bin/deno.zip', zip);
// tar.exe wbudowany w Windows 10/11 rozpakowuje ZIP
const tar = process.platform === 'win32' ? `${process.env.SystemRoot}\\System32\\tar.exe` : 'bsdtar';
execFileSync(tar, ['-xf', 'deno.zip'], { cwd: 'bin' });
await rm('bin/deno.zip');
console.log('OK bin/deno.exe');
