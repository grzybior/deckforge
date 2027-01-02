import { ExternalToolsManager } from '../electron/ExternalToolsManager';
import { toMp3 } from '../electron/RecordingFile';
import { chmod } from 'node:fs/promises';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { detectBpm, findDownbeat, waveform } from '../src/audio/analysis';
import { analyzeKey, compatible, toTrackKey } from '../src/audio/KeyAnalyzer';
import { parsePlaylistId, parseVideoId } from '../electron/ytdlp';
import type { MidiMapping } from '../shared/types';
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { classifyError } from '../electron/ytdlp';
import { parseUpdateLine } from '../electron/YtDlpManager';
import { PlaylistStorage } from '../electron/PlaylistStorage';
import { ACTIONS, DEFAULT_BINDINGS, comboOf } from '../src/input/bindings';
import { resolveOutputs } from '../src/audio/outputs';
import { expandWave, newTrack, parseKey, withBpm } from '../src/library/track';
import { migrateLegacyUserData, MARKER } from '../electron/migrate';
import { jogTime } from '../src/components/jogTime';
import { camelotRank, nextSort, sortTracks } from '../src/library/sort';
import { PlayedTracker } from '../src/library/session';
import { LOOP_SIZES, loopId, loopStart, wrapPosition } from '../src/audio/loops';
import { readFileSync } from 'node:fs';
import { beatOne, firstSound, gainFor, loudness } from '../src/audio/AudioAnalyzer';
import { formatSetlist } from '../electron/SetlistExporter';
import { createBackup, readBackup, restoreBackup } from '../electron/BackupManager';
import { zip } from '../electron/zip';
import { PlayedTracker as Tracker } from '../src/library/session';
import { quantizedJump, snapTime } from '../src/audio/loops';
import { AutomixController, type AutomixHost, type AutomixDeck } from '../src/automix/AutomixController';
import { RecordingFile } from '../electron/RecordingFile';
import { sanitizePreferences } from '../electron/preferences';
import { keyDistance, pickHarmonic, tempoDistance } from '../src/automix/harmony';
import { DatabaseManager } from '../electron/DatabaseManager';
import { CacheManager } from '../electron/CacheManager';
import { readdir, utimes } from 'node:fs/promises';
import { PlaylistScanner, applyAnalysis } from '../src/library/PlaylistScanner';

const SR = 44100;

test('BPM z syntetycznej stopy', () => {
  for (const bpm of [90, 124, 128, 140]) {
    const x = new Float32Array(SR * 30);
    for (let t = 0.1; t < 30; t += 60 / bpm) {
      const s = Math.round(t * SR);
      for (let i = 0; i < 4000 && s + i < x.length; i++) x[s + i] = Math.sin((2 * Math.PI * 60 * i) / SR) * Math.exp(-i / 800);
    }
    const r = detectBpm(x, SR);
    assert.ok(Math.abs(r.bpm! - bpm) < 0.15, `${bpm} -> ${r.bpm}`);
  }
});

test('tonacja akordu a-moll', () => {
  const x = new Float32Array(SR * 10);
  for (let i = 0; i < x.length; i++) x[i] = [220, 261.63, 329.63, 440].reduce((s, f) => s + 0.2 * Math.sin((2 * Math.PI * f * i) / SR), 0);
  assert.equal(analyzeKey(x, SR)?.camelot, '8A');
});

test('linki YouTube: tylko pojedyncze filmy z dozwolonych domen', () => {
  for (const u of ['dQw4w9WgXcQ', 'https://youtu.be/dQw4w9WgXcQ?t=3', 'https://music.youtube.com/watch?v=dQw4w9WgXcQ&list=x', 'https://www.youtube.com/shorts/dQw4w9WgXcQ']) {
    assert.equal(parseVideoId(u), 'dQw4w9WgXcQ');
  }
  for (const u of ['https://evil.com/watch?v=dQw4w9WgXcQ', '--exec=calc', 'https://youtube.com/playlist?list=abc']) assert.throws(() => parseVideoId(u));
});

test('worklet: odtwarzanie, pętla, scratch wstecz', async () => {
  let Proc: any;
  const g = globalThis as any;
  g.sampleRate = SR;
  g.currentFrame = 0;
  g.AudioWorkletProcessor = class { port = { postMessage: () => {}, onmessage: null }; };
  g.registerProcessor = (_n: string, c: unknown) => (Proc = c);
  new Function(readFileSync('public/deck-processor.js', 'utf8'))();
  const p = new Proc();
  const run = (blocks: number) => { for (let i = 0; i < blocks; i++) p.process([], [[new Float32Array(128), new Float32Array(128)]]); };
  p.onMessage({ type: 'load', channels: [new Float32Array(SR * 5).fill(0.5)] });
  p.onMessage({ type: 'play' });
  run(345);
  assert.ok(Math.abs(p.pos / SR - 1) < 0.01);
  p.onMessage({ type: 'loop', loop: { start: 1, end: 1.5 } });
  run(2000);
  assert.ok(p.pos / SR >= 1 && p.pos / SR < 1.5);
  const before = p.pos;
  p.onMessage({ type: 'scratchStart' });
  p.onMessage({ type: 'scratchMove', delta: -0.5 });
  run(200);
  assert.ok(Math.abs(before - p.pos - 0.5 * SR) < 100);
});

