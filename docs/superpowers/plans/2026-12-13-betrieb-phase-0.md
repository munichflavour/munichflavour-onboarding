# Rentman-Ablösung Phase 0: Bestandsaufnahme und Gerüst. Arbeitsplan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ein unsichtbares Modul `modules/betrieb/` mit Entwickler-Rechtestufe, Zugangsschalter, Testkonto-Kennzeichen, gesperrter Sendefunktion und einer Bestandsaufnahme der Rentman-Daten (ohne Namen und Beträge), erreichbar nur für den Entwickler-Admin.

**Architecture:** Neues Modul nach dem Muster von `modules/eventabschluss/` (eigene `schema.js` mit Migrationen, `mount(app, db, deps)` aus `server.js`). Alles hinter einem Router, der für alle außer dem Entwickler mit `next('router')` aussteigt, sodass dieselbe 404-Antwort kommt wie für eine Adresse, die es nicht gibt. Die Rechtestufe „Entwickler“ ist ein Admin, dessen Benutzername in der Umgebungsvariable `PORTAL_ENTWICKLER` steht; die Rolle `admin` bleibt unverändert, damit keine der vielen bestehenden `role === 'admin'`-Prüfungen bricht.

**Tech Stack:** Node/Express, better-sqlite3, node:test, Playwright (UI-Test), Vanilla JS ohne Build.

**Spec:** `docs/superpowers/specs/2026-12-13-rentman-abloesung-design.md` (Abschnitte 5.1, 7 Phase 0, 10 Punkte 2 und 5)

## Global Constraints

- Keine Gedankenstriche (em-dash, en-dash) in Texten, Oberflächen, Commits, Pull Requests.
- Rentman nur lesen: ausschließlich `get`/`getAll` aus `modules/catering/rentman.js`. Der Token `RENTMAN_API` erscheint nie in Antworten, Logs oder im Frontend; Fehler nur mit Statuscode.
- Bestandsaufnahme ohne Namen und Beträge: Werte nur für ausdrücklich freigegebene Felder (Whitelist), Nummern nur als Muster.
- Ohne Zugang 404, nicht 403 (nicht einmal sichtbar, dass es die Bereiche gibt). Das gilt auch für nicht angemeldete Besucher.
- Im Schattenbetrieb stellt die Sendefunktion nur an Personen mit Zugang zu.
- Testkonto über Kennzeichen `users.is_test`, nie über den Namen.
- Für Mitarbeiter und den Büro-Admin ändert sich sichtbar nichts. Keine Änderung an der Mitarbeiteransicht, deshalb kein Neubau der Anleitung.
- Nach Änderungen in `public/` `STATIC_CACHE` in `public/sw.js` erhöhen (heute `mf-portal-static-v73`).
- Neue Server-Funktionen bekommen zuerst einen fehlschlagenden Test. Tests nur mit erfundenen Personen.
- Branch `betrieb-phase-0` vom Branch `rentman-abloesung-konzept` (bringt Konzept und Plan mit), nie direkt auf `main`.

## Review Focus

1. `PORTAL_ENTWICKLER` mit Leerzeichen, mehreren Namen oder einem Mitarbeiter-Benutzernamen: nur Admins aus der Liste werden Entwickler, Leerzeichen um Namen zählen nicht (Test in Task 1).
2. Rentman antwortet bei einzelnen Endpunkten mit 404 oder gar nicht: Die Bestandsaufnahme listet sie als „nicht verfügbar“ und macht weiter; nur 401/403 brechen ab, mit verständlicher Meldung (Test in Task 4).
3. Doppelklick auf „Bestandsaufnahme starten“: Es läuft nur eine, der zweite Aufruf bekommt 409 (Test in Task 4).
4. Kundennamen, E-Mails, Beträge in den Rohdaten: Sie tauchen weder im gespeicherten Bericht noch im Kopiertext auf (Test in Task 4).
5. Zugang wird entzogen oder Konto gelöscht: Die Sendefunktion liest bei jedem Versand aus der Datenbank und stellt sofort nichts mehr zu; verwaiste `bt_access`-Zeilen zählen nicht (Test in Task 3).

