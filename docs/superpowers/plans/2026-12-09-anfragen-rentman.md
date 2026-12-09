# Anfragen aus dem Website-Formular: Bauplan

> **Für ausführende Agenten:** Benötigter Ablauf: superpowers:subagent-driven-development (empfohlen) oder
> superpowers:executing-plans, Aufgabe für Aufgabe. Schritte sind Checkboxen (`- [ ]`).

**Ziel:** Formular-Anfragen von munichflavour.de kommen per Netlify-Webhook ins Portal; ein Admin prüft sie im
neuen Bereich „Anfragen“ und legt mit einem Klick Kunde, Ort und Projekt aus einer Vorlage in Rentman an.

**Architektur:** Neues Modul `modules/anfragen/` nach dem Muster von `modules/catering/`. Reine Funktionen
(Auslesen, Datum, Adresse, Vorschläge) getrennt von Netz (Rentman-Schreibmodul) und Ablauf (Anlegen mit
gespeichertem Fortschritt). Der Eingang hängt vor CSRF-Schutz und JSON-Parser, alles andere hinter `requireAdmin`.

**Technik:** Node.js, Express 4, better-sqlite3, node:test, Playwright für die Oberflächenprüfung. Keine neuen
Abhängigkeiten (JWS-Prüfung mit `crypto`).

**Konzept:** `docs/superpowers/specs/2026-12-08-anfragen-rentman-design.md` (freigegeben am 9.12.2026). Bei
Widersprüchen gilt das Konzept.

## Übergreifende Regeln

- Texte auf Deutsch, aus Sicht der Nutzer, keine Gedankenstriche (em-dash), keine Emojis, Icons als SVG-Linien.
- Farben nur über Variablen aus `public/css/style.css`; Hell und Dunkel; `theme.js` im `<head>` vor dem Stylesheet.
- Handy 390 px und Desktop im Browser prüfen.
- Nach Änderungen in `public/` `STATIC_CACHE` in `public/sw.js` erhöhen (heute `mf-portal-static-v22`).
- Rentman: nie DELETE. Nur `GET`, `POST`, `PUT`. Schlüssel aus `RENTMAN_API` (Schreibweise egal, wie
  `modules/catering/rentman.js`), nie in Antworten oder Logs. Grenzen: 10 Anfragen pro Sekunde.
- Rentman-Konto: `https://munichflavour.rentmanapp.com`. Kontaktordner Veranstaltungsorte: `/folders/35`.
- Umgebungsvariable für den Eingang: `ANFRAGEN_WEBHOOK_SECRET`. Ohne sie antwortet der Eingang 503 und speichert nichts.
- Nur Admins (`requireAdmin`), keine Freigabe für Mitarbeiter.
- Tests: `npm test`. Jede neue Server-Funktion bekommt einen Test, der vorher fehlschlägt.

## Was im Betrieb am ehesten schiefgeht (Review Focus)

1. Doppelklick oder zwei Admins gleichzeitig auf „Projekt anlegen“: genau ein Projekt in Rentman. Test in Aufgabe 6.
2. Rentman bricht mitten im Anlegen ab (z. B. nach dem Kontakt, vor dem Projekt): erneuter Versuch legt den
   Kontakt nicht noch einmal an. Test in Aufgabe 6.
3. Netlify schickt dieselbe Anfrage zweimal: eine Anfrage im Portal, eine Push-Nachricht. Test in Aufgabe 3.
4. Fremde Formularfelder mit HTML oder sehr langen Texten: werden gekürzt gespeichert und nur als Text
   angezeigt. Test in Aufgabe 3 (Länge) und Aufgabe 8 (Ausgabe über `textContent`/Escaping).
5. Unvollständige Anfrage (Datum „–“, kein Name, unbekanntes Datumformat): Anfrage wird trotzdem gespeichert;
   Anlegen verlangt dann ein Startdatum vom Admin. Tests in Aufgabe 2 und 6.

---

## Dateien