test('Starlight: każde wiązanie trafia w istniejącą akcję, komunikaty są unikalne', async () => {
  const g = globalThis as any;
  g.localStorage = { getItem: () => null, setItem: () => {} };
  g.window = { setTimeout, dj: {} };
  g.AudioContext = class { currentTime = 0; resume() { return Promise.resolve(); } };
  const { isControl, controlKind } = await import('../src/actions');
  const { engine } = await import('../src/audio/AudioEngine');
  const { MidiManager, ledState } = await import('../src/midi/MidiManager');
  for (const file of ['hercules-starlight', 'numark-party-mix']) {
    const m = JSON.parse(readFileSync(`mappings/${file}.json`, 'utf8')) as MidiMapping;
    const seen = new Set<string>();
    for (const b of m.bindings) {
      assert.ok(isControl(b.control), `brak akcji ${b.control}`);
      assert.equal(b.mode === 'button' ? 'button' : b.mode === 'absolute' ? 'absolute' : 'relative', controlKind(b.control), b.control);
      for (const n of [b.number, b.lsb]) {
        if (n === undefined) continue;
        const key = `${b.type}:${b.channel}:${n}`;
        assert.ok(!seen.has(key), `duplikat ${key}`);
        seen.add(key);
      }
    }
    for (const l of m.leds ?? []) assert.doesNotThrow(() => ledState(l.control));
  }
  // komunikaty "z kontrolera" -> stan silnika
  const mm = new MidiManager() as any;
  mm.presets = [JSON.parse(readFileSync('mappings/hercules-starlight.json', 'utf8'))];
  const send = (...d: number[]) => mm.onMessage('DJControl Starlight', new Uint8Array(d));
  send(0xb0, 0x00, 127); assert.equal(engine.mix.crossfader, 1);
  send(0xb1, 0x00, 0); assert.equal(engine.mix.channels.a.fader, 0);
  // soft takeover: gałka z dala od wartości nic nie zmienia, dopóki jej nie dogoni
  send(0xb2, 0x02, 127); assert.equal(engine.mix.channels.b.low, 0.5);
  send(0xb2, 0x02, 40); send(0xb2, 0x02, 127); assert.equal(engine.mix.channels.b.low, 1);
  send(0xb1, 0x08, 127); send(0xb1, 0x28, 127); assert.equal(engine.decks.a.pitch, 0);
  send(0xb1, 0x08, 30); send(0xb1, 0x08, 127); assert.equal(engine.decks.a.pitch, 1);
  send(0xb2, 0x08, 64); send(0xb2, 0x08, 0); send(0xb2, 0x28, 0); assert.equal(engine.decks.b.pitch, -1);
  assert.equal(engine.decks.a.pitchRange, 10);
  send(0x92, 0x0c, 127); assert.equal(engine.mix.channels.b.pfl, true);
  send(0x91, 0x03, 127); assert.equal(engine.decks.a.scratchMode, false); assert.equal(engine.decks.b.scratchMode, false);
  send(0x94, 0x0c, 127); assert.equal(engine.mix.cueMix, 1);
  send(0x95, 0x0c, 127); assert.equal(engine.mix.split, true);
  send(0x96, 0x21, 127); assert.equal(engine.decks.a.fx.slots[1], true);
  send(0x97, 0x29, 127); assert.equal(engine.decks.b.fx.variant[1], 1);
  send(0x90, 0x03, 127); assert.equal(engine.shift, true);
});

test('Camelot i zgodność harmoniczna', () => {
  assert.equal(toTrackKey(0, false).camelot, '8B');
  assert.equal(toTrackKey(9, true).camelot, '8A');
  const k = (n: number, minor: boolean) => ({ ...toTrackKey(9, minor), number: n, letter: (minor ? 'A' : 'B') as 'A' | 'B' });
  assert.ok(compatible(k(8, true), k(9, true)) && compatible(k(12, true), k(1, true)) && compatible(k(8, true), k(8, false)));
  assert.ok(!compatible(k(8, true), k(10, true)) && !compatible(k(8, true), k(9, false)));
});

test('downbeat: akcent na trzecim uderzeniu', () => {
  const x = new Float32Array(SR * 20);
  for (let n = 0; n < 38; n++) {
    const s = Math.round((0.2 + n * 0.5) * SR), amp = n % 4 === 2 ? 1 : 0.3;
    for (let i = 0; i < 4000; i++) x[s + i] = amp * Math.sin((2 * Math.PI * 60 * i) / SR) * Math.exp(-i / 800);
  }
  assert.ok(Math.abs(findDownbeat(waveform(x, SR), 120, 0.2) - 1.2) < 0.01);
});

test('linki playlist', () => {
  assert.equal(parsePlaylistId('https://music.youtube.com/playlist?list=PL1234567890abc'), 'PL1234567890abc');
  assert.equal(parsePlaylistId('https://evil.com/playlist?list=PL123'), null);
  assert.equal(parsePlaylistId('https://youtu.be/dQw4w9WgXcQ'), null);
});

test('key lock trzyma wysokość dźwięku, a roll wraca na miejsce (slip)', () => {
  let Proc: any;
  const g = globalThis as any;
  g.sampleRate = SR; g.currentFrame = 0;
  g.AudioWorkletProcessor = class { port = { postMessage: () => {}, onmessage: null }; };
  g.registerProcessor = (_n: string, c: unknown) => (Proc = c);
  new Function(readFileSync('public/deck-processor.js', 'utf8'))();
  const tone = Float32Array.from({ length: SR * 10 }, (_, i) => Math.sin((2 * Math.PI * 440 * i) / SR));
  const frequency = (keyLock: boolean) => {
    const p = new Proc();
    p.onMessage({ type: 'load', channels: [tone] });
    p.onMessage({ type: 'rate', rate: 1.1 });
    p.onMessage({ type: 'keyLock', on: keyLock });
    p.onMessage({ type: 'play' });
    const out: number[] = [];
    for (let b = 0; b < 700; b++) { const o = [new Float32Array(128)]; p.process([], [o]); out.push(...o[0]); }
    let crossings = 0;
    for (let i = 4097; i < out.length; i++) if (out[i - 1] < 0 && out[i] >= 0) crossings++;
    assert.ok(Math.abs(p.pos / (700 * 128) - 1.1) < 0.001);
    return crossings / ((out.length - 4097) / SR);
  };
  assert.ok(Math.abs(frequency(true) - 440) < 4, `lock: ${frequency(true)}`);
  assert.ok(Math.abs(frequency(false) - 484) < 3);

  const p = new Proc();
  p.onMessage({ type: 'load', channels: [tone] });
  p.onMessage({ type: 'play' });
  const run = (n: number) => { for (let b = 0; b < n; b++) p.process([], [[new Float32Array(128)]]); };
  run(100);
  p.onMessage({ type: 'roll', length: 0.1 });
  run(300);
  assert.ok(p.pos < 100 * 128 + 0.1 * SR);
  p.onMessage({ type: 'roll', length: 0 });
  assert.equal(Math.round(p.pos), 400 * 128);
});

