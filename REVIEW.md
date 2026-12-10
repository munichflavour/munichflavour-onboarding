# Prüfung des Portals

Systematische Prüfung des ganzen Portal-Repositorys, Stand `origin/main` 90655f5, Branch `review/portal-pruefung`.
Die Buchhaltung wurde vorher eigenständig geprüft (Repository `munichflavour-buchhaltung`, eigene `REVIEW.md`).

## Phase 0: Überblick

### Teile

| Teil | Ort | Wer darf |
|---|---|---|
| Portal: Anmeldung, Admin-Bereich, Mitarbeiter-Startseite, Dokumente, Ankündigungen, Codes, Überstunden, Push | `server.js`, `public/`, `lib/`, `modules/anleitung.js` | Admin alles, Mitarbeiter eigene Startseite |
| Catering-Kalkulator | `modules/catering/` | Admin und freigeschaltete Mitarbeiter, eigenes Passwort |
| Anfragen (Website-Formular, Rentman-Projekte) | `modules/anfragen/` | Admin, Buchhaltungs-Passwort; Formular-Eingang per Webhook mit Signatur |
| Kartengenerator (Python) | `tools/cocktailkarte/`, Proxy `/karten/` in `server.js` | Admin und freigeschaltete Mitarbeiter; eigener Dienst mit `KARTEN_TOKEN` |
| Weiterleitung zur Buchhaltung | `modules/buchhaltung/` (`proxy.js`, `lock.js`, `auslagenPush.js`) | Admin alles, Mitarbeiter nur Belege hochladen |

### Technik

Node mit Express 4, better-sqlite3, express-session mit connect-sqlite3, multer, pdfkit, pdfjs-dist, web-push,
decimal.js. Kartengenerator in Python als eigener Railway-Dienst. Oberfläche ohne Build-Schritt. 52 Routen und
Middlewares direkt in `server.js`, die Module bringen eigene Router mit.

### Ausgangslage Tests

`npm test`: 307 Tests, 307 bestanden, 0 fehlgeschlagen. Der Kartengenerator (Python) hat keine Tests. Es gibt
weder Lint noch Typprüfung.