| Datei | Aufgabe |
|---|---|
| `modules/anfragen/parse.js` | Netlify-Meldung auslesen, Datum, Adresse, Name, Vorschläge (rein, ohne Netz) |
| `modules/anfragen/signature.js` | JWS-Signatur von Netlify prüfen |
| `modules/anfragen/schema.js` | Tabelle `anfragen` (Migrationen wie bei Catering) |
| `modules/anfragen/incoming.js` | `POST /api/anfragen/eingang` (vor CSRF und JSON-Parser) |
| `modules/anfragen/rentmanWrite.js` | Einziger Rentman-Zugang des Moduls: Vorlagen, Suche, Anlegen |
| `modules/anfragen/create.js` | Ablauf „Projekt anlegen“ mit gespeichertem Fortschritt und Sperre |
| `modules/anfragen/index.js` | `mount(app, db, opts)`: Seite `/anfragen/`, Admin-API `/api/anfragen/*` |
| `modules/anfragen/web/index.html`, `anfragen.js`, `anfragen.css` | Oberfläche |
| `server.js` | Eingang einhängen, Modul einhängen |
| `public/js/admin.js`, `public/sw.js` | Programm-Kachel, offener Punkt „N neue Anfragen“, Cache-Version |
| `docs/anfragen-einrichtung.md` | Anleitung Railway, Netlify, Outlook-Regel |
| `test/anfragen-*.test.js` | Tests |

---

### Aufgabe 1: Signaturprüfung

**Dateien:** Create `modules/anfragen/signature.js`, Test `test/anfragen-signature.test.js`

**Schnittstelle:**
- Produces: `verifyNetlifySignature(rawBody: Buffer, signature: string|undefined, secret: string): boolean`

Netlify schickt im Kopf `X-Webhook-Signature` ein JWS (HS256), dessen Nutzlast `{ "iss": "netlify", "sha256":
"<hex sha256 des Rohtexts>" }` enthält. Gültig nur, wenn HMAC stimmt (vergleich mit `crypto.timingSafeEqual`),
`alg` = `HS256`, `iss` = `netlify` und `sha256` zum Rohtext passt. Format am ersten echten Webhook bestätigen
(Aufgabe 10); weicht es ab, diese Datei anpassen.

- [ ] **Schritt 1: Tests schreiben.** Hilfsfunktion `sign(body, secret, payloadOverrides)` im Test baut ein JWS.
  Tests: `gültige Signatur wird angenommen`; `falsches Geheimnis abgelehnt`; `veränderter Text abgelehnt`
  (Signatur zu `{"a":1}`, Text `{"a":2}`); `iss nicht netlify abgelehnt`; `alg none abgelehnt`; `fehlender Kopf
  abgelehnt`; `kaputtes JWS (zwei Teile) abgelehnt, ohne Ausnahme`.
- [ ] **Schritt 2:** `npm test` → die neuen Tests schlagen fehl (Modul fehlt).
- [ ] **Schritt 3:** Implementieren.
- [ ] **Schritt 4:** `npm test` → alle grün.
- [ ] **Schritt 5:** Commit „Anfragen: Netlify-Signatur prüfen“.

### Aufgabe 2: Auslesen und Vorschläge (reine Funktionen)

**Dateien:** Create `modules/anfragen/parse.js`, Test `test/anfragen-parse.test.js`

**Schnittstelle (Produces):**
- `parseNetlifyPayload(body: object) => { netlifyId: string, formName: string, receivedAt: string, fields: Array<{ key: string, label: string, value: string }> }`
  `fields` in der Reihenfolge von `ordered_human_fields` (Fallback `data`), ohne `ip`, `user_agent`, `referrer`;
  jeder Wert auf 5000 Zeichen gekürzt, Zahl der Felder auf 60 begrenzt.
- `normalize(fields) => { name, email, telefon, datumText, uhrzeit, gaeste: number|null, anlass, strasseHausnr, plz, ort, adresseFreitext, bars: string[], getraenke: string[], branding, nachricht, aufmerksamDurch, sprache, weitere: Array<{label,value}> }`
  Zuordnung über Bezeichnungen ohne Groß-/Kleinschreibung: „Name“, „Email“/„E Mail“, „Telefon“, „Datum“,
  „Uhrzeit“, „Gäste“, „Anlass“, „Straße und Hausnummer“, „PLZ“, „Ort“, „Veranstaltungsadresse“, „Bar“,
  „Getränke“/„Getraenke“, „Branding“, „Nachricht“, „Aufmerksam durch“, „Sprache“. Wert „–“ wird zu leer.
  Unbekannte Felder (außer „Subject“) landen in `weitere`. Mehrfachwerte an „, “ trennen.