test('downbeat: stopa od pierwszej próbki to takt 1', () => {
  const x = new Float32Array(SR * 20);
  for (let t = 0; t < 19; t += 60 / 126) {
    const s = Math.round(t * SR);
    for (let i = 0; i < 4000 && s + i < x.length; i++) x[s + i] = Math.sin((2 * Math.PI * 60 * i) / SR) * Math.exp(-i / 800);
  }
  const { bpm, offset } = detectBpm(x, SR);
  assert.ok(Math.abs(findDownbeat(waveform(x, SR), bpm!, offset)) < 0.03);
});

// ---------- 1.1: biblioteka, aktualizacje, klawiatura, wyjścia ----------
test('parser wyjścia yt-dlp -U', () => {
  assert.equal(parseUpdateLine('yt-dlp is up to date (stable@2026.12.12)')?.phase, 'up-to-date');
  assert.equal(parseUpdateLine('Updating to stable@2027.01.01 ...')?.phase, 'downloading');
  const done = parseUpdateLine('Updated yt-dlp to stable@2027.01.01');
  assert.equal(done?.phase, 'verifying');
  assert.equal(done?.version, '2027.01.01');
  assert.equal(parseUpdateLine('[debug] nic'), null);
});

test('błędy yt-dlp: martwe filmy kontra problemy przejściowe', () => {
  assert.equal(classifyError('ERROR: Private video. Sign in').status, 'unavailable');
  assert.equal(classifyError('ERROR: Video unavailable. This video has been removed').status, 'unavailable');
  assert.equal(classifyError('Sign in to confirm your age').status, 'unavailable');
  assert.equal(classifyError('Sign in to confirm you’re not a bot').rateLimited, true);
  assert.equal(classifyError('Unable to download webpage: getaddrinfo failed').status, 'unknown');
});

test('domyślne skróty: bez konfliktów i dla każdej akcji', () => {
  const used = Object.values(DEFAULT_BINDINGS);
  assert.equal(new Set(used).size, used.length);
  for (const a of ACTIONS) assert.ok(DEFAULT_BINDINGS[a.id], a.id);
  assert.equal(comboOf({ code: 'KeyA', ctrlKey: true, shiftKey: true, altKey: false, metaKey: false }), 'Ctrl+Shift+KeyA');
  assert.equal(comboOf({ code: 'ShiftLeft', ctrlKey: false, shiftKey: true, altKey: false, metaKey: false }), null);
});

test('odłączone urządzenia: master wraca na domyślne, słuchawki się wyłączają', () => {
  const wanted = { masterSink: 'x', masterLabel: 'USB', cueSink: 'y', cueLabel: 'Starlight', cueChannels: 'auto' as const };
  const gone = resolveOutputs(wanted, []);
  assert.equal(gone.active.masterSink, '');
  assert.equal(gone.active.cueSink, 'off');
  assert.equal(gone.missing.length, 2);
  assert.equal(resolveOutputs(wanted, [{ deviceId: 'nowe', label: 'Starlight' }]).active.cueSink, 'nowe');
});

const sample = () => newTrack({ sourceType: 'local', pathOrUrl: '/muzyka/a.mp3', title: 'A', artist: 'B' });
const analysed = () => {
  const data = new Uint8Array(20000).fill(100);
  return { duration: 200, analysis: { wave: { binsPerSec: 100, peak: data, low: data, mid: data, high: data }, bpm: 70, beatOffset: 0.2, key: toTrackKey(9, true) } };
};

test('analiza nie nadpisuje zablokowanego BPM, a wymuszenie tak', () => {
  const locked = withBpm({ ...sample(), bpm: 70, beatGridOffset: 1 }, 140);
  const kept = applyAnalysis(locked, analysed(), false);
  assert.equal(kept.bpm, 140);
  assert.equal(kept.originalBpm, 70);
  assert.equal(kept.beatGridOffset, 1);
  assert.equal(applyAnalysis(locked, analysed(), true).bpm, 70);
  assert.equal(kept.key, 'A minor');
  assert.equal(kept.camelot, '8A');
  assert.equal(parseKey(kept.key)?.camelot, '8A');
  assert.equal(kept.waveformPeaks?.points, 3000);
  assert.equal(expandWave(kept.waveformPeaks!, 200).peak[10], 100);
});

test('playlisty: zapis, odczyt, eksport i import; niebezpieczne wpisy odrzucane', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'df-'));
  const store = new PlaylistStorage(path.join(dir, 'playlists'));
  const track = { ...applyAnalysis(sample(), analysed(), false), hotCues: [{ index: 1, time: 5, label: 'x', color: 'red' }] };
  const bad = { ...sample(), pathOrUrl: '/etc/passwd' };
  const list = { version: 1 as const, id: 'test', name: 'Test', createdAt: 1, updatedAt: 1, tracks: [track, bad] };
  await store.save(list);
  const back = await store.load('test');
  assert.equal(back.tracks.length, 1);
  assert.deepEqual(back.tracks[0].hotCues, track.hotCues);
  await store.exportTo(back, path.join(dir, 'export.json'));
  const imported = await store.importFrom(path.join(dir, 'export.json'));
  assert.notEqual(imported.id, 'test');
  assert.equal((await store.list()).length, 2);
  await assert.rejects(async () => store.load('../x'));
  await rm(dir, { recursive: true, force: true });
});

