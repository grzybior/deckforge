# Aktualizacje DeckForge

## yt-dlp
Kopia działa z `%APPDATA%\DeckForge\bin\yt-dlp.exe` (kopiowana z instalatora przy pierwszym starcie) i przy każdym
uruchomieniu wykonuje `yt-dlp -U`. Wyłączysz to w „Ustawienia → Aktualizacje”. Nic nie musisz konfigurować.

## Aplikacja: wybierz źródło
Aktualizacje aplikacji działają tylko w wersji zainstalowanej (nie przy `npm start`).

**A. GitHub Releases.** W `package.json` → `build.publish` zamień `TWOJ-LOGIN` i `repo` na swoje.
Repozytorium musi być publiczne (nie zapisuj tokenu w aplikacji).

**B. Własny serwer / folder w sieci.** Wystaw folder przez HTTP, np. `npx http-server D:\deckforge-updates -p 8080`,
i wpisz `http://ADRES:8080/` w „Ustawienia → Aktualizacje”. Można też ustawić na stałe w `package.json`:

```json
"publish": [{ "provider": "generic", "url": "http://192.168.1.10:8080/" }]
```

Używaj tylko serwera, któremu ufasz: instalator nie jest podpisany cyfrowo, a po HTTP można go podmienić w sieci.

## Jak wydać nową wersję (np. 1.1.0 → 1.1.1)
1. Zmień kod, potem `npm test`.
2. `npm version 1.1.1 --no-git-tag-version`
3. `npm run fetch-bin` (świeży yt-dlp), potem `npm run dist`.
4. W `release\` są: `DeckForge-Setup-1.1.1.exe`, `.exe.blockmap`, `latest.yml`.
5. GitHub: utwórz Release z tagiem `v1.1.1`, dodaj te trzy pliki i opublikuj (nie jako szkic).
   Serwer własny: skopiuj te trzy pliki do folderu, `latest.yml` na końcu.
6. W zainstalowanej aplikacji pojawi się baner: „Pobierz aktualizację” → „Zainstaluj i uruchom ponownie”.

Aktualizacja i odinstalowanie nie usuwają `%APPDATA%\DeckForge` (playlisty, hot cue, BPM, mapowania, cache).
