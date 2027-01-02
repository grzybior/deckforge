// Buduje THIRD_PARTY_NOTICES.txt z licencji pakietów, które trafiają do aplikacji.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const pkg = (name) => JSON.parse(readFileSync(path.join('node_modules', name, 'package.json'), 'utf8'));
const root = JSON.parse(readFileSync('package.json', 'utf8'));
// dependencies + to, co Vite wkompilowuje w interfejs
const queue = [...Object.keys(root.dependencies), '@tanstack/react-virtual', 'tailwindcss', '@fontsource-variable/inter', '@fontsource-variable/jetbrains-mono', 'electron'];
const seen = new Map();
while (queue.length) {
  const name = queue.shift();
  if (seen.has(name)) continue;
  const p = pkg(name);
  seen.set(name, p);
  if (name !== 'electron') queue.push(...Object.keys(p.dependencies ?? {}));
}

const parts = [...seen.keys()].sort().map((name) => {
  const dir = path.join('node_modules', name);
  const file = readdirSync(dir).find((f) => /^(licen[cs]e|copying)/i.test(f));
  const text = file ? readFileSync(path.join(dir, file), 'utf8').trim() : '(brak pliku licencji w pakiecie)';
  return `${'='.repeat(72)}\n${name} ${seen.get(name).version} — ${seen.get(name).license}\n${'='.repeat(72)}\n${text}\n`;
});

const header = `THIRD-PARTY NOTICES

Electron includes Chromium, Node.js (with SQLite, public domain) and an FFmpeg library licensed
under the LGPL. Their notices are in LICENSES.chromium.html next to this file.

yt-dlp, Deno and FFmpeg command line tools are NOT distributed with this application. If you add
them yourself, their own licenses apply.
`;
writeFileSync('THIRD_PARTY_NOTICES.txt', `${header}\n${parts.join('\n')}`);
console.log(`THIRD_PARTY_NOTICES.txt: ${seen.size} pakietów`);
if (!existsSync('LICENSE')) console.warn('Uwaga: brak pliku LICENSE.');