- `parseDateRange(text) => { start: 'YYYY-MM-DD'|null, end: 'YYYY-MM-DD'|null }`
- `splitStreet(text) => { strasse: string, hausnummer: string }`
- `guessKind(name) => 'company'|'private'`
- `splitPersonName(name) => { vorname, nachname }`
- `suggestProjectName(kunde, anlass) => string`
- `suggestTemplate({ bars, getraenke, gaeste }, templates: Array<{id,name}>) => number|null`
- `BAR_TEMPLATES` (exportierte Zuordnung, einzige Stelle im Code)

- [ ] **Schritt 1: Tests schreiben** (Werte aus dem Konzept):
  - `parseNetlifyPayload` mit einer Beispiel-Meldung im Test (Felder wie Testanfrage vom 9.12.: Name
    „TESTANFRAGE bitte ignorieren“, Datum „12.6.2027 – 13.6.2027“, Gäste „150“, Anlass „Firmenfeier“, Straße und
    Hausnummer „Hauptstr. 11b“, PLZ „85586“, Ort „Poing“, Bar „Schwarze Bar, Chrombar“, Getränke „Cocktails,
    Kaffee“, Branding „ja“, plus unbekanntes Feld „Budget“ „500“) → `normalize` liefert `gaeste === 150`,
    `bars` `['Schwarze Bar','Chrombar']`, `weitere` `[{label:'Budget',value:'500'}]`; Wert mit 6000 Zeichen wird
    auf 5000 gekürzt.
  - `parseDateRange`: „19.12.2026“ → start `2026-12-19`, end null; „29.1.2027 – 31.1.2027“ → `2027-01-29` /
    `2027-01-31`; „2026-11-23“ → `2026-11-23`; „–“, „bald“, „31.02.2027“ → beide null.
  - `splitStreet`: „Hauptstr. 11b“ → `Hauptstr.` / `11b`; „Maffeistraße 6 - 8“ → `Maffeistraße` / `6 - 8`;
    „Dieselstraße 6/8“ → `Dieselstraße` / `6/8`; „Edenholzhausen 1“ → `Edenholzhausen` / `1`;
    „Am Messesee“ → `Am Messesee` / „“.
  - `guessKind`: „Garrett Leight B.V.“, „Kalb Media GmbH“, „AIL Leasing München AG“, „Markt e.V.“ → company;
    „Willy Gottbehüt“ → private.
  - `splitPersonName`: „Dr. Katharina-Lisette Brunner“ → vorname `Dr. Katharina-Lisette`, nachname `Brunner`;
    „Willy“ → vorname „“, nachname `Willy`.
  - `suggestProjectName`: („Garrett Leight B.V.“, „Messe“) → `Garrett Leight B.V. - Messe`; („Willy“, „“) → `Willy`.
  - `suggestTemplate` mit Vorlagen `[{id:199,name:'Schwarze Bar'},{id:200,name:'WohnBar'},{id:196,name:'HolzBar urban'},{id:194,name:'HolzBar groß'},{id:195,name:'HolzBar klein'},{id:197,name:'Kaffee'},{id:300,name:'Chrombar'}]`:
    `['Schwarze Bar']` → 199; `['Wohnbar']` → 200; `['Holzbar Urban']` → 196; `['Holzbar Rustikal']` mit 100 → 194,
    mit 99 → 195, ohne Gäste → null; `[]` mit Getränke `['Kaffee']` → 197; `['Chrombar']` → 300 (Namensgleichheit);
    `['Chrombar']` ohne Vorlage 300 → null; zwei Bars → null; Zuordnung auf Vorlagenname, dessen Vorlage fehlt → null.