test('skaner: statusy, limit równoległości, błąd sieci nie zabija utworu', async () => {
  const tracks = new Map(['ok', 'brak', 'siec', 'prywatny'].map((n) => [n, { ...(n === 'ok' || n === 'brak' ? sample() : newTrack({ sourceType: 'youtube', pathOrUrl: `https://www.youtube.com/watch?v=${n.padEnd(11, 'x')}`, title: n, artist: '' })), id: n, pathOrUrl: n === 'ok' || n === 'brak' ? `/m/${n}.mp3` : `https://www.youtube.com/watch?v=${n.padEnd(11, 'x')}` }]));
  let now = 0, max = 0, finished = 0;
  const scanner = new PlaylistScanner({
    youtubeDelayMs: 0,
    api: {
      fileExists: async (p) => p.includes('ok'),
      readFile: async () => new ArrayBuffer(8),
      ytCheck: async (id) => (id.startsWith('siec') ? { status: 'unknown', duration: null, reason: 'offline' } : { status: 'unavailable', duration: null, reason: 'Film prywatny' }),
      ytDownload: async () => { throw new Error('nie powinno'); },
      ytRead: async () => new ArrayBuffer(0),
      ytCancel: async () => {},
    },
    analyse: async () => { max = Math.max(max, ++now); await new Promise((r) => setTimeout(r, 5)); now--; return analysed(); },
    onTrack: (id, change) => tracks.set(id, change(tracks.get(id)!)),
    onProgress: (p) => { finished = p.done; },
  });
  await scanner.scan([...tracks.values()]);
  assert.equal(finished, 4);
  assert.ok(max <= 2);
  assert.equal(tracks.get('ok')!.status, 'available');
  assert.equal(tracks.get('brak')!.status, 'unavailable');
  assert.equal(tracks.get('siec')!.status, 'pending');
  assert.equal(tracks.get('prywatny')!.errorReason, 'Film prywatny');
});

// ---------- 1.2: sortowanie, sesja, jog, migracja ----------
test('sortowanie: Camelot po kole, polskie znaki, braki na końcu, oryginał bez zmian', () => {
  assert.ok(camelotRank('9A')! < camelotRank('10A')!);
  assert.ok(camelotRank('1B')! < camelotRank('2A')!);
  const t = (title: string, camelot: string | null) => ({ ...sample(), title, camelot });
  const list = [t('Łódź', '10A'), t('Lato', null), t('Zima', '9A')];
  const names = (column: 'title' | 'key', dir: 1 | -1) => sortTracks(list, { column, dir }, new Set()).map((x) => x.title);
  assert.deepEqual(names('title', 1), ['Lato', 'Łódź', 'Zima']);
  assert.deepEqual(names('key', 1), ['Zima', 'Łódź', 'Lato']);
  assert.deepEqual(names('key', -1), ['Łódź', 'Zima', 'Lato']);
  assert.equal(list[0].title, 'Łódź');
  assert.equal(nextSort(nextSort(nextSort(null, 'bpm'), 'bpm'), 'bpm'), null);
});

test('zagrane dopiero po 15 s gry tego samego utworu', () => {
  const s = new PlayedTracker();
  for (let i = 0; i < 14; i++) s.tick('a', 'x', true, 200, 1);
  s.tick('a', 'x', false, 200, 60);
  assert.equal(s.playedTrackIds.has('x'), false);
  s.tick('a', 'x', true, 200, 1);
  assert.equal(s.playedTrackIds.has('x'), true);
  s.clear();
  assert.equal(s.playedTrackIds.size, 0);
});

test('licznik w jogu: format i ostrzeżenia', () => {
  assert.deepEqual(jogTime(0, 222, false), { text: '-03:42', warning: 'none' });
  assert.equal(jogTime(195, 222, false).warning, 'soon');
  assert.equal(jogTime(210, 222, false).warning, 'urgent');
  assert.equal(jogTime(62, 222, true).text, '01:02');
  assert.equal(jogTime(0, 0, false).text, '--:--');
});

test('migracja danych: kopiuje raz, nie usuwa starych i nie nadpisuje nowych', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'mig-'));
  const old = path.join(dir, 'DeckForge'), next = path.join(dir, 'deckYT');
  await mkdir(path.join(old, 'playlists'), { recursive: true });
  await mkdir(path.join(old, 'Local Storage'), { recursive: true });
  await writeFile(path.join(old, 'playlists', 'a.json'), 'A');
  await writeFile(path.join(old, 'Local Storage', 'LOCK'), '');
  await writeFile(path.join(old, 'keyboard-bindings.json'), 'K');
  assert.equal(migrateLegacyUserData(next, [old]), 'migrated');
  assert.equal(await readFile(path.join(next, 'playlists', 'a.json'), 'utf8'), 'A');
  assert.equal(await readFile(path.join(old, 'keyboard-bindings.json'), 'utf8'), 'K');
  await stat(path.join(next, MARKER));
  assert.equal(migrateLegacyUserData(next, [old]), 'skipped');
  const used = path.join(dir, 'inne');
  await mkdir(used, { recursive: true });
  await writeFile(path.join(used, 'keyboard-bindings.json'), 'nowe');
  assert.equal(migrateLegacyUserData(used, [old]), 'skipped');
  await rm(dir, { recursive: true, force: true });
});