---

### Task 1: Tabellen, Entwickler-Stufe, Zugang

**Files:**
- Create: `modules/betrieb/schema.js`, `modules/betrieb/access.js`
- Test: `test/betrieb-access.test.js`

**Interfaces:**
- Produces:
  - `migrate(db) -> number` (Schema-Version), `getMeta(db, key) -> string|null`, `setMeta(db, key, value)` in `schema.js`. Tabellen: `bt_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)`, `bt_access (user_id INTEGER PRIMARY KEY, since TEXT NOT NULL DEFAULT (datetime('now')))`; Spalte `users.is_test INTEGER NOT NULL DEFAULT 0` (wie in `modules/eventabschluss/schema.js` nur anlegen, wenn sie fehlt). Migrationen als Liste `MIGRATIONS`, Version in `bt_meta.schema_version`.
  - `getModus(db) -> 'schatten'|'live'` (fehlt der Eintrag: `'schatten'`).
  - `developerNames() -> string[]`: `PORTAL_ENTWICKLER` bei jedem Aufruf gelesen, an Kommas getrennt, getrimmt, leere weg.
  - `isDeveloper(db, userId) -> boolean`: Konto existiert, `role = 'admin'`, `username` in `developerNames()`.
  - `hasAccess(db, userId) -> boolean`: `isDeveloper` oder Zeile in `bt_access` zu einem existierenden Konto.

- [ ] **Step 1: Tests schreiben** (In-Memory-DB mit minimaler `users`-Tabelle wie in `server.js`):
  - `migrate legt bt_meta, bt_access und users.is_test an und lässt sich wiederholen`: zweimal `migrate`, Tabellen vorhanden, Spalte vorhanden.
  - `getModus ist ohne Eintrag schatten`: `assert.equal(getModus(db), 'schatten')`; nach `setMeta(db,'modus','live')` `'live'`.
  - `isDeveloper: nur Admins aus PORTAL_ENTWICKLER, Leerzeichen egal`: `process.env.PORTAL_ENTWICKLER = ' chef , andere'`; Admin `chef` true, Admin `buero` false, Mitarbeiter `andere` false; Variable leer: alle false.
  - `hasAccess: Entwickler immer, sonst nur mit bt_access-Zeile zu existierendem Konto`: Mitarbeiter ohne Zeile false, mit Zeile true; Zeile für gelöschte ID false.
- [ ] **Step 2:** `node --test test/betrieb-access.test.js`. Expected: FAIL (Modul fehlt).
- [ ] **Step 3:** `schema.js` und `access.js` umsetzen.
- [ ] **Step 4:** Test erneut. Expected: PASS.
- [ ] **Step 5: Commit** `git add modules/betrieb test/betrieb-access.test.js && git commit -m "Betrieb: Tabellen, Entwickler-Stufe und Zugang"`

### Task 2: Modul einhängen, unsichtbar machen, Zugang verwalten

**Files:**
- Create: `modules/betrieb/index.js`
- Modify: `server.js` (mount neben Eventabschluss; `/api/me` liefert zusätzlich `developer`)
- Test: `test/betrieb-api.test.js`

**Interfaces:**
- Consumes: Task 1.
- Produces:
  - `mount(app, db, { sendPushToUser }) -> { sender }` (Sender aus Task 3; in diesem Task noch ohne).
  - Router unter `/betrieb` (statisch aus `modules/betrieb/web/`, Inhalt in Task 5) und `/api/betrieb`; erstes Middleware prüft `isDeveloper(db, req.session.userId)` und ruft sonst `next('router')`.
  - `GET /api/betrieb/users` → `[{ id, name, role, access, test, developer }]`, sortiert nach Name.
  - `PUT /api/betrieb/users/:id` mit `{ access?: boolean, test?: boolean }` → `{ ok: true }`. `test` nur bei Mitarbeitern (Admin: 400 „Nur Mitarbeiterkonten können Testkonto sein.“), unbekannte ID 404, Entwickler selbst: `access` ändert nichts (immer Zugang).
  - `GET /api/betrieb/status` → `{ modus }`.
  - `/api/me` bekommt `developer: boolean`.

