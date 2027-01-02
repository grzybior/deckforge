# deckYT – 2-deckowa aplikacja DJ na Windows

Electron + React + TypeScript + Tailwind, Web Audio (AudioWorklet), Web MIDI. Opcjonalnie: yt-dlp, Deno, FFmpeg (dodaje użytkownik).

## Uruchomienie

1. Zainstaluj Node.js 22 LTS lub nowszy (x64) z nodejs.org.
2. Rozpakuj projekt, otwórz PowerShell w katalogu `deckforge`:

```powershell
npm install
npm run dev         # tryb deweloperski (Vite + Electron)
npm start           # build produkcyjny i start
npm run dist        # instalator w release\
```

## Źródła zewnętrzne (opcjonalne)

Instalator nie zawiera żadnych zewnętrznych narzędzi. Pliki MP3 / WAV / FLAC / M4A z dysku działają od razu.
W **Ustawienia → Źródła zewnętrzne** można dodać (przeciągając plik na kartę):

| Narzędzie | Do czego | Skąd |
|---|---|---|
| `yt-dlp.exe` | utwory i playlisty z sieci | https://github.com/yt-dlp/yt-dlp/releases/latest |
| `deno.exe` | silnik JavaScript dla yt-dlp (YouTube) | https://github.com/denoland/deno/releases/latest |
| `ffmpeg.exe` | nagrania REC w MP3 (bez niego WAV) | https://www.gyan.dev/ffmpeg/builds/ |

Pliki trafiają do `%APPDATA%\deckYT\bin`; wykrywane są też narzędzia z systemowego `PATH`.
Nazwę aplikacji zmienia się w `src/config/appInfo.ts` (oraz `name` / `productName` w `package.json`).

Plik `.exe` nie jest podpisany, więc Windows SmartScreen pokaże ostrzeżenie. Jeśli electron-builder
zgłosi błąd tworzenia dowiązań symbolicznych, włącz w Windows „Tryb dewelopera”.

## Hercules DJControl Starlight

Podłącz kontroler przed lub po starcie – mapowanie włącza się samo, po nazwie urządzenia.

**Audio:** słuchawki w gniazdo HEADPHONE, głośniki w MASTER. W „Ustawienia → Audio / Wyjścia” wybierz wyjście Master =
Starlight, Słuchawki = Starlight, kanały „3/4”. Przy pierwszym podłączeniu aplikacja próbuje zrobić to sama.
Jeśli Ustawienia pokazują tylko 2 kanały: zainstaluj sterownik Hercules, a w Windows (Panel
sterowania → Dźwięk → Starlight → Konfiguruj) wybierz układ 4-kanałowy (Quadraphonic).

### Tryby padów (przyciski na kontrolerze)

| Tryb | Jak włączyć | Pady 1-4 | SHIFT + pad |
|---|---|---|---|
| Hot Cue | HOT CUE | ustaw / skocz | usuń |
| Loop | LOOP | pętla 1 / 2 / 4 / 8 beatów | – |
| FX | SHIFT + HOT CUE | Echo / Reverb / Flanger (wł./wył.), Roll (trzymaj) | wariant efektu / długość Roll |
| Sampler | SHIFT + LOOP | Kick / Clap / Hat / Horn | – |

SHIFT + pad 4 w trybie FX nie występuje w mapowaniu Mixxx; jeśli nie działa, użyj prawego przycisku na „Roll”.
Sample podmienisz, upuszczając plik (WAV, MP3…) na pad na ekranie; prawy przycisk przywraca wbudowany.

### Przełącznik Bass / Filter

Przycisk nie świeci = gałka steruje **Low**; świeci = **Filter** (LPF w lewo, HPF w prawo). Diodę i
przełączanie obsługuje sam kontroler, a aplikacja rozpoznaje tryb po numerze CC. SHIFT + gałka = FX Mix.
Po zmianie trybu działa soft takeover: przekręć gałkę przez wartość widoczną na ekranie, żeby ją „złapać”.

### Pozostałe kontrolki

| Kontrolka | Działanie | Z SHIFT |
|---|---|---|
| Play / Cue | jak w CDJ | stutter / skok na początek |
| Sync | tempo i faza | zakres ±8 / 10 / 16 / 100% |
| Jog góra (dotyk) | scratch | szybkie przewijanie |
| Jog krawędź | pitch bend | szybkie przewijanie |
| Vinyl | scratch wł./wył. | – |
| Fader tempa | pitch ±10% z soft takeover | – |
| Słuchawki A / B | PFL | Cue Master / Split |