// ---------- 1.3: małe pętle i skróty ładowania ----------
test('granice małych pętli i identyfikatory', () => {
  assert.equal(loopStart(1.3, 0, 120, 0.25), 1.25);
  assert.equal(loopStart(1.3, 0, 120, 4), 1.5);
  assert.ok(Math.abs(wrapPosition(2.3, 1, 1.5) - 1.3) < 1e-9);
  assert.deepEqual(LOOP_SIZES.slice(0, 3).map(loopId), ['loop1_4', 'loop1_2', 'loop1']);
  assert.equal(DEFAULT_BINDINGS['library.loadA'], 'Ctrl+ArrowLeft');
  assert.equal(DEFAULT_BINDINGS['library.loadB'], 'Ctrl+ArrowRight');
});

test('worklet: zawijanie krótkiej pętli nie robi trzasku', () => {
  let Processor: any;
  const code = readFileSync('public/deck-processor.js', 'utf8');
  new Function('AudioWorkletProcessor', 'registerProcessor', 'sampleRate', 'currentFrame', code)(
    class { port = { postMessage() {}, onmessage: null }; }, (_n: string, c: unknown) => { Processor = c; }, 48000, 0);
  const p = new Processor();
  // sinus 100 Hz: koniec pętli celowo w innej fazie niż początek (skok bez wygładzenia ~1.0)
  const data = Float32Array.from({ length: 48000 }, (_, i) => 0.5 * Math.sin((2 * Math.PI * 100 * i) / 48000));
  p.onMessage({ type: 'load', channels: [data] });
  p.onMessage({ type: 'loop', loop: { start: 0.1025, end: 0.1575 } });
  p.onMessage({ type: 'play' });
  let previous = 0, biggest = 0, maxPos = 0;
  for (let block = 0; block < 300; block++) {
    const out = [[new Float32Array(128), new Float32Array(128)]];
    p.process([], out);
    for (const v of out[0][0]) { biggest = Math.max(biggest, Math.abs(v - previous)); previous = v; }
    maxPos = Math.max(maxPos, p.pos);
  }
  assert.ok(maxPos <= 0.1575 * 48000 + 1);
  assert.ok(biggest < 0.03, String(biggest));
});

// ---------- 1.4: głośność, setlista, kopia zapasowa ----------
test('głośność, ograniczenia korekcji i koniec ciszy', () => {
  const sr = 48000;
  const sine = (a: number, seconds: number, lead = 0) =>
    Float32Array.from({ length: (lead + seconds) * sr }, (_, i) => (i < lead * sr ? 0 : a * Math.sin((2 * Math.PI * 997 * i) / sr)));
  // sinus 997 Hz w obu kanałach: LUFS ≈ dBFS szczytu
  assert.ok(Math.abs(loudness(sine(0.1, 4), sr)! - -20) < 0.3);
  assert.ok(Math.abs(loudness(sine(0.1, 4, 8), sr)! - -20) < 0.6, 'cisza nie zaniża');
  assert.equal(loudness(new Float32Array(sr), sr), null);
  assert.equal(gainFor(-4), -10);
  assert.equal(gainFor(3), -12);
  assert.equal(gainFor(-30), 9);
  assert.equal(gainFor(-20, -2), 2);
  assert.ok(Math.abs(firstSound(sine(0.5, 1, 2), sr) - 1.995) < 0.002);
  assert.equal(beatOne(1.3, 120, 0.1), 1.6);
});

test('historia setu i formaty eksportu', () => {
  let now = new Date(2026, 0, 1, 20, 0, 0).getTime();
  const t = new Tracker(() => now);
  const info = () => ({ title: '=Tytuł; "x"', artist: 'DJ', bpm: 126.4, camelot: '8A' });
  now += 862_000;
  for (let i = 0; i < 40; i++) t.tick('a', 'yt:abcdefghijk', true, 200, 1, 1, info);
  assert.equal(t.history.length, 1);
  assert.equal(t.history[0].offsetFromSessionStart, '00:14:22');
  assert.equal(t.history[0].playedAt, '20:14:22');
  assert.match(formatSetlist(t.history, 'txt'), /^00:14:22 \| DJ - =Tytuł; "x" \[126 BPM \| 8A\]/);
  const csv = formatSetlist(t.history, 'csv');
  assert.ok(csv.startsWith('\uFEFF') && csv.includes(`"'=Tytuł; ""x""` + '"') && csv.includes('126,4'));
  assert.equal(JSON.parse(formatSetlist(t.history, 'json')).tracks[0].deck, 'A');
  t.clear();
  assert.equal(t.history.length, 0);
});

test('kopia zapasowa: pomija cache, przywraca, odrzuca obce archiwum', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'bak-'));
  const from = path.join(dir, 'a'), to = path.join(dir, 'b'), file = path.join(dir, 'k.zip');
  for (const d of ['playlists', 'audio-cache', 'bin']) await mkdir(path.join(from, d), { recursive: true });
  const playlist = { version: 1, id: 'p1', name: 'Zażółć', createdAt: 1, updatedAt: 1, tracks: [] };
  await writeFile(path.join(from, 'playlists', 'p1.json'), JSON.stringify(playlist));
  await writeFile(path.join(from, 'audio-cache', 'x.m4a'), 'audio');
  await writeFile(path.join(from, 'update-settings.json'), '{"genericUrl":"https://obcy.example","autoUpdateYtDlp":false}');
  await createBackup(from, file, { 'cues:x': '[1]' }, '1.4.0');
  const backup = await readBackup(file);
  assert.deepEqual(backup.files.map((f) => f.name).sort(), ['playlists/p1.json', 'update-settings.json']);
  assert.equal(backup.summary.playlists, 1);
  assert.equal(backup.localStorage['cues:x'], '[1]');
  await mkdir(to, { recursive: true });
  await restoreBackup(to, backup);
  assert.equal(JSON.parse(await readFile(path.join(to, 'playlists', 'p1.json'), 'utf8')).name, 'Zażółć');
  assert.equal(JSON.parse(await readFile(path.join(to, 'update-settings.json'), 'utf8')).genericUrl, '');
  await stat(path.join(to, 'backup-before-restore.zip'));
  await writeFile(file, zip([{ name: '../zlo.json', data: Buffer.from('{}') }]));
  await assert.rejects(readBackup(file), /nie jest kopia/);
  await rm(dir, { recursive: true, force: true });
});