- [ ] **Schritt 2:** `npm test` → neue Tests rot.
- [ ] **Schritt 3:** Implementieren. `BAR_TEMPLATES = { 'schwarze bar': 'Schwarze Bar', 'wohnbar': 'WohnBar',
  'holzbar urban': 'HolzBar urban', 'holzbar rustikal': gaeste => gaeste == null ? null : gaeste >= 100 ? 'HolzBar groß' : 'HolzBar klein' }`;
  Kaffee nur, wenn keine Bar angekreuzt ist. Namensvergleich: klein, ohne Leerzeichen.
- [ ] **Schritt 4:** `npm test` → grün.
- [ ] **Schritt 5:** Commit „Anfragen: Meldung auslesen, Datum, Adresse, Vorschläge“.

### Aufgabe 3: Tabelle und Eingang

**Dateien:** Create `modules/anfragen/schema.js`, `modules/anfragen/incoming.js`; Modify `server.js` (vor
`app.use('/buchhaltung', ...)`, Zeile ~304); Test `test/anfragen-eingang.test.js` (echtes Portal über
`test/portal-helpers.js`)

**Schnittstelle:**
- Consumes: Aufgabe 1 und 2.
- Produces: `migrate(db): number`; Tabelle `anfragen`:
  `id INTEGER PK, netlify_id TEXT UNIQUE, quelle TEXT NOT NULL ('netlify'|'hand'), form_name TEXT, eingang_at TEXT NOT NULL,
  felder TEXT NOT NULL (JSON von fields), status TEXT NOT NULL DEFAULT 'neu' ('neu'|'in_arbeit'|'angelegt'|'abgelehnt'),
  status_by INTEGER, status_at TEXT, fortschritt TEXT (JSON, Aufgabe 6), rentman_project_id INTEGER, rentman_project_number TEXT,
  created_by INTEGER`.
- Produces: `mountIncoming(app, db, { secret: () => string|undefined, notify: (anfrage) => void, formName: string })`
  registriert `POST /api/anfragen/eingang` mit `express.raw({ type: '*/*', limit: '256kb' })`.
  `formName` Standard `'anfrage'` (am echten Webhook prüfen, Aufgabe 10).

Antworten: kein Geheimnis gesetzt → 503; Signatur ungültig → 401; anderes Formular → 200 `{ ignoriert: true }`;
schon vorhandene `netlify_id` → 200 ohne Push; neu → 200, speichern, `notify` mit Titel „Neue Anfrage“ und Text
„Firmenfeier · 12.06.2027 · 150 Gäste · Name“ an `/anfragen/#id`.

- [ ] **Schritt 1: Tests schreiben** (Geheimnis per `process.env.ANFRAGEN_WEBHOOK_SECRET` vor `startPortal()`,
  `sign` aus Aufgabe 1 wiederverwenden). Push zählen: `server.js` übergibt
  `notify: a => (app.locals.anfragenNotify || pushNeueAnfrage)(a)`; der Test setzt `app.locals.anfragenNotify`
  auf eine Zählfunktion. Tests:
  `ohne Origin-Kopf angenommen (kein CSRF-Fehler)`; `gültige Meldung gespeichert, Status neu`; `ungültige Signatur 401,
  nichts gespeichert`; `ohne Geheimnis 503`; `gleiche Meldung zweimal: eine Zeile, ein Push`; `anderes Formular
  ignoriert`; `Feld mit 6000 Zeichen gekürzt gespeichert`.
- [ ] **Schritt 2:** `npm test` → rot.
- [ ] **Schritt 3:** Implementieren und in `server.js` einhängen (vor allen Body-Parsern und vor `csrfProtection`).
  `notify` ruft `sendPushToAdmins`.
- [ ] **Schritt 4:** `npm test` → grün, auch alle bestehenden Tests.
- [ ] **Schritt 5:** Commit „Anfragen: Eingang von Netlify“.

### Aufgabe 4: Rentman-Schreibmodul

**Dateien:** Create `modules/anfragen/rentmanWrite.js`, Test `test/anfragen-rentman.test.js` (Rentman per
`globalThis.fetch` ersetzen wie in `test/catering-rentman-food.test.js`)