- [ ] **Step 1: Tests schreiben** (mit `startPortal`; vor dem Start `process.env.PORTAL_ENTWICKLER = 'entwickler'`; Konten: Admin `entwickler`, Admin `buero`, Mitarbeiter `test-ma` mit Namen „Test Person“, Mitarbeiter `max`):
  - `ohne Entwickler-Stufe sieht niemand etwas`: für nicht angemeldet, `max`, `buero` gilt bei `GET /betrieb/`, `GET /api/betrieb/status`, `GET /api/betrieb/users`, `PUT /api/betrieb/users/1`: Status gleich dem von `GET /api/gibt-es-nicht` bzw. `GET /gibt-es-nicht/` (404), und der Antworttext enthält nicht „betrieb“.
  - `Entwickler sieht Status und Konten`: `status` → `{ modus: 'schatten' }`; `users` enthält `test-ma` mit `access:false, test:false` und sich selbst mit `developer:true, access:true`.
  - `Zugang und Testkonto setzen`: `PUT` für `test-ma` `{access:true,test:true}` → danach `users` zeigt beides true, `hasAccess` true, `users.is_test = 1` in der DB; zurücksetzen auf false wirkt.
  - `Testkonto nur für Mitarbeiter`: `PUT` für `buero` `{test:true}` → 400.
  - `/api/me meldet die Entwickler-Stufe`: `entwickler` → `developer:true`, `buero` → `developer:false`.
- [ ] **Step 2:** `node --test test/betrieb-api.test.js`. Expected: FAIL.
- [ ] **Step 3:** `index.js` mit `express.Router()` umsetzen und in `server.js` direkt nach dem Eventabschluss einhängen (`require('./modules/betrieb').mount(app, db, { sendPushToUser })`); `/api/me` um `developer: isDeveloper(db, req.session.userId)` ergänzen. Für `/betrieb` vorerst ein leerer Ordner `modules/betrieb/web/` mit `index.html` (Platzhalter, Task 5 füllt ihn).
- [ ] **Step 4:** Test erneut und `npm test > /tmp/claude-0/s/509297034888/scratchpad/portal-test.log 2>&1; grep -E "^# (pass|fail)" /tmp/claude-0/s/509297034888/scratchpad/portal-test.log`. Expected: PASS, `# fail 0`.
- [ ] **Step 5: Commit** `git commit -m "Betrieb: unsichtbar eingehängt, Zugang und Testkonto verwalten"`

### Task 3: Gesperrte Sendefunktion und Probe-Nachricht

**Files:**
- Create: `modules/betrieb/send.js`
- Modify: `modules/betrieb/index.js`
- Test: `test/betrieb-send.test.js`

**Interfaces:**
- Consumes: `hasAccess`, `getModus` (Task 1); `sendPushToUser(userId, title, body, url) -> Promise<{gesendet, fehler}>` aus `server.js`.
- Produces:
  - `createSender({ db, sendPushToUser }) -> { send(userIds: number[], title, body, url) -> Promise<{ gesendet, fehler, gesperrt }> }`. Im Modus `schatten` wird `sendPushToUser` nur für IDs mit `hasAccess` aufgerufen, `gesperrt` = Anzahl der übrigen; im Modus `live` alle. Zugang wird bei jedem `send` neu gelesen. Alle späteren Phasen schicken ausschließlich hierüber.
  - `POST /api/betrieb/probe` (nur Entwickler) → schickt an alle Konten mit Zugang „Probe-Nachricht“ / „Der Schattenbetrieb kann dir Nachrichten schicken.“ / `'/'`; Antwort `{ empfaenger, gesendet, fehler }`.
  - `mount` liefert `{ sender }` zurück; im Test über `app.locals.betriebSendPush` austauschbar (wie `eventabschlussNotify`).