// ---------- 1.5: kwantyzacja, Key Lock, nagrywanie, Automix ----------
test('przyciąganie do siatki', () => {
  assert.ok(Math.abs(snapTime(1.3, 0.1, 120) - 1.1) < 1e-9);
  assert.ok(Math.abs(snapTime(1.36, 0.1, 120) - 1.6) < 1e-9);
  assert.ok(Math.abs(snapTime(1.3, 0.1, 120, 0.25) - 1.35) < 1e-9);
  // skok w trakcie grania zachowuje fazę (0.05 s po beacie)
  assert.ok(Math.abs(quantizedJump(10.2, 3.05, 0, 120) - 10.05) < 1e-9);
});

function lockedDeck(quality: string, rate: number, loop?: { start: number; end: number }) {
  let Processor: any;
  new Function('AudioWorkletProcessor', 'registerProcessor', 'sampleRate', 'currentFrame', readFileSync('public/deck-processor.js', 'utf8'))(
    class { port = { postMessage() {}, onmessage: null }; }, (_n: string, c: unknown) => { Processor = c; }, 48000, 0);
  const p = new Processor();
  p.onMessage({ type: 'load', channels: [Float32Array.from({ length: 96000 }, (_, i) => 0.5 * Math.sin((2 * Math.PI * 440 * i) / 48000))] });
  p.onMessage({ type: 'quality', value: quality });
  p.onMessage({ type: 'keyLock', on: true });
  p.onMessage({ type: 'rate', rate });
  if (loop) p.onMessage({ type: 'loop', loop });
  p.onMessage({ type: 'play' });
  return p;
}
function render(p: any, blocks: number) {
  const all: number[] = [];
  for (let b = 0; b < blocks; b++) {
    const out = [[new Float32Array(128), new Float32Array(128)]];
    p.process([], out);
    all.push(...out[0][0]);
  }
  return all;
}
const hz = (x: number[]) => x.filter((v, i) => i && x[i - 1] < 0 && v >= 0).length / (x.length / 48000);
const jump = (x: number[]) => Math.max(...x.map((v, i) => (i ? Math.abs(v - x[i - 1]) : 0)));

test('Key Lock trzyma ton w każdej jakości i wyłącza się bez trzasku', () => {
  for (const quality of ['eco', 'normal', 'high']) {
    const p = lockedDeck(quality, 1.1);
    const on = render(p, 200);
    assert.ok(Math.abs(hz(on.slice(4800)) - 440) < 6, `${quality}: ${hz(on.slice(4800))}`);
    p.onMessage({ type: 'rate', rate: 1 }); // pitch wraca na 0% -> obejście
    const off = render(p, 40);
    assert.equal(p.ola, null);
    assert.ok(jump([...on.slice(-2000), ...off]) < 0.08, `${quality}: ${jump([...on.slice(-2000), ...off])}`);
  }
  const looped = render(lockedDeck('normal', 1.1, { start: 0.2, end: 0.2 + 0.117 }), 400).slice(20000);
  assert.ok(jump(looped) < 0.1, String(jump(looped)));
});

function fakeMix() {
  const deck = (): AutomixDeck => ({ loadId: 0, loaded: false, playing: false, key: '', position: 0, duration: 0, soundEnd: 0, rate: 1, bpm: 120 });
  const state = { a: deck(), b: deck(), fader: 0.5, messages: [] as string[], played: new Set<string>(), list: ['1', '2', '3'].map((id) => ({ id, key: `k${id}`, ready: true })) };
  const settings = { duration: 4, lead: 10, autoSync: false, loopList: false, order: 'list' as const, bpmTolerance: 6 as const, bassSwap: false, returnLimit: 6 };
  const lows = { a: 0.5, b: 0.5 };
  const host: AutomixHost = {
    deck: (d) => state[d], crossfader: () => state.fader, setCrossfader: (v) => { state.fader = v; }, equalPower: () => () => {}, low: (d) => lows[d], setLow: (d, v) => { lows[d] = v; },
    play: (d) => { state[d].playing = true; }, pause: (d) => { state[d].playing = false; },
    load: async (d, c) => { Object.assign(state[d], { loadId: state[d].loadId + 1, loaded: true, key: c.key, position: 0, duration: 100, soundEnd: 100 }); return true; },
    sync: () => {}, pitch: () => 0, setPitch: () => {}, candidates: () => state.list,
    played: (k) => state.played.has(k), settings: () => settings, notify: (m) => state.messages.push(m),
  };
  return { state, settings, lows, mix: new AutomixController(host) };
}

test('Automix: start, przejście na wolny deck i przejęcie sterowania', async () => {
  const { state, mix } = fakeMix();
  const step = async (now: number) => { mix.tick(now); await new Promise((r) => setImmediate(r)); };
  mix.setEnabled(true);
  await step(0); // ładuje pierwszy utwór
  await step(1); // startuje
  assert.ok(state.a.playing && state.a.key === 'k1' && state.fader === 0);
  state.played.add('k1');
  state.a.position = 75;
  await step(2); // ładuje następny z wyprzedzeniem
  assert.equal(state.b.key, 'k2');
  assert.equal(state.b.playing, false);
  state.a.position = 91;
  await step(3);
  assert.ok(state.b.playing && state.a.playing);
  await step(5);
  assert.ok(Math.abs(state.fader - 0.5) < 1e-9);
  await step(7.1);
  assert.ok(state.fader === 1 && !state.a.playing && mix.enabled);
  mix.userCrossfader(1.005); // szum
  assert.ok(mix.enabled);
  state.b.playing = false; // pauza z przycisku
  await step(8);
  assert.equal(mix.enabled, false);
  assert.match(state.messages.at(-1)!, /przejąłeś/);
});

