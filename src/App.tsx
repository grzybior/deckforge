import { useCallback, useEffect, useRef, useState } from 'react';
import { engine, DeckLocked, type DeckId, type TrackSource } from './audio/AudioEngine';
import { flashDeck } from './ui/flashDeck';
import { prefs } from './library/prefs';
import { midi } from './midi/MidiManager';
import { DeckView } from './components/DeckView';
import { Mixer } from './components/Mixer';
import { Browser, localItem, localSource, type LocalItem } from './components/Browser';
import { YtDlpUpdateBanner } from './components/YtDlpUpdateBanner';
import { keyboard } from './input/KeyboardManager';
import { library } from './library/store';
import { outputs } from './audio/outputController';
import { listOutputs } from './audio/outputs';
import { Settings } from './components/Settings';
import { FirstRunDisclaimer } from './components/FirstRunDisclaimer';
import { NeedsToolsDialog } from './components/NeedsToolsDialog';
import { BeatgridWaveform } from './components/BeatgridWaveform';
import { useRaf } from './components/hooks';
import { TopBar, type SettingsTab } from './components/TopBar';
import { TransportBar } from './components/TransportBar';
import { engine as audio, DECKS } from './audio/AudioEngine';
import { session } from './library/session';
import { uiHooks } from './actions';
import { watchCachePolicy } from './library/cachePolicy';
import { automix, automixUi } from './automix/automix';
import { recorder } from './recording/RecorderManager';

