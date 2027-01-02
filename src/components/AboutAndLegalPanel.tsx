import { useEffect, useState } from 'react';
import { APP_NAME, APP_TAGLINE } from '../config/appInfo';
import { DISCLAIMER_EN, DISCLAIMER_PL, LICENSES } from '../config/legal';

export function AboutAndLegalPanel() {
  const [version, setVersion] = useState('');
  useEffect(() => void window.dj.getAppVersion().then(setVersion), []);
  return (
    <div className="space-y-4 text-xs select-text">
      <div className="flex items-center gap-3">
        <img src="./assets/deckyt-logo.png" alt="" className="h-10 w-10" />
        <div>
          <h3 className="text-sm font-bold">{APP_NAME} <span className="font-mono font-normal text-zinc-400">v{version}</span></h3>
          <p className="text-zinc-400">{APP_TAGLINE}</p>
          <p className="text-zinc-400">Licencja aplikacji: MIT © 2027 grzybior</p>
        </div>
      </div>
      <section className="space-y-2">
        <h4 className="font-bold">Wyłączenie odpowiedzialności / Disclaimer</h4>
        <p>{DISCLAIMER_PL}</p>
        <p lang="en" className="text-zinc-400">{DISCLAIMER_EN}</p>
      </section>
      <section className="space-y-1">
        <h4 className="font-bold">Licencje bibliotek (Third-Party Licenses)</h4>
        <ul>
          {LICENSES.map(([name, license]) => (
            <li key={name} className="flex justify-between gap-3 border-b border-subtle py-0.5"><span>{name}</span><span className="whitespace-nowrap text-zinc-400">{license}</span></li>
          ))}
        </ul>
        <p className="text-zinc-400">
          Narzędzia zewnętrzne (yt-dlp, Deno, FFmpeg) nie są częścią aplikacji. Jeśli sam je dodasz, podlegają własnym licencjom (Unlicense / MIT / LGPL / GPL).
          Pełne teksty licencji: plik THIRD_PARTY_NOTICES.txt w folderze programu.
        </p>
      </section>
    </div>
  );
}