test('Automix: ruch crossfadera i koniec listy', async () => {
  const { state, mix } = fakeMix();
  mix.setEnabled(true);
  mix.userCrossfader(0.9);
  assert.equal(mix.enabled, false);
  state.list.forEach((c) => state.played.add(c.key));
  mix.setEnabled(true);
  mix.tick(0);
  assert.equal(mix.enabled, false);
  assert.match(state.messages.at(-1)!, /zagrane/);
});

test('ustawienia są ograniczane do dozwolonych zakresów', () => {
  const p = sanitizePreferences({ automix: { duration: 99, lead: 1, autoSync: true, loopList: false }, keyLockQuality: 'x' as never });
  assert.deepEqual(p.automix, { duration: 12, lead: 5, autoSync: true, loopList: false, order: 'list', bpmTolerance: 6, bassSwap: true, returnLimit: 6 });
  assert.equal(p.cacheLimitGb, 5);
  assert.equal(p.keyLockQuality, 'normal');
  assert.equal(p.recordFormat, 'mp3');
});

// ---------- 1.6: harmonia, bass swap, SQLite, cache ----------
test('dobór harmoniczny Camelot + BPM', () => {
  assert.equal(keyDistance('8A', '8A'), 0);
  assert.equal(keyDistance('12A', '1A'), 1);
  assert.equal(keyDistance('8A', '8B'), 1);
  assert.equal(keyDistance('8A', '9B'), null);
  assert.ok(Math.abs(tempoDistance(128, 64) - 0) < 1e-9);
  const now = { bpm: 128, camelot: '8A' };
  const list = [{ id: 1, bpm: 128, camelot: '2B' }, { id: 2, bpm: 132, camelot: '9A' }, { id: 3, bpm: 126, camelot: '8A' }, { id: 4, bpm: 100, camelot: '8A' }];
  assert.equal(pickHarmonic(now, list, 0.06)!.id, 3);
  assert.equal(pickHarmonic(now, [list[0], list[3]], 0.06)!.id, 1);
  assert.equal(pickHarmonic(now, [list[3]], 0.06)!.id, 4);
});

test('Automix: Bass Swap i przejęcie pokrętła Low', async () => {
  for (const touch of [false, true]) {
    const { state, settings, lows, mix } = fakeMix();
    settings.bassSwap = true;
    const step = async (now: number) => { mix.tick(now); await new Promise((r) => setImmediate(r)); };
    mix.setEnabled(true);
    await step(0); await step(1);
    state.played.add('k1');
    state.a.position = 75; await step(2);
    state.a.position = 91; await step(3);
    assert.ok(lows.b < 0.2 && lows.a === 0.5);
    if (touch) mix.userLow('b', 0.9);
    const held = lows.b;
    await step(5);
    assert.ok(lows.a < 0.5);
    await step(7.1);
    assert.equal(lows.a, 0.5); // zatrzymany deck wraca na 0 dB
    assert.equal(lows.b, touch ? held : 0.5);
    assert.ok(mix.enabled && !state.a.playing);
  }
});

const dbTrack = (id: string, peaks = true): TrackMetadata => ({
  id, sourceType: 'youtube', pathOrUrl: 'https://www.youtube.com/watch?v=abcdefghijk', title: 'Zażółć', artist: 'x', duration: 100, status: 'available',
  bpm: 128, originalBpm: 128, bpmLocked: true, beatGridOffset: 0.25, key: 'Am', camelot: '8A', loudnessDb: null, autoGainDb: 0,
  waveformPeaks: peaks ? { points: 4, peak: 'AAAA', low: 'AQID', mid: 'AAAA', high: 'AAAA' } : null,
  hotCues: [{ index: 0, time: 1, label: '1', color: 'red' }], savedLoops: [{ start: 1, end: 2, beats: 4 }], analyzedAt: 5,
});

test('SQLite: migracja z JSON, zapis zmian i zachowany waveform', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'db-'));
  const json = path.join(dir, 'playlists');
  await mkdir(json);
  const playlist = { version: 1 as const, id: 'p1', name: 'Stara', createdAt: 1, updatedAt: 2, tracks: [dbTrack('t1'), dbTrack('t2')] };
  await writeFile(path.join(json, 'p1.json'), JSON.stringify(playlist));
  await writeFile(path.join(json, 'zly.json'), '{');
  let db = new DatabaseManager(path.join(dir, 'deckyt.db'));
  assert.equal(await db.importLegacy(json), 1);
  assert.deepEqual(await db.load('p1'), { ...playlist, tracks: playlist.tracks });
  await db.save({ ...playlist, tracks: [{ ...dbTrack('t2', false), title: 'nowy' }, dbTrack('t1')] }, new Set(['t2']));
  db.close();
  db = new DatabaseManager(path.join(dir, 'deckyt.db'));
  const loaded = await db.load('p1');
  assert.deepEqual(loaded.tracks.map((t) => t.title), ['nowy', 'Zażółć']);
  assert.equal(loaded.tracks[0].waveformPeaks!.low, 'AQID');
  assert.equal((await db.list())[0].count, 2);
  await stat(path.join(json, 'p1.json')); // stary plik zostaje
  await db.remove('p1');
  assert.equal(await db.importLegacy(json), 0, 'usunięta playlista nie wraca');
  db.close();
  await writeFile(path.join(dir, 'zepsuta.db'), 'to nie jest baza'.repeat(100));
  new DatabaseManager(path.join(dir, 'zepsuta.db')).close();
  await rm(dir, { recursive: true, force: true });
});

