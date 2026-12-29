// Instalator bez yt-dlp/deno byłby bezużyteczny dla YouTube - przerwij budowanie.
import { existsSync } from 'node:fs';
const missing = ['bin/yt-dlp.exe', 'bin/deno.exe'].filter((f) => !existsSync(f));
if (missing.length) {
  console.error(`Brak plików: ${missing.join(', ')}. Uruchom: npm run fetch-bin`);
  process.exit(1);
}