**Schnittstelle (Produces):** alle `async`, werfen `RentmanError` (aus `modules/catering/rentman.js`) mit `status`.
- `listTemplates() => Array<{ id, name }>` (`GET /projecttemplates`, 10 Minuten zwischengespeichert)
- `findContacts({ email, name }) => Array<{ id, name, type, email, phone, visit: {street,number,postalcode,city} }>`
  (`GET /contacts` mit Filter auf `email_1` bzw. `displayname`; höchstens 10 Treffer)
- `findLocations({ street, postalcode, query }) => Array<gleiche Form>` (Adressgleichheit oder Name enthält `query`)
- `listContactPersons(contactId) => Array<{ id, firstname, lastname, email }>`
- `createContact({ type, name, firstname, surname, email, phone, folder, visit }) => number`
- `createContactPerson(contactId, { firstname, lastname, email, phone }) => number`
- `createProjectFromTemplate(templateId, startDate) => number` (`POST /projects/:createFromTemplate`)
- `renameProject(projectId, name) => { number }` (`PUT /projects/{id}`, liefert die Projektnummer zurück)
- `setClient(projectId, contactId, contactPersonId|null)` (`copy_data: true`)
- `setLocation(projectId, contactId)` (`copy_data: false`)
- `projectUrl(projectId) => string` (Linkformat in Aufgabe 10 am echten Projekt prüfen)

- [ ] **Schritt 1: Tests schreiben:** `createProjectFromTemplate schickt template und start_date und liefert die
  ID aus data.path`; `setClient schickt copy_data true`; `setLocation schickt copy_data false`; `createContact
  für Ort setzt folder 35 und Besuchsadresse`; `findContacts sucht zuerst per E-Mail`; `429 wird wiederholt`;
  `kein DELETE möglich: Quelltext enthält kein "DELETE"` (Datei lesen, Regex `/DELETE/`); `fehlender Schlüssel
  wirft 503`; `Schlüssel taucht in Fehlermeldungen nicht auf`.
- [ ] **Schritt 2:** `npm test` → rot.
- [ ] **Schritt 3:** Implementieren mit eigener `request(method, path, body)`, die nur `GET|POST|PUT` zulässt,
  Pfadprüfung wie in `modules/catering/rentman.js`, Wiederholung bei 429 und Netzfehlern nur für `GET`.
  Schreibende Aufrufe werden **nicht** automatisch wiederholt (Gefahr doppelter Anlage); Netzfehler bei einem
  Schreibaufruf wirft `RentmanError` mit `unsicher: true`.
- [ ] **Schritt 4:** `npm test` → grün.
- [ ] **Schritt 5:** Commit „Anfragen: Rentman-Schreibzugang ohne Löschen“.

### Aufgabe 5: Admin-API Liste, Ansicht, Ablehnen, von Hand anlegen

**Dateien:** Create `modules/anfragen/index.js` (`mount`), Modify `server.js` (nach dem Catering-Block),
Test `test/anfragen-api.test.js` (echtes Portal)

**Schnittstelle (Produces), alle hinter `requireAdmin`, Mitarbeiter und Gäste bekommen 403:**
- `GET /api/anfragen?status=neu|erledigt` → `{ anfragen: [{ id, eingang_at, status, anlass, datumText, gaeste, name, quelle }], woche: number }`
  (`woche` = Eingänge seit Montag 00:00 Europe/Berlin)
- `GET /api/anfragen/count` → `{ neu: number }` (für die Startseite)
- `GET /api/anfragen/:id` → `{ anfrage, felder, normalisiert, vorschlag: { projektname, art, vorname, nachname, start, end, strasse, hausnummer, plz, ort, vorlageId } }`
- `GET /api/anfragen/vorlagen` → `listTemplates()`
- `GET /api/anfragen/:id/kunden` → `findContacts` mit E-Mail und Name der Anfrage
- `GET /api/anfragen/:id/orte?q=` → `findLocations`
- `GET /api/anfragen/kontakte/:id/personen` → `listContactPersons`
- `POST /api/anfragen/:id/ablehnen`, `POST /api/anfragen/:id/oeffnen` (nur von `abgelehnt` zurück auf `neu`)
- `POST /api/anfragen` (von Hand) mit `{ felder: Array<{label,value}> }` → `quelle 'hand'`, kein Push