export default function App() {
  const [items, setItems] = useState<LocalItem[]>([]);
  const [toast, setToast] = useState('');
  const [settings, setSettings] = useState<SettingsTab | null>(null);
  const openSettings = useCallback((tab: SettingsTab) => setSettings(tab), []);
  const [learn, setLearn] = useState(false);
  const [full, setFull] = useState(false);
  const toggleFull = useCallback(() => setFull((v) => !v), []);
  uiHooks.toggleLibrary = toggleFull;

  const toggleLearn = useCallback(() => { setFull(false); setLearn((v) => !v); }, []);

  // zliczanie czasu gry do oznaczania "zagranych"
  const clock = useRef(performance.now());
  useRaf(() => {
    const now = performance.now();
    const dt = Math.min(1, (now - clock.current) / 1000);
    clock.current = now;
    for (const d of DECKS) {
      const st = audio.decks[d];
      session.tick(d, st.key, st.playing, st.duration, dt, audio.loadId(d), () => {
        const bpm = audio.currentBpm(d);
        return { title: st.title, artist: st.artist, bpm: bpm === null ? null : Math.round(bpm * 10) / 10, camelot: st.musicalKey?.camelot ?? null };
      });
    }
  });

  const [needsTools, setNeedsTools] = useState('');
  const [prefsReady, setPrefsReady] = useState(false);
  const notify = useCallback((msg: string) => {
    const tools = /NEEDS_TOOLS: (.*)/.exec(msg);
    if (tools) setNeedsTools(tools[1]);
    else setToast(msg);
  }, []);
  const addItems = useCallback((add: LocalItem[]) => {
    const audio = add.filter((i) => /\.(mp3|wav|flac|m4a|aac|ogg|opus)$/i.test(i.name));
    setItems((old) => [...old, ...audio.filter((a) => !old.some((o) => o.key === a.key))]);
  }, []);

  const load = useCallback(async (deck: DeckId, make: () => Promise<TrackSource>): Promise<boolean> => {
    try {
      if (engine.isLocked(deck)) throw new DeckLocked(deck); // zanim cokolwiek pobierzemy
      await engine.load(deck, await make());
      return true;
    } catch (e) {
      if (e instanceof DeckLocked) flashDeck(e.deck);
      notify(e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e));
      return false;
    }
  }, [notify]);

  automixUi.load = load;
  automixUi.notify = notify;
  uiHooks.record = () => void recorder.toggle();
  uiHooks.automix = () => automix.setEnabled(!automix.enabled);

  // przeciągnięty plik: proces główny rejestruje ścieżkę, dzięki temu można ją zapisać w playliście
  const dropFiles = useCallback(async (files: File[]) => {
    const added = (await Promise.all(files.map((f) => window.dj.registerDropped(f)))).flatMap((f) => (f ? [localItem(f)] : []));
    addItems(added);
    return added;
  }, [addItems]);
  const dropOnDeck = useCallback((deck: DeckId, file: File) => {
    void dropFiles([file]).then(([item]) => item && load(deck, () => localSource(item)));
  }, [dropFiles, load]);

  // wbudowana karta kontrolera: przy pierwszym podłączeniu Master 1/2 + słuchawki 3/4
  useEffect(() => {
    midi.onDevice = (mapping) => {
      if (!mapping.audioMatch || outputs.hasSaved) return;
      void listOutputs().then((list) => {
        const out = list.find((d) => d.label.toLowerCase().includes(mapping.audioMatch!.toLowerCase()));
        if (out) void outputs.choose({ masterSink: out.deviceId, masterLabel: out.label, cueSink: out.deviceId, cueLabel: out.label, cueChannels: 'auto' });
      });
    };
  }, []);

  // plik upuszczony na pad samplera zastępuje sample
  const loadSample = useCallback(async (deck: DeckId, slot: number, file: File) => {
    try {
      await engine.loadSample(deck, slot, file.name.replace(/\.[^.]+$/, ''), await file.arrayBuffer());
    } catch (e) {
      notify(e instanceof Error ? e.message : String(e));
    }
  }, [notify]);
  useEffect(() => {
    engine.onError = notify;
    recorder.onNotice = notify;
    session.onEntry = (start, entry) => void window.dj.addHistory(start, entry).catch(() => {});
    let stopCache = () => {};
    const stopFinalize = window.dj.onRecordFinalize(() => void recorder.stop());
    library.onError = notify;
    outputs.onNotice = notify;
    const detachKeyboard = keyboard.attach();
    let stopOutputs: (() => void) | undefined;
    void (async () => {
      await engine.init();
      await keyboard.load();
      await prefs.load();
      setPrefsReady(true);
      stopCache = watchCachePolicy();
      await library.init();
      stopOutputs = await outputs.start();
      await midi.start();
    })().catch((e) => notify(`Start: ${e.message}`));
    const stopDrop = (e: Event) => e.preventDefault(); // upuszczony plik nie może przeładować okna
    window.addEventListener('dragover', stopDrop);
    window.addEventListener('drop', stopDrop);
    return () => {
      window.removeEventListener('dragover', stopDrop);
      window.removeEventListener('drop', stopDrop);
      midi.stop();
      detachKeyboard();
      stopFinalize();
      stopCache();
      stopOutputs?.();
    };
  }, [notify]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(''), 6000);
    return () => clearTimeout(t);
  }, [toast]);

  // Esc zamyka okna (pozostałe skróty obsługuje KeyboardManager)
  useEffect(() => {
    const esc = (e: KeyboardEvent) => {
      if (e.code === 'Escape') { setNeedsTools(''); setLearn(false); setSettings(null); midi.learn(null); }
    };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, []);

  // MIDI Learn: przechwytujemy kliknięcie zanim dotrze do kontrolki
  useEffect(() => {
    if (!learn) return;
    const grab = (e: Event) => {
      const el = (e.target as HTMLElement).closest('[data-midi]');
      if (!el) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.type === 'pointerdown') {
        document.querySelector('.learn-target')?.classList.remove('learn-target');
        el.classList.add('learn-target');
        midi.learn(el.getAttribute('data-midi'));
      }
    };
    const types = ['pointerdown', 'click', 'dblclick', 'contextmenu', 'wheel'];
    types.forEach((t) => window.addEventListener(t, grab, { capture: true, passive: false }));
    return () => {
      types.forEach((t) => window.removeEventListener(t, grab, { capture: true }));
      document.querySelector('.learn-target')?.classList.remove('learn-target');
      midi.learn(null);
    };
  }, [learn]);

  return (
    <div className={`grid h-full grid-cols-[minmax(0,1fr)] gap-1.5 overflow-hidden p-1.5 ${full ? 'grid-rows-[auto_auto_minmax(0,1fr)]' : 'grid-rows-[auto_minmax(0,53fr)_minmax(0,47fr)]'} ${learn ? 'learn' : ''}`}>
      <TopBar learn={learn} toggleLearn={toggleLearn} openSettings={openSettings} />
      {!full && (
        <div className="flex min-h-0 flex-col gap-1.5">
          <div className="flex h-[6.5rem] shrink-0 flex-col"><BeatgridWaveform /></div>
          <main className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_18rem_minmax(0,1fr)] gap-1.5">
            <DeckView deck="a" onDropFile={dropOnDeck} onDropSample={loadSample} />
            <Mixer />
            <DeckView deck="b" onDropFile={dropOnDeck} onDropSample={loadSample} />
          </main>
        </div>
      )}
      {full && <TransportBar />}
      <Browser full={full} toggleFull={toggleFull} items={items} addItems={addItems} dropFiles={dropFiles} load={load} notify={notify} />
      <YtDlpUpdateBanner />
      {settings && <Settings initial={settings} onClose={() => setSettings(null)} />}
      {needsTools && <NeedsToolsDialog reason={needsTools} onClose={() => setNeedsTools('')} onConfigure={() => { setNeedsTools(''); setSettings('Źródła zewnętrzne'); }} />}
      <FirstRunDisclaimer ready={prefsReady} />
      {toast && <div role="alert" className="fixed right-4 bottom-4 z-30 max-w-md rounded-xl border border-warn bg-elevated p-3 text-sm" onClick={() => setToast('')}>{toast}</div>}
    </div>
  );
}