test('cache LRU usuwa najstarsze i chroni wskazane', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'lru-'));
  for (const [i, id] of ['aaa', 'bbb', 'ccc', 'ddd'].entries()) {
    await writeFile(path.join(dir, `${id}.m4a`), new Uint8Array(1000));
    await writeFile(path.join(dir, `${id}.json`), '{}');
    await utimes(path.join(dir, `${id}.m4a`), 1000 + i, 1000 + i);
  }
  const cache = new CacheManager(dir);
  assert.equal((await cache.enforce()).files, 4, 'bez polityki nic nie znika');
  await cache.setPolicy({ limitBytes: 2100, protect: ['aaa'] });
  assert.deepEqual((await readdir(dir)).filter((n) => n.endsWith('.m4a')).sort(), ['aaa.m4a', 'ddd.m4a']);
  assert.equal((await cache.clearUnused(['ddd'])).files, 1);
  await rm(dir, { recursive: true, force: true });
});

test('nagranie: nagłówek WAV i nazwy plików', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'rec-'));
  const now = new Date(2027, 0, 1, 21, 30);
  const wav = await RecordingFile.create(dir, 'wav', 48000, now);
  assert.equal(path.basename(wav.path), 'deckYT-mix-2027-01-01_21-30.wav');
  await wav.append(new Uint8Array(400));
  await wav.close();
  const bytes = await readFile(wav.path);
  assert.equal(bytes.length, 444);
  assert.equal(bytes.readUInt32LE(40), 400);
  const second = await RecordingFile.create(dir, 'wav', 48000, now);
  assert.equal(path.basename(second.path), 'deckYT-mix-2027-01-01_21-30-2.wav');
  await second.close();
});

const script = (line: string) => `#!/bin/sh\necho "${line}"\n`;
const fakeTool = async (file: string, line: string) => { await writeFile(file, script(line)); await chmod(file, 0o755); };

test('narzędzia: brak nie jest błędem, zła binarka nie nadpisuje działającej, zip i PATH', { skip: process.platform === 'win32' }, async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'tools-'));
  const system = path.join(dir, 'system'), downloads = path.join(dir, 'downloads'), bin = path.join(dir, 'bin');
  await mkdir(system); await mkdir(downloads);
  const tools = new ExternalToolsManager(bin, dir, undefined, () => system);
  assert.equal((await tools.init()).tools['yt-dlp'].state, 'missing');
  assert.throws(() => tools.requireOnline(), /NEEDS_TOOLS/);

  await fakeTool(path.join(downloads, 'yt-dlp'), '2026.01.02');
  await fakeTool(path.join(downloads, 'ffmpeg-as-ytdlp'), 'ffmpeg version 7.1 Copyright');
  let s = await tools.install('yt-dlp', path.join(downloads, 'yt-dlp'));
  assert.deepEqual([s.tools['yt-dlp'].state, s.tools['yt-dlp'].version, s.tools['yt-dlp'].source], ['ready', '2026.01.02', 'app']);
  await assert.rejects(tools.install('yt-dlp', path.join(downloads, 'ffmpeg-as-ytdlp')), /działający yt-dlp/);
  assert.equal((await tools.scan()).tools['yt-dlp'].version, '2026.01.02');
  assert.equal(tools.requireOnline(), path.join(bin, 'yt-dlp'));

  const archive = path.join(downloads, 'ffmpeg-release-essentials.zip');
  await writeFile(archive, zip([{ name: 'ffmpeg-7.1/README.txt', data: Buffer.from('x') }, { name: 'ffmpeg-7.1/bin/ffmpeg', data: Buffer.from(script('ffmpeg version 7.1-essentials')) }]));
  s = await tools.install('ffmpeg', archive);
  assert.equal(s.tools.ffmpeg.version, '7.1-essentials');
  await assert.rejects(tools.install('yt-dlp', archive), /nie archiwum/);
  await assert.rejects(tools.install('deno', archive), /nie ma pliku/);

  await fakeTool(path.join(system, 'deno'), 'deno 2.1.0 (stable)');
  assert.deepEqual([(await tools.scan()).tools.deno.source, tools.path('deno')], ['system', path.join(system, 'deno')]);

  await tools.remove('yt-dlp');
  assert.equal(tools.status().tools['yt-dlp'].state, 'missing');
  await writeFile(path.join(bin, 'yt-dlp'), 'śmieci');
  assert.equal((await tools.scan()).tools['yt-dlp'].state, 'invalid');

  await tools.setOnline(false);
  const again = new ExternalToolsManager(bin, dir, undefined, () => system);
  assert.equal((await again.init()).online, false);
  assert.throws(() => again.requireOnline(), /wyłączona/);
});

test('REC: nieudana konwersja do MP3 zostawia WAV', { skip: process.platform === 'win32' }, async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'mp3-'));
  const wav = path.join(dir, 'mix.wav');
  await writeFile(wav, 'dane');
  assert.equal(await toMp3('/bin/false', wav), wav);
  assert.equal(await readFile(wav, 'utf8'), 'dane');
  const fake = path.join(dir, 'ffmpeg');
  await writeFile(fake, '#!/bin/sh\nfor last; do :; done\necho mp3 > "$last"\n');
  await chmod(fake, 0o755);
  assert.equal(await toMp3(fake, wav), path.join(dir, 'mix.mp3'));
  await assert.rejects(readFile(wav));
});

test('zmiana nazwy aplikacji przenosi też bazę SQLite', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'rename-'));
  const old = path.join(dir, 'deckYT'), next = path.join(dir, 'Nowa');
  await mkdir(old);
  for (const f of ['deckyt.db', 'deckyt.db-wal', 'midi-mappings.json']) await writeFile(path.join(old, f), f);
  assert.equal(migrateLegacyUserData(next, [old]), 'migrated');
  assert.equal(await readFile(path.join(next, 'deckyt.db'), 'utf8'), 'deckyt.db');
  assert.equal(await readFile(path.join(next, 'deckyt.db-wal'), 'utf8'), 'deckyt.db-wal');
});