- [ ] **Schritt 1: Tests schreiben:** `Mitarbeiter bekommt 403 auf alle Routen`; `Liste neu und erledigt trennt
  richtig`; `Wochenzähler zählt Montag 00:00 Berliner Zeit mit, Sonntag davor nicht` (Eingangszeiten direkt in die
  Tabelle schreiben); `count liefert Zahl neuer Anfragen`; `Detail enthält Vorschlag Projektname Kunde - Anlass`;
  `Ablehnen setzt Status, wer und wann; Öffnen setzt zurück`; `angelegte Anfrage kann nicht abgelehnt werden (409)`;
  `von Hand angelegt erscheint in der Liste mit quelle hand`. Rentman-Routen mit ersetztem `fetch`.
- [ ] **Schritt 2:** `npm test` → rot.
- [ ] **Schritt 3:** Implementieren.
- [ ] **Schritt 4:** `npm test` → grün.
- [ ] **Schritt 5:** Commit „Anfragen: Admin-API“.

### Aufgabe 6: Projekt anlegen mit Sperre und Wiederaufnahme

**Dateien:** Create `modules/anfragen/create.js`; Modify `modules/anfragen/index.js`; Test `test/anfragen-create.test.js`

**Schnittstelle:**
- Consumes: Aufgabe 4 (alle Schreibfunktionen), Tabelle aus Aufgabe 3.
- Produces: `POST /api/anfragen/:id/anlegen` mit Körper
  `{ projektname, start: 'YYYY-MM-DD', vorlageId, kunde: { id } | { neu: { type, name, firstname, surname, email, phone } },
  ansprechpartner: { id } | { neu: { firstname, lastname, email, phone } } | null,
  ort: { art: 'keiner' } | { art: 'kunde' } | { art: 'vorhanden', id } | { art: 'neu', name, strasse, hausnummer, plz, ort } }`
  → 200 `{ projektId, projektNummer, url, todo: string[] }` oder Fehler `{ error, fortschritt }`.

Ablauf in `create.js`, `runCreate(db, id, input, userId, rw)`:
1. Sperre: `UPDATE anfragen SET status='in_arbeit' WHERE id=? AND status='neu'` mit `changes === 1`, sonst
   409 „Wird gerade angelegt oder ist schon angelegt“. Eine Anfrage, die nach Fehler in `in_arbeit` hängt, darf
   der Aufrufer mit `fortsetzen: true` weiterführen (dann Bedingung `status='in_arbeit'`).
2. Schritte nacheinander, nach jedem Schritt `fortschritt` (JSON) speichern: `kundeId`, `ansprechpartnerId`,
   `projektId`, `name`, `kunde`, `ortId`, `ort`. Ein vorhandener Eintrag wird übersprungen.
   Reihenfolge: Kunde (bei „ort: kunde“ und neuem Kunden mit Besuchsadresse aus der Anfrage), Ansprechpartner,
   Projekt aus Vorlage, Name, Kunde setzen, Ort anlegen (Ordner 35), Ort setzen (bei „kunde“ die Kunden-ID).
3. Erfolg: `status='angelegt'`, `rentman_project_id`, `rentman_project_number`, `status_by`, `status_at`.
4. Fehler: `status` bleibt `in_arbeit`, Antwort 502 mit `fortschritt` und Text, was schon in Rentman steht.
   Bei `unsicher: true` zusätzlich „Bitte in Rentman prüfen, ob ‚X‘ angelegt wurde, bevor du es erneut versuchst.“
5. `todo`: immer „Notiz im Projekt ausfüllen“; bei `end` „Zeitraum bis TT.MM.JJJJ anpassen“; bei Ort „keiner“
   „Ort setzen“.
Prüfungen vorher (400): Projektname nicht leer, `start` gültiges Datum, `vorlageId` gesetzt, Kunde gesetzt.

