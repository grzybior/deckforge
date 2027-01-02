; Wersje do 1.7.0 miały deno.exe w instalatorze. Zanim stara wersja zostanie usunięta,
; przenosimy kopię, która już jest na tym komputerze, do folderu użytkownika.
!macro customInit
  IfFileExists "$INSTDIR\resources\bin\deno.exe" 0 deno_done
  IfFileExists "$APPDATA\deckYT\bin\deno.exe" deno_done 0
    CreateDirectory "$APPDATA\deckYT\bin"
    CopyFiles /SILENT "$INSTDIR\resources\bin\deno.exe" "$APPDATA\deckYT\bin\deno.exe"
  deno_done:
!macroend