Gałki MASTER i HEADPHONES nie występują w mapowaniu Mixxx – aplikacja ich nie odczytuje.
Gdy fader tempa działa odwrotnie, zaznacz „Odwróć fader tempa” w Ustawieniach (zakładka MIDI).

Numery komunikatów pochodzą z mapowania Starlight w projekcie Mixxx (mixxxdj/mixxx). Dołączone jest
też mapowanie Numark Party Mix (z tego samego źródła).

## Beatgrid, tonacja, playlisty

- **Siatka:** ◀ GRID / GRID ▶ przesuwa o 10 ms, BEAT 1 ustawia początek taktu pod playheadem, ÷2 / ×2 poprawia BPM. Poprawki są zapamiętywane.
- **Tonacja:** plakietka Camelot na decku i na liście. „Analizuj tonacje” liczy ją dla plików lokalnych; utwory z YouTube dostają ją po załadowaniu. Zielony wiersz pasuje do utworu, który właśnie gra.
- **KEY LOCK** (G / H): zmiana tempa nie zmienia tonacji. Przy dużych zmianach słychać artefakty.
- **Playlisty** (zakładka „Playlisty”): pliki lokalne i YouTube, także z linku `list=…` (do 500 utworów, bez prywatnych).
  Zapis automatyczny w `%APPDATA%\deckYT\playlists\`, eksport i import `.json` przyciskami.
- **Skanuj playlistę:** sprawdza dostępność, liczy czas, przebieg, BPM, siatkę i tonację (2 utwory naraz).
  Utwory z YouTube są przy tym pobierane do cache. 🟢 gotowy, 🟡 do analizy lub błąd sieci, 🔴 niedostępny („Podmień”).
  Przy limicie YouTube skaner przestaje odpytywać; wróć do niego później.
- **Poprawki BPM:** ÷2 / x2, TAP albo wpisz liczbę na decku i naciśnij Enter. 🔒 = skaner tego nie nadpisze,
  chyba że zaznaczysz „Wymuś ponowną analizę wszystkiego”.
- **Pętle:** 💾 zapisuje aktywną pętlę (L1, L2…), prawy przycisk myszy ją usuwa.

## MIDI Learn

„MIDI Learn” → kliknij kontrolkę na ekranie → porusz elementem na kontrolerze. Zapis:
`%APPDATA%\deckYT\midi-mappings.json`. Własne przypisania mają pierwszeństwo przed presetem. Esc kończy.

## Wersja 1.7: nowy układ
Jeden ekran bez przewijania okna; cały interfejs skaluje się w `rem` (od 720p po 4K).

```
Normalny                                   Powiększona biblioteka (Tab)
┌ TopBar: stan MIDI/Audio/yt-dlp · REC ┐   ┌ TopBar ───────────────────────┐
├ BeatgridWaveform: A nad B            ┤   ├ TransportBar: A ▶ · B ▶ · -czas┤
├ DeckView A │ Mixer │ DeckView B      ┤   ├ Browser (reszta ekranu)       ┤
├ Browser: szukaj · playlisty · tabela ┤   └───────────────────────────────┘
└──────────────────────────────────────┘
```
- Kolory i fonty: `src/theme.css`. Deck B to lustrzane odbicie tego samego `DeckView`.
- Pady mają tryby HOT CUE / LOOP / FX / SAMPLER; po naciśnięciu pada na Starlight ekran przełącza tryb sam.
- Utwór z listy można przeciągnąć na deck. Przerywana kreska przy pitch pokazuje, gdzie stoi fizyczny fader.

## Wersja 1.6: Smart Automix, duże biblioteki, cache
- **Automix:** Ustawienia → Automix: kolejność po kolei lub Smart Harmonic (Camelot + BPM), Auto-Sync z wyrównaniem
  beatów, Bass Swap, powrót do oryginalnego tempa. Crossfader lub Low ruszone w trakcie przejścia przejmujesz Ty.
- **Playlisty w SQLite** (`%APPDATA%\\deckYT\\deckyt.db`, wbudowane w Electron). Przy pierwszym starcie importowane z
  `playlists\\*.json`; stare pliki zostają jako kopia (nie są dalej aktualizowane).
- **Tabela** jest wirtualizowana i ma wyszukiwarkę.
- **Cache** (Ustawienia → Pamięć i Cache): limit 2/5/10 GB lub brak, usuwane są najdawniej używane utwory.
- Mierniki VU liczy AudioWorklet (`deckyt-dsp-processor.js`).

## Nagrywanie, Automix, Quantize, Key Lock
- **REC** (pasek górny, Ctrl+R): Master do MP3 320 kbps lub WAV, zapisywany na bieżąco na dysk. Folder i format:
  Ustawienia → Nagrywanie (domyślnie `Muzyka\deckYT`). Zamknięcie programu najpierw kończy plik.
- **Automix** (Ctrl+M): bierze kolejne 🟢 niezagrane utwory z widocznej playlisty i miksuje je crossfaderem.
  Wyłącza się, gdy sam ruszysz crossfader, Play/Pause lub załadujesz utwór. Parametry: Ustawienia → Automix.
- **Q** przy Sync (domyślnie włączone): hot cue i pętle trafiają w siatkę. **◀4 / 4▶** to skok o 4 beaty.
- **Key Lock:** własny WSOLA w AudioWorklet (bez dodatkowych bibliotek), przy 0% pomijany. Jakość: Ustawienia → Odtwarzanie.

## Auto-Gain, Auto-Cue, setlista, kopia zapasowa
- **Auto-Gain** (pasek górny): wyrównuje utwory do ok. -14 LUFS (korekcja -12…+9 dB, bez wypychania szczytów
  ponad 0 dBFS). Pokrętło Trim działa niezależnie. Wynik przy decku: „AG +2.1”.
- **Auto-Cue** (Ustawienia → Odtwarzanie): Wyłączony / Koniec ciszy (domyślnie) / Beat 1.
- **Eksportuj setlistę…** (pasek playlisty): `.txt`, `.csv` (Excel, separator `;`) lub `.json`. Historia żyje do
  zamknięcia programu; „Wyczyść historię sesji” zeruje też zegar setu.
- **Kopia zapasowa** (Ustawienia → Biblioteka / Dane): bez pobranego audio. Przed przywróceniem powstaje
  `backup-before-restore.zip` w `%APPDATA%\deckYT`.
- Utwory przeskanowane przed 1.4 dostaną głośność przy następnym skanowaniu lub załadowaniu.

## Load Lock, małe pętle, ładowanie z klawiatury
- **Load Lock** (pasek górny, domyślnie włączony): grający deck nie przyjmie nowego utworu. Po wyłączeniu
  nowy utwór zastępuje grający i czeka zatrzymany.
- **Pętle:** 1/4 … 16, a ÷2 / x2 zmienia aktywną (najkrótsza 1/8). Starlight w trybie LOOP: pady 1/2, 1, 2, 4;
  z SHIFT 1/4, 1/8, 8, 16 (SHIFT+pad nie był sprawdzony na sprzęcie).
- **Ctrl + ← / →** ładuje zaznaczony utwór na Deck A / B, **↑ / ↓** przesuwa zaznaczenie.

## Sesja, sortowanie, jog
- Utwór dostaje **✓ Zagrany** po 15 s grania (krótkie: po połowie). Także odsłuch w słuchawkach się liczy.
  „Wyczyść historię sesji” zeruje listę; po zamknięciu programu znika sama.
- Kliknij nagłówek kolumny: rosnąco, malejąco, kolejność playlisty. „Zapisz tę kolejność” zapisuje ją w pliku.
- W środku joga: czas do końca (klik przełącza na upływający). Poniżej 30 s czerwony, poniżej 15 s pulsuje.

## Grafiki (`public/assets/`)
Podmień plik pod tą samą nazwą i zbuduj ponownie: `icon.ico` (instalator i skróty, rozmiary 16–256),
`deckyt-logo.png` (128×128), `jog-platter.png` (480×480, przezroczyste rogi), `app-bg.jpg` (tło),
`empty-rings.jpg` (pusta lista). Kolory i czcionki: `@theme` w `src/index.css` (Tailwind 4, bez `tailwind.config.js`).

## Przejście z DeckForge
Przy pierwszym starcie deckYT kopiuje `%APPDATA%\DeckForge` (playlisty, hot cue, BPM, skróty, mapowania, cache)
do `%APPDATA%\deckYT` i nie kasuje oryginału. Stary folder możesz usunąć, gdy sprawdzisz, że playlisty i hot cue
są na miejscu, a w `%APPDATA%\deckYT` leży plik `.migrated-from-legacy`.

## Skróty klawiaturowe
Zmienisz je w „Ustawienia → Klawiatura” (kliknij pole, naciśnij klawisz). Zapis: `keyboard-bindings.json`.

| Funkcja | Deck A | Deck B |
|---|---|---|
| Play / Cue / Sync | Z / X / C | / · . · , |
| Pitch Bend − / + (trzymaj) | R / T | Y / U |
| EQ High, Mid, Low (+ / −) | Q/A, W/S, E/D | I/K, O/L, P/; |
| Hot Cue 1–4 (Shift = usuń) | 1–4 | 7–0 |
| Tap / Loop 4 / wyjście z pętli | V / B / Shift+B | M / N / Shift+N |
| Słuchawki / Key Lock | F / G | J / H |

**Tab**: powiększ playlistę / pokaż decki.

Strzałki: lewo/prawo crossfader, góra/dół lista.

## Master na głośnikach laptopa, odsłuch w Starlight
1. Podłącz Starlight, słuchawki w gniazdo HEADPHONE.
2. Windows → Dźwięk: urządzeniem domyślnym ustaw głośniki laptopa.
3. deckYT → Ustawienia → Audio / Wyjścia: Master = głośniki laptopa, Słuchawki = Starlight, kanały „3/4”.
4. „Testuj” przy obu (Master: 1 sygnał, słuchawki: 2) i włącz CUE na decku.

Dwie karty mają osobne zegary, więc słuchawki mogą być minimalnie opóźnione względem głośników.
Gdy to przeszkadza, użyj Starlight jako Master i słuchawek jednocześnie.
Po odłączeniu urządzenia Master wraca na domyślne, a odsłuch się wyłącza.

## Aktualizacje
Aplikacja i yt-dlp: zob. [UPDATES.md](UPDATES.md). Dane użytkownika (`%APPDATA%\deckYT`) zostają po aktualizacji.

## Architektura

```
deckforge/
├─ electron/main.ts        okno, protokół app://, uprawnienia, IPC, cache, mapowania
├─ electron/preload.ts     wąskie API window.dj (contextBridge)
├─ electron/ytdlp.ts       yt-dlp jako child_process (bez powłoki), playlisty
├─ electron/playlists.ts   zapisane playlisty (JSON)
├─ shared/types.ts         typy IPC i MIDI
├─ public/deck-processor.js  AudioWorklet: pitch, scratch, pętle, roll, key lock
├─ src/audio/              AudioEngine.ts, effects.ts, KeyAnalyzer.ts, sampler.ts, analiza (Worker)
├─ src/midi/MidiManager.ts hot-plug, mapowania, Learn, diody
├─ src/actions.ts          wspólna mapa akcji (UI, klawiatura, MIDI)
├─ src/App.tsx, src/components/  (BeatgridWaveform.tsx, KeyBadge.tsx …)
├─ mappings/*.json         presety kontrolerów
└─ scripts/, tests/
```

**Przepływ:**
- YouTube: UI → `window.dj.ytDownload(url)` → IPC → main uruchamia yt-dlp → plik `.m4a/.webm` w
  `%APPDATA%\deckYT\audio-cache` → `ytRead(id)` zwraca ArrayBuffer → `decodeAudioData` → worklet. Postęp: `yt:progress`.
- MIDI: Web MIDI w rendererze → MidiManager → `dispatch()` → AudioEngine. Main tylko przechowuje JSON.
- Sygnał: Worklet → Trim → EQ (izolator LR4 250 Hz / 4 kHz, środek 1 kHz, pełne Kill) → HPF/LPF → FX → [PFL → słuchawki] →
  Fader → Crossfader → Master → limiter → Analyser → wyjście.
- Bezpieczeństwo: contextIsolation, sandbox, CSP, sprawdzanie nadawcy IPC, tylko linki YouTube,
  renderer nie podaje ścieżek plików.

## Ograniczenia

- BPM i tonacja są szacunkowe (popraw przyciskiem TAP).
- Własne sample trzeba załadować ponownie po restarcie; tryb słuchawek „osobne urządzenie” ma większą
  latencję niż kanały 3/4.
- Pobieranie z YouTube narusza co do zasady regulamin serwisu, a publiczne granie wymaga praw do
  utworów. Korzystaj z materiałów, do których masz prawo.

## Licencja

MIT — plik [LICENSE](LICENSE). Biblioteki: `THIRD_PARTY_NOTICES.txt` (w folderze zainstalowanej aplikacji).
