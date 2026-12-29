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
**GitHub (automatycznie):** `npm version 1.1.1 --no-git-tag-version`, potem commit i push na `main`.
Workflow `release` zbuduje instalator na Windows i opublikuje go z `latest.yml` i `.blockmap`.

**Serwer własny:** `npm run fetch-bin`, `npm run dist`, skopiuj z `release\` instalator, `.blockmap`
i na końcu `latest.yml`.

W zainstalowanej aplikacji pojawi się baner: „Pobierz aktualizację” → „Zainstaluj i uruchom ponownie”.

Aktualizacja i odinstalowanie nie usuwają `%APPDATA%\DeckForge` (playlisty, hot cue, BPM, mapowania, cache).
