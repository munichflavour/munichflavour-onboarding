# Munich Flavour Portal: Hinweise für Claude

Munich Flavour ist eine mobile Bar und ein Event-Catering. Dieses Repository enthält das Mitarbeiterportal
und die Programme, die darin laufen. Details zu Einrichtung und Betrieb stehen in der `README.md`.

## Zusammenarbeit mit dem Inhaber

- Immer auf Deutsch antworten, freundlich, kunden- und lösungsorientiert.
- **Keine Gedankenstriche (em-dash, der lange Strich)** in Texten, Oberflächen, Commits und Pull Requests.
- Nicht einfach zustimmen: Unkluge Entscheidungen offen ansprechen und eine Alternative vorschlagen.
- Keine Passwörter oder Schlüssel im Chat erfragen und nie in den Code schreiben.
- Ein **Merge nach `main` veröffentlicht sofort live** (Railway). Nach einer fertigen Änderung **einmal** fragen,
  ob veröffentlicht werden soll. Nach der Bestätigung ohne weitere Rückfrage den Pull Request erstellen und
  zusammenführen. Ohne diese Bestätigung nichts zusammenführen.
- Am Ende kurz sagen, was sich für Mitarbeiter oder Admin ändert, nicht nur was im Code passiert ist.

## Aufbau

| Teil | Ort | Läuft als | Adresse |
|---|---|---|---|
| Portal (Login, Mitarbeiter, Admin, Dokumentansicht) | `server.js`, `public/`, `lib/` | Railway-Dienst „Portal“ | `/` |
| Catering-Kalkulator | `modules/catering/` | im Portal-Dienst | `/catering/`, `/api/catering/*` |
| Kartengenerator (Python) | `tools/cocktailkarte/` | eigener Railway-Dienst, nur intern erreichbar | `/karten/` (Proxy in `server.js`) |
| Buchhaltung | eigenes Repository `munichflavour/munichflavour-buchhaltung` | eigener Railway-Dienst, nur intern erreichbar | `/buchhaltung/` (Proxy `modules/buchhaltung/proxy.js`) |

- Datenbank: SQLite `db/onboarding.db` (better-sqlite3), Sitzungen in connect-sqlite3. In Tests setzt
  `PORTAL_DATA_DIR` einen eigenen Ordner.
- Rollen: `admin` und `employee`. Mitarbeiter können einzelne Programme freigegeben bekommen
  (Tabelle `user_programs`, Schlüssel `karten` und `catering`, Funktion `mayUseProgram` in `server.js`).
  Die Freigabe wird bei jedem Aufruf geprüft. Der Catering-Kalkulator hat zusätzlich ein eigenes Passwort.
- `/zurueck` leitet aus den Programmen zurück: Admins nach `/admin.html#programme` (landet auf der
  Admin-Startseite), Mitarbeiter nach `/employee.html`.
- Admin-Bereich (`public/admin.html`, `public/js/admin.js`): Reiter Start, Dokumente, Mitarbeiter,
  Ankündigungen, Codes. Die Startseite zeigt offene Punkte, Schnellaktionen (Belege scannen, Ankündigung
  schreiben, Mitarbeiter anlegen), Programme (darunter Buchhaltung
  `/buchhaltung/` und Finanzen `/buchhaltung/finanzen`, dieselbe App) und neue Dokumente.
- Mitarbeiter-Startseite (`public/employee.html`, `public/js/employee.js`): Suche, Pflicht-Ankündigungen,
  Kacheln (Belege hochladen, Überstunden, freigegebene Programme), Codes, Neues, Ankündigungen, Ablage.
- Push-Benachrichtigungen über web-push (VAPID-Schlüssel in der Datenbank).

## Design

- Alles ist **dunkel**, auch Kartengenerator (im Portal-Modus) und Buchhaltung. Ein heller Modus ist
  bewusst nicht vorgesehen.
- Farben und Maße als Variablen in `public/css/style.css`: `--bg #000`, `--surface #161616`,
  `--surface-2 #1f1f1f`, `--border rgba(255,255,255,.1)`, `--radius 14px`, `--radius-sm 10px`,
  `--min-touch 48px`. Hauptknöpfe weiß mit schwarzer Schrift.
- Icons als schlichte SVG-Linien (`ICON_PATHS` in `admin.js` und `employee.js`), keine Emojis.
- Überschriften in normaler Schreibweise, Texte aus Sicht der Nutzer, kurz und konkret.
- Nach Änderungen an Dateien in `public/` die Cache-Version `STATIC_CACHE` in `public/sw.js` erhöhen,
  sonst sehen Handys die alte Ansicht.

## Arbeiten im Repository

- Tests: `npm test` (node:test, `test/*.test.js`). `test/portal-helpers.js` startet das echte Portal mit
  eigener Datenbank. Neue Server-Funktionen bekommen einen Test, der vorher fehlschlägt.
- Oberflächen im Browser prüfen (Playwright ist installiert), am Handy (390 px) und am Desktop.
- Neue Arbeit auf einem eigenen Branch, nie direkt auf `main`.
- Die Buchhaltung wird aus dem Branch `feature/buchhaltung-app` ihres Repositorys veröffentlicht,
  nicht aus `main`.