- [ ] **Schritt 1: Tests schreiben** (Rentman-Attrappe zählt Aufrufe je Pfad):
  `legt neuen Kunden, Projekt, Name und Kunde in dieser Reihenfolge an`; `vorhandener Kunde: kein POST /contacts`;
  `zwei gleichzeitige Anfragen: genau ein createFromTemplate, die zweite bekommt 409`; `Fehler bei
  createFromTemplate: Kunde gespeichert, Status in_arbeit; fortsetzen legt keinen zweiten Kunden an und beendet`;
  `ort kunde mit neuem Kunden: Besuchsadresse am Kunden, setLocation mit Kunden-ID`; `ort neu: Kontakt im Ordner 35`;
  `ohne Startdatum 400, nichts in Rentman`; `todo enthält Zeitraum bei mehrtägiger Anfrage`; `bereits angelegt: 409`.
- [ ] **Schritt 2:** `npm test` → rot.
- [ ] **Schritt 3:** Implementieren.
- [ ] **Schritt 4:** `npm test` → grün.
- [ ] **Schritt 5:** Commit „Anfragen: Projekt in Rentman anlegen“.

### Aufgabe 7: Startseite, Programm-Kachel, Push-Ziel

**Dateien:** Modify `public/js/admin.js` (`PROGRAMS`, `loadHome`, `renderAttention`), `public/sw.js`
(`STATIC_CACHE` auf `mf-portal-static-v23`); Test `test/portal-programme.test.js` oder neuer
`test/anfragen-start.test.js` (Playwright gegen das Testportal)

- [ ] **Schritt 1: Test schreiben:** Admin-Startseite mit zwei neuen Anfragen in der Datenbank zeigt
  „2 neue Anfragen“; Klick führt nach `/anfragen/`; ohne neue Anfragen kein Eintrag; Programmliste enthält
  „Anfragen“ mit Text „Anfragen von der Website prüfen und als Rentman-Projekt anlegen“.
- [ ] **Schritt 2:** Test rot.
- [ ] **Schritt 3:** Umsetzen: `loadAnfragenCount()` wie `loadAuslagenCount()` über `/api/anfragen/count`;
  Eintrag „N neue Anfrage(n)“, Untertitel „Prüfen und in Rentman anlegen.“; neues Icon in `ICON_PATHS` (Linien-SVG,
  z. B. Posteingang). Kachel `{ icon: 'inbox', title: 'Anfragen', ..., href: '/anfragen/' }` an erster Stelle.
- [ ] **Schritt 4:** Test grün, `npm test` grün.
- [ ] **Schritt 5:** Commit „Anfragen: Startseite und Programmliste“.

### Aufgabe 8: Oberfläche Liste und Detail

**Dateien:** Create `modules/anfragen/web/index.html`, `anfragen.js`, `anfragen.css`; Modify
`modules/anfragen/index.js` (statische Seite unter `/anfragen` nur für Admins, sonst Weiterleitung zum Login);
Test `test/anfragen-ui.test.js` (Playwright, 390 px und 1280 px, Rentman-Attrappe)

Kopf wie `modules/catering/web/index.html` (`theme.js` vor `style.css`, „Zurück“ nach `/zurueck`). Aufbau genau
wie im Konzept, Abschnitt Detailansicht: Kopfzeile Anlass · Zeitraum (Tage), Eingang; Abschnitte VERANSTALTUNG,
WÜNSCHE (bei mehreren Bars „mehrere Bars, im Gespräch klären“), NACHRICHT DES KUNDEN, KUNDE, WEITERE ANGABEN (nur
wenn vorhanden); rechts bzw. darunter IN RENTMAN ANLEGEN mit Projektname, Kunde (Treffer oder neu, Firma/Privat,
Vor-/Nachname, Ansprechpartner), Startdatum, Vorlage (Pflicht, Vorschlag vorausgewählt), Ort (Keiner, Wie Kunde,
Vorhandener Ort mit Suche, Neuer Ort mit vorausgefüllter Adresse), Knopf „Projekt in Rentman anlegen“ (während
der Anfrage gesperrt). Danach: „In Rentman angelegt“, Nummer, Link „Projekt in Rentman öffnen“, Liste
„In Rentman noch erledigen“. Liste mit Reitern Neu/Erledigt, Zähler „Diese Woche: N Anfragen“, Knopf „Anfrage von
Hand anlegen“, „Ablehnen / Spam“ und „Wieder öffnen“. Alle Kundenangaben über `textContent` oder Escaping.