- [ ] **Step 1: Tests schreiben** (Unit mit In-Memory-DB und Fake `sendPushToUser`, der Aufrufe sammelt):
  - `schatten: nur Konten mit Zugang bekommen etwas`: IDs [Entwickler, Testkonto mit Zugang, Mitarbeiter ohne] → Fake nur für die ersten beiden aufgerufen, `gesperrt: 1`.
  - `Zugang entzogen wirkt sofort`: `bt_access`-Zeile löschen, erneut `send` → Testkonto nicht mehr aufgerufen.
  - `verwaiste Zeile zählt nicht`: `bt_access` für nicht existierende ID → nicht aufgerufen.
  - `live: alle bekommen etwas`: `setMeta(db,'modus','live')` → alle drei.
  - API (in `test/betrieb-api.test.js` ergänzen): `POST /api/betrieb/probe` als Entwickler mit `app.locals.betriebSendPush`-Fake → Fake bekommt Entwickler und `test-ma` (mit Zugang), nie `max`; als `buero` 404.
- [ ] **Step 2:** Tests laufen lassen. Expected: FAIL.
- [ ] **Step 3:** `send.js` und Route umsetzen.
- [ ] **Step 4:** Tests erneut. Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "Betrieb: Sendefunktion mit Sperre im Schattenbetrieb, Probe-Nachricht"`

### Task 4: Bestandsaufnahme der Rentman-Daten

**Files:**
- Create: `modules/betrieb/bestand.js`
- Modify: `modules/betrieb/index.js`
- Test: `test/betrieb-bestand.test.js`

**Interfaces:**
- Consumes: `get(path, params)` aus `modules/catering/rentman.js` (wirft `RentmanError` mit `status`); `getMeta`/`setMeta` (Task 1).
- Produces:
  - `ENDPOINTS`: Liste `{ path, values?: string[], pattern?: string[] }` mit `/contacts` (values `type`, `country`), `/contactpersons`, `/equipment` (values `type`, `rental_sales`, `unit`), `/equipmentsetscontent`, `/projects` (pattern `number`), `/subprojects`, `/statuses` (values `name`), `/projecttypes` (values `name`), `/projectequipmentgroup`, `/projectequipment`, `/projectfunctions` (values `name`), `/projectcrew`, `/crew`, `/timeregistration`, `/crewavailability`, `/quotes` (pattern `number`), `/invoices` (pattern `number`), `/invoicelines`, `/taxclasses` (values `name`), `/folders` (values `name`), `/stockmovements`, `/serialnumbers`, `/vehicles`, `/projectvehicles`.
  - `profile(rows, { values = [], pattern = [] }) -> { count, fields: [{ name, filled, pct, kind, values?, patterns?, range? }] }` (rein). `kind`: `verweis` (String, der mit `/` und Endpunkt beginnt), `datum` (ISO-Datum), `zahl`, `ja/nein`, `text`, `liste`, `objekt`. Gefüllt = nicht `null`, nicht `''`, nicht leere Liste. Werte nur für Felder in `values`: höchstens 30 häufigste mit Anzahl, je höchstens 40 Zeichen. Muster nur für `pattern`: Ziffern → `9`, Buchstaben → `A`, Rest bleibt; höchstens 10 mit Anzahl. Bei `datum`: `range` = frühester und spätester Monat (`JJJJ-MM`). Sonst nur `filled`/`pct`.
  - `runBestand({ get, max = 30000 }) -> Promise<{ at, endpoints: [{ path, status: 'ok'|'nicht verfügbar'|'fehler', count?, abgeschnitten?, fields?, fehler? }] }>`: liest je Endpunkt seitenweise (`limit` 300, `offset`) bis weniger als 300 oder `max` erreicht (`abgeschnitten: true`); 404 → `nicht verfügbar`; 401/403 → Abbruch mit Fehler „Rentman hat den Zugang abgelehnt.“; andere Fehler → `fehler` mit Statuscode, weiter mit dem nächsten.
  - `reportText(report) -> string`: Klartext zum Kopieren (je Endpunkt Anzahl, Felder mit Prozent, Werte, Muster, Zeitraum).
  - Routen (nur Entwickler): `POST /api/betrieb/bestand` startet im Hintergrund → 202 `{ laeuft: true }`; läuft schon eine → 409; ohne Rentman-Zugang (`isConfigured()` false) → 503 „Rentman ist nicht eingerichtet.“. `GET /api/betrieb/bestand` → `{ laeuft, bericht, text }` (letzter Bericht aus `bt_meta.bestand`, JSON). Abruffunktion im Test über `app.locals.betriebRentmanGet` austauschbar.

- [ ] **Step 1: Tests schreiben:**
  - `profile zählt Füllgrad und erkennt Arten`: 4 Zeilen, Feld `x` in 3 gefüllt → `filled 3, pct 75`; `'/contacts/5'` → `verweis`; `'2025-03-01T10:00:00+01:00'` und `'2026-11-02'` → `datum`, `range: ['2025-03','2026-11']`.
  - `profile zeigt Werte nur für freigegebene Felder`: Zeilen mit `name: 'Erika Beispiel', email: 'erika@example.com', price: 1234.5, type: 'company'`, `values: ['type']` → `JSON.stringify(result)` enthält `company`, aber nicht `Erika`, `example.com`, `1234`.
  - `profile zeigt Nummern nur als Muster`: `number: '2026-0042'`, `'2026-0043'`, `'R123'` mit `pattern: ['number']` → `patterns` `[{ muster: '9999-9999', anzahl: 2 }, { muster: 'A999', anzahl: 1 }]`, Text enthält nicht `0042`.
  - `runBestand: 404 heißt nicht verfügbar, andere laufen weiter`: Fake `get` wirft für `/vehicles` `{status:404}`, liefert sonst eine Seite → `/vehicles` `nicht verfügbar`, `/contacts` `ok`.
  - `runBestand: 401 bricht ab`: Fake wirft für den ersten Endpunkt 401 → Promise abgelehnt mit „Rentman hat den Zugang abgelehnt.“.
  - `runBestand: Seiten und Obergrenze`: Fake liefert 300, 300, 10 Zeilen → `count 610`; mit `max: 300` → `count 300, abgeschnitten: true`.
  - `reportText enthält keine Namen`: Bericht aus den Daten mit „Erika Beispiel“ → Text enthält nicht `Erika`.
  - API (in `test/betrieb-api.test.js`): `RENTMAN_API` auf einen Testwert gesetzt, `app.locals.betriebRentmanGet` liefert leere Seiten; zwei `POST` direkt hintereinander → 202 und 409; danach `GET` bis `laeuft:false` → `bericht.endpoints.length === ENDPOINTS.length`; Antworttext enthält nicht den Testwert des Tokens. Ohne `RENTMAN_API` → 503.
- [ ] **Step 2:** Tests laufen lassen. Expected: FAIL.
- [ ] **Step 3:** `bestand.js` und Routen umsetzen. Fehler ins Log nur mit Statuscode und Pfad.
- [ ] **Step 4:** Tests erneut. Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "Betrieb: Bestandsaufnahme der Rentman-Daten ohne Namen und Beträge"`

