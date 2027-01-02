import { APP_NAME, APP_TAGLINE } from '../config/appInfo';
import { DISCLAIMER_EN, DISCLAIMER_PL } from '../config/legal';
import { prefs } from '../library/prefs';
import { usePrefs } from './hooks';

/** Jednorazowe okno powitalne; zgoda zapisuje się w ustawieniach. */
export function FirstRunDisclaimer({ ready }: { ready: boolean }) {
  const { acceptedDisclaimer } = usePrefs();
  if (!ready || acceptedDisclaimer) return null;
  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/80" role="dialog" aria-modal="true" aria-label="Witaj">
      <div className="max-h-[90vh] w-[34rem] space-y-3 overflow-y-auto rounded-xl border border-line bg-elevated p-5 text-sm">
        <h2 className="text-lg font-bold">{APP_NAME}</h2>
        <p className="text-xs text-zinc-400">{APP_TAGLINE}</p>
        <p><b>Local-First:</b> aplikacja od razu miksuje pliki z Twojego dysku. Narzędzia do źródeł sieciowych nie są dołączone — możesz je dodać sam w Ustawienia → Źródła zewnętrzne.</p>
        <p className="text-xs">{DISCLAIMER_PL}</p>
        <p lang="en" className="text-xs text-zinc-400">{DISCLAIMER_EN}</p>
        <button className="btn btn-on w-full !py-2" autoFocus onClick={() => prefs.set({ acceptedDisclaimer: true })}>Rozumiem i akceptuję</button>
      </div>
    </div>
  );
}