- [ ] **Schritt 1: Tests schreiben:** `Detail zeigt alle Felder der Beispielanfrage inklusive Weitere Angaben`;
  `Feld mit <img src=x onerror=...> erscheint als Text`; `Vorlage vorausgewählt bei Schwarze Bar`; `Anlegen ohne
  Vorlage nicht möglich`; `nach Anlegen Link und Erledigen-Liste sichtbar`; `bei 390 px keine waagrechte
  Scrollleiste` (`document.documentElement.scrollWidth <= 390`); `Hell und Dunkel: keine festen Farbwerte in
  anfragen.css` (Regex auf `#[0-9a-f]{3,6}` und `rgb(` außerhalb von `var(`).
- [ ] **Schritt 2:** Tests rot.
- [ ] **Schritt 3:** Umsetzen.
- [ ] **Schritt 4:** Tests grün; Screenshots am Handy und Desktop in Hell und Dunkel selbst ansehen.
- [ ] **Schritt 5:** Commit „Anfragen: Oberfläche“.

### Aufgabe 9: Einrichtungsanleitung

**Dateien:** Create `docs/anfragen-einrichtung.md`; Modify `README.md` (Abschnitt Umgebungsvariablen:
`ANFRAGEN_WEBHOOK_SECRET`), `CLAUDE.md` (Tabelle „Aufbau“: Zeile Anfragen, `/anfragen/`, `/api/anfragen/*`)

- [ ] **Schritt 1:** Anleitung schreiben: Geheimnis erzeugen (z. B. Passwortmanager, 40 Zeichen), in Railway
  setzen; in Netlify unter Site configuration, Notifications, Form submission notifications, „Outgoing webhook“
  für das Anfrageformular mit URL `https://<Portal-Adresse>/api/anfragen/eingang` und demselben JWS-Geheimnis;
  Outlook-Regel Absender `formresponses@netlify.com` in Ordner „Anfragen (Kopie)“; Test-Anfrage schicken.
  Bezeichnungen in Netlify vor dem Schreiben in der Netlify-Dokumentation nachsehen.
- [ ] **Schritt 2:** Commit „Anfragen: Einrichtung beschreiben“.

### Aufgabe 10: Abnahme mit echten Daten (mit dem Inhaber)

Nicht automatisierbar, nach dem Veröffentlichen und nur mit Zustimmung des Inhabers:
- [ ] Erste echte Netlify-Meldung im Log ansehen (nur Feldnamen und Kopfzeilen, keine Inhalte loggen):
  Signaturformat, `form_name`, Feldnamen bestätigen; bei Abweichung Aufgabe 1, 2 oder 3 anpassen, Test ergänzen.
- [ ] Test-Projekt aus der Test-Anfrage anlegen; Linkformat `projectUrl` prüfen; Inhaber löscht Projekt und
  Kontakt danach in Rentman.

---

## Abdeckung des Konzepts

| Konzept | Aufgabe |
|---|---|
| 1 Eingang, Signatur, doppelte Meldung, andere Formulare | 1, 3 |
| 2 Push, „N neue Anfragen“ | 3, 7 |
| 3 Liste, Reiter, Wochenzähler | 5, 8 |
| 4 Detailansicht, Projektname, Weitere Angaben | 2, 5, 8 |
| 5 Vorlage, Zuordnung, Holzbar Rustikal, Namensgleichheit | 2, 8 |
| 6 Kunde suchen, Firma/Privat, Ansprechpartner, nicht überschreiben | 2, 4, 6, 8 |
| 7 Projekt anlegen, Zeitraum-Hinweis | 4, 6 |
| 7a Ort | 4, 6, 8 |
| 8 Ergebnis, Link, Sperre | 6, 8 |
| 9 Fehler mittendrin | 6 |
| 10 Ablehnen, Wieder öffnen | 5, 8 |
| 11 Von Hand anlegen | 5, 8 |
| Rechte, kein Löschen, Schlüssel nie ausgeben | 4, 5 |
| Design | 7, 8 |
| Einrichtung | 9, 10 |