### Task 5: Seite „Projekte (Test)“, Kachel, Dokumentation

**Files:**
- Create: `modules/betrieb/web/index.html`, `modules/betrieb/web/betrieb.js`, `modules/betrieb/web/betrieb.css`
- Modify: `public/js/admin.js` (Kachel), `public/sw.js` (`mf-portal-static-v74`), `CLAUDE.md`, `README.md`
- Test: `test/betrieb-ui.test.js`

**Interfaces:**
- Consumes: Routen aus Task 2 bis 4, `developer` aus `/api/me`.
- Produces:
  - Seite `/betrieb/` mit Kopfzeile nach Vorgabe (Logo, Titel „Projekte (Test)“, „Darstellung“, ganz rechts `<a href="/zurueck" class="logout-btn portal-back">` „Zum Portal“; `theme.js` im `<head>` vor `/css/style.css`; `theme-menu.js`). Abschnitte:
    1. „Schattenbetrieb“: Satz „Diese Seite sehen nur Entwickler. Mitarbeiter und Büro merken nichts davon.“ und der Modus.
    2. „Zugang“: Liste aller Konten (`.row-list`), je Konto zwei Schalter „Neue Bereiche sehen“ und „Testkonto“ (nur bei Mitarbeitern), beim Entwickler „Neue Bereiche sehen“ fest an. Knopf „Probe-Nachricht senden“ mit Ergebnis „An N Konten geschickt, M Geräte erreicht.“.
    3. „Bestandsaufnahme Rentman“: Knopf „Bestandsaufnahme starten“, während des Laufs „Läuft, das kann einige Minuten dauern.“ (alle 5 Sekunden neu abfragen), danach je Endpunkt Anzahl und eine aufklappbare Feldtabelle, Knopf „Als Text kopieren“ (`reportText`).
  - Farben nur über Variablen aus `public/css/style.css`, Schalter mit sichtbarem Fokus, Mindesthöhe `--min-touch`.
  - In `admin.js` nach dem `/api/me`-Aufruf: ist `developer`, wird `{ icon: 'clipboard', title: 'Projekte (Test)', text: 'Neue Bereiche im Schattenbetrieb, nur für die Entwicklung', href: '/betrieb/' }` an die Programmliste gehängt und `renderPrograms()` erneut aufgerufen.

- [ ] **Step 1: UI-Test schreiben** (Playwright wie `test/admin-start-ui.test.js`, `PORTAL_ENTWICKLER='entwickler'`):
  - `Kachel nur für den Entwickler`: `buero` auf `/admin.html` → `#programList` enthält nicht „Projekte (Test)“; `entwickler` → enthält es.
  - `Seite: Zugang schalten und Testkonto setzen`: als `entwickler` `/betrieb/` öffnen, beim Konto „Test Person“ „Neue Bereiche sehen“ und „Testkonto“ einschalten, neu laden → beide an; in der DB `is_test = 1`.
  - `Bestandsaufnahme zeigt Ergebnis`: `**/api/betrieb/bestand` per `page.route` mit einem fertigen Bericht beantworten → Endpunkt `/contacts` mit Anzahl sichtbar, „Als Text kopieren“ vorhanden.
  - `Handy 390 px ohne waagrechtes Scrollen`: `document.documentElement.scrollWidth <= 390`.
- [ ] **Step 2:** `node --test test/betrieb-ui.test.js`. Expected: FAIL.
- [ ] **Step 3:** Seite, Skript, Stil, Kachel umsetzen; `STATIC_CACHE` auf `mf-portal-static-v74`.
- [ ] **Step 4:** UI-Test erneut, dann ganze Suite wie in Task 2. Expected: PASS, `# fail 0`. Screenshots Handy (390 px, hell) und Desktop (1280 px, dunkel) ansehen.
- [ ] **Step 5:** `CLAUDE.md` (Zeile in der Aufbau-Tabelle und ein Absatz „Rentman-Ablösung (Schattenbetrieb)“: Modul, `PORTAL_ENTWICKLER`, `bt_access`, `users.is_test`, `bt_meta.modus`, Sendefunktion, 404-Regel, Verweis auf das Konzept) und `README.md` (Umgebungsvariable `PORTAL_ENTWICKLER`: Benutzername des Entwickler-Admins, kein Geheimnis, in Railway setzen) ergänzen.
- [ ] **Step 6: Commit** `git commit -m "Betrieb: Seite Projekte (Test), Kachel für den Entwickler, Doku"`

### Nach dem Veröffentlichen (Inhaber, nicht Teil des Codes)

1. In Railway beim Dienst „Portal“ `PORTAL_ENTWICKLER` auf den Benutzernamen des Entwickler-Admins setzen.
2. Auf „Projekte (Test)“ beim Testkonto „Neue Bereiche sehen“ und „Testkonto“ einschalten, Probe-Nachricht senden, am Handy des Testkontos prüfen.
3. Bestandsaufnahme starten, Text kopieren und im Chat einfügen. Danach besprechen wir ihn (Abschluss von Phase 0 laut Konzept).
