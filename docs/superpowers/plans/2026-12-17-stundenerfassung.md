# Stundenerfassung Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Mitarbeiter tragen ihre Arbeitszeit in der App ein; Admins sehen je Monat Summen und Auffälligkeiten, geben frei, die App bucht Mehr- und Fehlstunden ins Überstundenkonto und liefert Summen und PDF. Alles hinter einem Schalter, standardmäßig aus.

**Architecture:** Neues Modul `modules/stunden/` im Portal (Muster wie `modules/personal/`: `schema.js` mit Migrationsliste, reine Regeln in `rules.js`, Datenzugriff in `store.js`, Routen in `index.js`, `pdf.js`, `reminders.js`). Es liest Personalakte (`personal_profiles.employment`, `personal_wages`), Crew-Planung (`ea_assignments`, `users.rentman_crew_id`), Abschlusslisten (`ea_reports.data.times`) und schreibt ins bestehende Überstundenkonto (`overtime_balances`, `overtime_history`). Zwei neue Seiten: `public/stunden.html` (Mitarbeiter) und `public/stunden-admin.html` (Admin).

**Tech Stack:** Node/Express, better-sqlite3, pdfkit, node:test mit `test/portal-helpers.js`, Playwright für Oberflächen.

**Spec:** `docs/superpowers/specs/2026-12-17-stundenerfassung-design.md`

## Global Constraints

- Keine Gedankenstriche (em-dash, en-dash) in Code-Texten, Oberflächen, Commits.
- Alle Texte Deutsch, aus Sicht der Nutzer; Überschriften im HTML normal geschrieben (Versalien macht CSS).
- Farben nur über Variablen aus `public/css/style.css`; Statusfarben nur für Handlungsbedarf (`statusChip`, `.st-row-*`), Design „Bar-Karte“ (`DESIGN.md` Teil B), Icons aus `public/js/icons.js`.
- Kopfzeile jeder neuen Seite: Logo, Titel, Darstellung (`theme-menu.js`), ganz rechts `<a href="/zurueck" class="logout-btn portal-back">` „Start“; `theme.js` im `<head>` vor dem Stylesheet.
- Tests nur mit erfundenen Daten. Neue Serverfunktionen: Test zuerst, rot sehen.
- Schalter `stunden_aktiv` (Tabelle `settings`, Wert `'1'`/`'0'`, Standard aus); Vorab-Testkonten `stunden_test_users` (JSON-Liste von Konto-ids).
- Sichtbar für einen Mitarbeiter genau dann, wenn Rolle `employee`, nicht ausgeschieden, und (Schalter an oder id in Testkonten). Sonst antworten alle `/api/me/stunden*` mit 404 und es gibt keine Push.
- Admin-Seite: Schalter an → `adminMayUse(userId, 'personal')`; Schalter aus → nur Inhaber (`inhaber.isDeveloper`). Schalter und Testkonten nur Inhaber.
- Admin-Konten erfassen keine Stunden.
- Regeln (zentrale Standardwerte in `modules/stunden/rules.js` `DEFAULT_REGELN`, überschreibbar über `settings` Schlüssel `stunden_regeln` als JSON): Minijob-Grenze in Cent `[['2026-01-01', 60300], ['2027-01-01', 63300]]`, Werkstudent `4800` Minuten.
- Minijob-Grenze in Minuten = abgerundet auf 15 Minuten von (Grenze in Cent / Stundenlohn in Cent × 60); Stundenlohn = erster im Monat gültiger (`valid_from` ≤ Monatsletzter, der späteste mit `valid_from` ≤ Monatserster, sonst der früheste im Monat).
- Vollzeit und Teilzeit: nur erfassen (`mode: 'fest'`). Aushilfe: `mode: 'aushilfe'`, auszahlen = gearbeitet, kein Konto. Minijob und Werkstudent: `mode: 'konto'`. Keine Art, oder Minijob ohne Lohn: `mode: 'fehlt'`, sperrt die Freigabe.
- Gesetzliche Pause: Dauer über 360 min → 30 min, über 540 min → 45 min. Markierungen: Tag über 600 min, Pause zu kurz, Ruhezeit unter 660 min zwischen letztem Ende eines Tages und erstem Beginn des Folgetags, kürzer als vor Ort, fehlt (Einteilung 7 Tage nach Ende ohne Eintrag). Markierungen nie in Antworten an Mitarbeiter.
- Uhr in Tests `app.locals.stundenNow` (ms), Push `app.locals.stundenPush(userId, title, body, url)`.
- Zeiten: Tag `JJJJ-MM-TT` (Tag des Beginns), Uhrzeit `HH:MM` Berliner Zeit; gespeichert `start_at`/`end_at` als ISO (UTC). Ende ≤ Beginn heißt Folgetag. Höchstens 1440 min je Eintrag; Beginn nicht in der Zukunft.
- Nach Änderungen in `public/` `STATIC_CACHE` in `public/sw.js` erhöhen (einmal in Task 8).

## Review Focus

1. Einsatz über Mitternacht und Zeitumstellung (letzter Sonntag im März/Oktober): Dauer stimmt in echten Minuten, Eintrag zählt zum Tag des Beginns. Test in Task 1.
2. Freigabe zweimal hintereinander (Doppelklick) oder für einen späteren Monat ohne freigegebenen Vormonat: zweite Anfrage 409, nichts doppelt gebucht. Test in Task 3.
3. Mitarbeiter ändert oder löscht einen Eintrag in einem freigegebenen Monat oder einen fremden Eintrag: 409 bzw. 404. Test in Task 2.
4. Probe-Freigabe bei ausgeschaltetem Schalter verändert `overtime_balances` nicht und schickt keine Push. Test in Task 3.
5. Mitarbeiter ohne Beschäftigungsart in der Liste: Freigabe 409 mit Name, Zeile „Beschäftigungsart fehlt“. Test in Task 3.

---

### Task 1: Regeln (reine Rechenfunktionen)

**Files:**
- Create: `modules/stunden/rules.js`
- Modify: `modules/eventabschluss/logic.js` (nur `berlinMs` exportieren)
- Test: `test/stunden-regeln.test.js`

**Interfaces:**
- Produces (alle aus `modules/stunden/rules.js`):
  - `DEFAULT_REGELN = { minijobCents: [['2026-01-01', 60300], ['2027-01-01', 63300]], werkstudentMin: 4800 }`
  - `class Invalid extends Error` (Text für 400)
  - `entryTimes(day: string, start: 'HH:MM', end: 'HH:MM', pauseMin: number) -> { startAt: string, endAt: string, minutes: number }` wirft `Invalid`
  - `minPause(minutes: number) -> 0|30|45`
  - `limitFor({ employment: string|null, wages: [{valid_from, cents}], month: 'JJJJ-MM', regeln }) -> { mode: 'konto'|'aushilfe'|'fest'|'fehlt', limitMin: number|null, missing: null|'art'|'lohn' }`
  - `proposePaid({ workedMin, limitMin, balanceMin, mode }) -> { paidMin: number|null, deltaMin: number|null }`
  - `flagsFor(entries: [{id, day, startAt, endAt, pauseMin, minutes, onSiteMin?}]) -> { [entryId]: string[] }` mit Codes `'ueber10'`, `'pause'`, `'ruhezeit'`, `'vorort'`
  - `warningsFor({ deltaMin, limitMin, ledger: [{at: 'JJJJ-MM-TT', min}], monthEnd: 'JJJJ-MM-TT' }) -> string[]` mit Codes `'ueber50'`, `'alt12'`
  - `fmtMin(min) -> '7:45'`, `monthOf(day) -> 'JJJJ-MM'`, `monthEnd(month) -> 'JJJJ-MM-TT'`

- [ ] **Step 1: Write the failing tests** in `test/stunden-regeln.test.js`:

```js
const R = require('../modules/stunden/rules');
test('über Mitternacht zählt zum Tag des Beginns', () => {
  const t = R.entryTimes('2026-12-13', '16:00', '01:45', 30);
  assert.equal(t.minutes, 555);
  assert.equal(t.startAt, '2026-12-13T15:00:00.000Z');
});
test('Zeitumstellung Oktober: 20:00 bis 04:00 sind 9 Stunden', () => {
  assert.equal(R.entryTimes('2026-10-24', '20:00', '04:00', 0).minutes, 540);
});
test('ungültig: Pause länger als Dauer, Ende gleich Beginn, falsches Format', () => {
  assert.throws(() => R.entryTimes('2026-12-13', '10:00', '11:00', 61), R.Invalid);
  assert.throws(() => R.entryTimes('2026-12-13', '10:00', '10:00', 0), R.Invalid);
  assert.throws(() => R.entryTimes('2026-12-13', '25:00', '10:00', 0), R.Invalid);
});
test('Pause nach Gesetz', () => {
  assert.deepEqual([360, 361, 540, 541].map(R.minPause), [0, 30, 30, 45]);
});
test('Grenzen je Art', () => {
  const wages = [{ valid_from: '2026-01-01', cents: 1500 }];
  const L = o => R.limitFor({ wages, regeln: R.DEFAULT_REGELN, ...o });
  assert.deepEqual(L({ employment: 'minijob', month: '2026-12' }), { mode: 'konto', limitMin: 2400, missing: null });
  assert.deepEqual(L({ employment: 'minijob', month: '2027-01' }), { mode: 'konto', limitMin: 2520, missing: null });
  assert.deepEqual(L({ employment: 'werkstudent', month: '2027-01' }), { mode: 'konto', limitMin: 4800, missing: null });
  assert.equal(L({ employment: 'vollzeit', month: '2027-01' }).mode, 'fest');
  assert.equal(L({ employment: 'teilzeit', month: '2027-01' }).mode, 'fest');
  assert.equal(L({ employment: 'aushilfe', month: '2027-01' }).mode, 'aushilfe');
  assert.deepEqual(R.limitFor({ employment: null, wages, month: '2027-01', regeln: R.DEFAULT_REGELN }), { mode: 'fehlt', limitMin: null, missing: 'art' });
  assert.deepEqual(R.limitFor({ employment: 'minijob', wages: [], month: '2027-01', regeln: R.DEFAULT_REGELN }), { mode: 'fehlt', limitMin: null, missing: 'lohn' });
  // erster Lohn ab dem 15.: gilt für den ganzen Monat
  assert.equal(R.limitFor({ employment: 'minijob', wages: [{ valid_from: '2027-01-15', cents: 1500 }], month: '2027-01', regeln: R.DEFAULT_REGELN }).limitMin, 2520);
});
test('Vorschlag auszahlen', () => {
  assert.deepEqual(R.proposePaid({ workedMin: 3120, limitMin: 2400, balanceMin: 360, mode: 'konto' }), { paidMin: 2400, deltaMin: 720 });
  assert.deepEqual(R.proposePaid({ workedMin: 1860, limitMin: 2400, balanceMin: 1080, mode: 'konto' }), { paidMin: 2400, deltaMin: -540 });
  assert.deepEqual(R.proposePaid({ workedMin: 1860, limitMin: 2400, balanceMin: 120, mode: 'konto' }), { paidMin: 1980, deltaMin: -120 });
  assert.deepEqual(R.proposePaid({ workedMin: 1860, limitMin: 2400, balanceMin: -300, mode: 'konto' }), { paidMin: 1860, deltaMin: 0 });
  assert.deepEqual(R.proposePaid({ workedMin: 720, limitMin: null, balanceMin: 0, mode: 'aushilfe' }), { paidMin: 720, deltaMin: null });
  assert.deepEqual(R.proposePaid({ workedMin: 9000, limitMin: null, balanceMin: 0, mode: 'fest' }), { paidMin: null, deltaMin: null });
});
test('Markierungen', () => {
  const e = (id, day, s, en, p, onSiteMin) => ({ id, day, ...R.entryTimes(day, s, en, p), pauseMin: p, onSiteMin });
  const f = R.flagsFor([e(1, '2026-12-12', '14:00', '01:00', 45), e(2, '2026-12-13', '09:00', '16:00', 0), e(3, '2026-12-15', '18:00', '22:00', 0, 300)]);
  assert.deepEqual(f[1], ['ueber10']);
  assert.deepEqual(f[2].sort(), ['pause', 'ruhezeit']);
  assert.deepEqual(f[3], ['vorort']);
});
test('Warnungen 50 Prozent und 12 Monate', () => {
  assert.deepEqual(R.warningsFor({ deltaMin: 1260, limitMin: 2400, ledger: [], monthEnd: '2027-01-31' }), ['ueber50']);
  assert.deepEqual(R.warningsFor({ deltaMin: 0, limitMin: 2400, ledger: [{ at: '2026-01-10', min: 600 }, { at: '2026-03-31', min: -120 }], monthEnd: '2027-01-31' }), ['alt12']);
  assert.deepEqual(R.warningsFor({ deltaMin: 0, limitMin: 2400, ledger: [{ at: '2026-01-10', min: 600 }, { at: '2026-06-30', min: -600 }], monthEnd: '2027-01-31' }), []);
});
```

- [ ] **Step 2: Run** `node --test test/stunden-regeln.test.js`. Expected: FAIL, `Cannot find module '../modules/stunden/rules'`.
- [ ] **Step 3: Implement** `modules/stunden/rules.js` with the signatures above. `entryTimes` nutzt `berlinMs(day, hm)` aus `modules/eventabschluss/logic.js` (dort zum Export hinzufügen); Ende ≤ Beginn → Ende am Folgetag (`addDays`). `warningsFor` `'alt12'`: Buchungen nach Datum, Abzüge verbrauchen die ältesten Zugänge zuerst; bleibt Rest eines Zugangs mit `at` vor `monthEnd` minus 12 Monate, dann Warnung. `'ueber50'`: `deltaMin > limitMin / 2`.
- [ ] **Step 4: Run** `node --test test/stunden-regeln.test.js test/eventabschluss-logic.test.js`. Expected: PASS.
- [ ] **Step 5: Commit** `git add modules/stunden/rules.js modules/eventabschluss/logic.js test/stunden-regeln.test.js && git commit -m "Stunden: Rechenregeln"` (mit Attributionszeilen).

### Task 2: Tabellen, Schalter, Einträge der Mitarbeiter

**Files:**
- Create: `modules/stunden/schema.js`, `modules/stunden/store.js`, `modules/stunden/index.js`
- Modify: `server.js` (Mount nach der Personalakte)
- Test: `test/stunden-eintraege.test.js`

**Interfaces:**
- Consumes: Task 1 `entryTimes`, `Invalid`, `monthOf`.
- Produces:
  - `schema.migrate(db)`; Tabellen (Version in `st_meta` Schlüssel `version`, weitere Schlüssel `live_since` = Tag des Einschaltens):
    `st_entries(id, user_id, day, start_at, end_at, pause_min, kind CHECK IN ('event','sonstiges'), project_id, label, created_by, created_at, updated_at)`,
    `st_dismissed(user_id, project_id, day, PRIMARY KEY(user_id, project_id, day))` (je Tag statt je Projekt, weil mehrtägige Events je Tag eine Einteilung haben),
    `st_months(month, probe, approved_at, approved_by, PRIMARY KEY(month, probe))`,
    `st_month_rows(month, probe, user_id, mode, worked_min, limit_min, paid_min, delta_min, balance_after_min, PRIMARY KEY(month, probe, user_id))`,
    `st_konto(id, user_id, at, min, kind CHECK IN ('start','freigabe','ruecknahme','hand'), month, probe)`,
    `st_push(user_id, project_id, day, PRIMARY KEY(user_id, project_id, day))`,
    `st_log(id, user_id, entry_id, month, action, note, by_name, at)`.
  - `mount(app, db, { requireAuth, requireAdmin, mayPersonal, isOwner, push: { user } }) -> { store, reminders, bookManual(userId, oldHours, newHours), keepUntil(userId) }`
  - `store.visibleTo(userId) -> boolean`, `store.enabled() -> boolean`
  - Mitarbeiter-Routen:
    - `GET /api/me/stunden?month=JJJJ-MM` → `{ month, entries: [{ id, day, start: 'HH:MM', end: 'HH:MM', pauseMin, minutes, kind, projectId, label, eventName, locked }], open: [{ projectId, day, name, start, end, overdue }], totalMin, balanceMin, locked }` (`month` Standard: aktueller Monat; `open` über alle Monate der letzten 31 Tage; `overdue` ab 7 Tagen nach Ende; `balanceMin` aus `overtime_balances` oder `null`)
    - `POST /api/me/stunden` `{ day, start, end, pauseMin, kind, projectId?, label? }` → `{ ok, id }`
    - `PUT /api/me/stunden/:id` (gleicher Körper), `DELETE /api/me/stunden/:id`
    - `POST /api/me/stunden/ausblenden` `{ projectId, day }`

- [ ] **Step 1: Write the failing tests** (`process.env.PORTAL_ENTWICKLER = 'inhaber'`, Mitarbeiter `max` mit `rentman_crew_id = '7'`, Einteilungen in `ea_events`/`ea_assignments` für Projekt `'501'` „Hochzeit Probe“ am 2026-12-11 15:00 bis 23:00 Berlin, Uhr `app.locals.stundenNow = Date.parse('2026-12-17T10:00:00Z')`):
  - `aus: Mitarbeiter bekommt 404, Testkonto sieht alles`: `GET /api/me/stunden` 404 für `max`; nach `settings` `stunden_test_users = [maxId]` 200.
  - `an: alle Mitarbeiter, Admin-Konto 404`: `stunden_aktiv = '1'`: `lisa` 200, Admin 404.
  - `Noch eintragen zeigt vergangene Einteilung mit geplanter Zeit`: `open[0]` gleich `{ projectId: '501', day: '2026-12-11', name: 'Hochzeit Probe', start: '15:00', end: '23:00', overdue: false }`.
  - `Eintragen zu Event verschwindet aus Noch eintragen`: POST `{ day: '2026-12-11', start: '15:30', end: '23:45', pauseMin: 30, kind: 'event', projectId: '501' }` → 200; `entries[0].minutes === 465`, `open` leer, `totalMin === 465`.
  - `Sonstiges braucht Text, Event muss eigene Einteilung sein`: `kind: 'sonstiges'` ohne `label` 400; `kind: 'event', projectId: '999'` 400; `label` länger als 60 Zeichen 400.
  - `nicht in der Zukunft`: `day: '2026-12-18'` 400.
  - `Ausblenden`: POST ausblenden `{ projectId: '501', day: '2026-12-11' }` → `open` leer.
  - `fremder Eintrag 404, freigegebener Monat 409`: `lisa` PUT/DELETE auf `max`-Eintrag 404; nach `INSERT INTO st_months (month, probe, approved_at) VALUES ('2026-12', 1, ...)` PUT 409 und POST für Dezember 409.
- [ ] **Step 2: Run** `node --test test/stunden-eintraege.test.js`. Expected: FAIL (404 für Testkonto bzw. fehlende Tabellen).
- [ ] **Step 3: Implement** `schema.js` (Migrationsliste wie `modules/personal/schema.js`), `store.js` und die Routen in `index.js`; Mount in `server.js` direkt nach der Personalakte: `const stunden = require('./modules/stunden').mount(app, db, { requireAuth, requireAdmin, mayPersonal: userId => adminMayUse(userId, 'personal'), isOwner: userId => inhaber.isDeveloper(db, userId), push: { user: (userId, title, body, url) => sendPushToUser(userId, title, body, url) } });`. Gesperrt ist ein Monat, wenn es in `st_months` eine Zeile gibt, deren `probe` zum aktuellen Schalter passt (an: `probe = 0`, aus: `probe = 1`).
- [ ] **Step 4: Run** `node --test test/stunden-eintraege.test.js`. Expected: PASS.
- [ ] **Step 5: Commit** „Stunden: Einträge der Mitarbeiter hinter Schalter“.

### Task 3: Monatsübersicht, Markierungen, Freigabe und Konto

**Files:**
- Modify: `modules/stunden/store.js`, `modules/stunden/index.js`
- Test: `test/stunden-monat.test.js`

**Interfaces:**
- Consumes: Task 1 `limitFor`, `proposePaid`, `flagsFor`, `warningsFor`; Task 2 Tabellen.
- Produces:
  - `GET /api/admin/stunden/status` → `{ visible, enabled, owner, testUsers: [{ id, name }] }` (immer 200 für Admins; `visible` nach den Regeln in Global Constraints)
  - `GET /api/admin/stunden?month=` → `{ month, enabled, approved: { at, byName, probe } | null, canApprove, canRevoke, rows: [{ userId, name, employment, mode, missing, workedMin, limitMin, paidMin, deltaMin, balanceBeforeMin, balanceAfterMin, flags, warnings, changedAfterApproval }] }` (403 ohne Recht). Liste: alle Mitarbeiterkonten ohne `left_at` mit Beschäftigungsart oder Einträgen, dazu im Monat Ausgeschiedene mit Einträgen; bei Schalter aus nur Testkonten. Nach Freigabe kommen `paidMin` usw. aus `st_month_rows`.
  - `GET /api/admin/stunden/person/:userId?month=` → `{ entries: [{ ...wie Mitarbeiter, flags: string[], onSite: { start, end, minutes } | null }], missing: [{ projectId, day, name }] }`
  - `POST /api/admin/stunden/eintrag` `{ userId, ...Eintrag, note? }`, `PUT /api/admin/stunden/eintrag/:id`, `DELETE /api/admin/stunden/eintrag/:id`; in einem freigegebenen Monat ist `note` Pflicht (400 ohne), Eintrag in `st_log`.
  - `POST /api/admin/stunden/freigabe` `{ month, paid: { [userId]: paidMin } }` → `{ ok, probe }`; `DELETE /api/admin/stunden/freigabe/:month` → `{ ok }`
  - `store.balanceMin(userId, probe) -> number` (live: `overtime_balances.hours × 60`; Probe: das plus Summe der Probe-`st_konto`)

- [ ] **Step 1: Write the failing tests** (Inhaber `inhaber`, Admin `buero` mit `admin_programs = '["personal"]'`, Mitarbeiter `max` minijob 15 €, `lisa` werkstudent, `ben` ohne Art mit einem Eintrag im November, `fritz` vollzeit; Schalter an, `st_meta live_since = '2026-11-01'`, `overtime_balances` `max` 6 Stunden):
  - `Übersicht rechnet je Art`: `max` mit 52:00 h im November: Zeile `{ mode: 'konto', limitMin: 2400, workedMin: 3120, paidMin: 2400, deltaMin: 720, balanceBeforeMin: 360, balanceAfterMin: 1080 }`; `fritz` `mode: 'fest'`, `paidMin: null`; `ben` `mode: 'fehlt'`, `missing: 'art'`.
  - `Markierungen nur für Admin`: Eintrag 14:00 bis 01:00 mit 45 min Pause → `person` liefert `flags: ['ueber10']`; die Mitarbeiterantwort `GET /api/me/stunden` enthält kein Feld `flags` (`assert.ok(!('flags' in entry))`).
  - `vor Ort aus Abschlussliste`: `ea_reports` mit `data.times = [{ crewId: '7', day: '2026-11-20', arrive: '18:00', leave: '23:00' }]`, Eintrag 18:00 bis 22:00 → `onSite.minutes === 300`, `flags` enthält `'vorort'`.
  - `Freigabe gesperrt, solange Art fehlt`: POST freigabe → 409, Text enthält `ben`.
  - `Freigabe bucht Konto und sperrt` (nach Art für `ben`): 200; `overtime_balances.hours` für `max` = 18; `overtime_history` letzte `note` = `'November 2026: 12:00 h aufs Konto'`; Push an `max` „Überstunden aktualisiert“; Mitarbeiter-PUT danach 409.
  - `zweite Freigabe 409, Folgemonat erst nach Vormonat`: erneutes POST für 2026-11 → 409; POST für 2027-01 (wenn 2026-12 nicht freigegeben) → 409; Monat noch nicht vorbei → 409.
  - `auszahlen änderbar in Grenzen`: `paid: { [maxId]: 9999 }` (über gearbeitet plus Konto) → 400.
  - `Rücknahme nur letzter Monat, bucht zurück`: DELETE freigabe/2026-11 → `overtime_balances.hours` wieder 6, Verlauf `'Freigabe November 2026 zurückgenommen'`, Einträge wieder änderbar.
  - `Probe bei Schalter aus bucht nicht`: Schalter aus, `max` Testkonto: Freigabe → `{ probe: true }`, `overtime_balances` unverändert, keine Push, `st_month_rows.probe = 1`.
  - `Rechte`: `buero` ohne Personal 403; bei Schalter aus sieht `buero` (mit Personal) 403, Inhaber 200.
  - `Warnung über 50 Prozent`: `max` mit 62:00 h → `warnings` enthält `'ueber50'`.
- [ ] **Step 2: Run** `node --test test/stunden-monat.test.js`. Expected: FAIL (404 auf `/api/admin/stunden`).
- [ ] **Step 3: Implement.** Freigabe in einer Transaktion: Prüfungen (Monat vorbei: `monthEnd(month) < heute`; Vormonat freigegeben oder `month` = erster freigebbarer Monat: live `monthOf(live_since)`, Probe der früheste Monat ohne spätere Probe-Freigabe; keine `mode: 'fehlt'`; `paid` je Person zwischen 0 und `workedMin + max(balance, 0)`, nur für `mode: 'konto'` frei, `aushilfe` gleich gearbeitet), dann `st_months`, `st_month_rows`, `st_konto` (`kind: 'freigabe'`, `at` = Monatsletzter), live zusätzlich `overtime_balances`/`overtime_history` mit Vermerk `<Monat Jahr>: <h:mm> h aufs Konto` bzw. `vom Konto` und Push (`push.user`, Text wie die bestehende Überstunden-Push). Doppelte Freigabe verhindert der Primärschlüssel von `st_months` (409). Rücknahme nur, wenn kein späterer Monat derselben Art freigegeben ist.
- [ ] **Step 4: Run** `node --test test/stunden-monat.test.js test/ueberstunden-eingabe.test.js test/ueberstunden-sicht.test.js`. Expected: PASS.
- [ ] **Step 5: Commit** „Stunden: Monatsübersicht, Freigabe und Konto“.

### Task 4: Schalter umlegen, Handänderung am Konto, Löschsperre, Erinnerung

**Files:**
- Create: `modules/stunden/reminders.js`
- Modify: `modules/stunden/index.js`, `modules/stunden/store.js`, `server.js` (Überstunden-Route, Löschen, Start der Erinnerung)
- Test: `test/stunden-schalter.test.js`

**Interfaces:**
- Consumes: Task 2 `mount` Rückgabe, Task 3 Tabellen.
- Produces:
  - `PUT /api/admin/stunden/schalter` `{ enabled: boolean }` (nur Inhaber) → `{ ok, removedProbe: number }`
  - `PUT /api/admin/stunden/testkonten` `{ userIds: number[] }` (nur Inhaber, nur Mitarbeiterkonten)
  - `bookManual(userId, oldHours, newHours)` schreibt bei Schalter an `st_konto` `kind: 'hand'`
  - `keepUntil(userId) -> 'JJJJ-MM-TT' | null` (jüngster `day` plus 2 Jahre, wenn in der Zukunft)
  - `reminders.run() -> number`, `reminders.start()` (alle 15 Minuten, erster Lauf nach 1 Minute)

- [ ] **Step 1: Write the failing tests:**
  - `Einschalten löscht Probe und setzt Anfangsstand`: nach Probe-Freigabe Schalter an → `removedProbe === 1`, keine `probe = 1` Zeilen mehr; `st_konto` hat für `max` eine Zeile `kind: 'start'`, `min: 360`, `at` = heutiger Tag; `st_meta live_since` = heutiger Tag.
  - `nur Inhaber schaltet`: `buero` 403 für Schalter und Testkonten.
  - `Handänderung wird gebucht`: Schalter an, `PUT /api/admin/employees/:id/overtime { hours: 10 }` bei Stand 6 → `st_konto` letzte Zeile `{ kind: 'hand', min: 240 }`.
  - `Löschen gesperrt bei Aufzeichnungen unter 2 Jahren`: ausgeschiedener `max` mit Eintrag 2026-12-11: `DELETE /api/admin/employees/:id` → 409, Text enthält `11.12.2028`.
  - `Erinnerung einmal am Tag nach dem Ende um 10 Uhr`: Einteilung endet 2026-12-11 23:00; Uhr 2026-12-12 08:59 Berlin → 0 Push; 10:00 → 1 Push an `max` mit Titel `Stunden eintragen` und Text `Hochzeit Probe`, URL `/stunden.html`; erneuter Lauf → 0; Uhr 2026-12-19 → für eine neue Einteilung vom 2026-12-11 keine Push (nach 7 Tagen nicht mehr); Schalter aus und kein Testkonto → 0.
- [ ] **Step 2: Run** `node --test test/stunden-schalter.test.js`. Expected: FAIL.
- [ ] **Step 3: Implement.** In `server.js`: in `PUT /api/admin/employees/:id/overtime` vor dem Schreiben alten Stand lesen und danach `stunden.bookManual(user.id, old, hours)`; im Löschen vor der Transaktion für Mitarbeiter `const keep = stunden.keepUntil(user.id); if (keep) return res.status(409).json({ error: \`Stundenaufzeichnungen müssen bis ${de(keep)} aufbewahrt werden.\` })` (Datum deutsch TT.MM.JJJJ); `stunden.reminders.start()` neben `personal.reminders.start()`. Erinnerung merkt sich in `st_push` nur, was zugestellt wurde (Muster `modules/personal/reminders.js`, `delivered`).
- [ ] **Step 4: Run** `node --test test/stunden-schalter.test.js test/personal-austritt.test.js test/ueberstunden-eingabe.test.js`. Expected: PASS.
- [ ] **Step 5: Commit** „Stunden: Schalter, Handbuchung, Aufbewahrung, Erinnerung“.

### Task 5: Summen kopieren und PDF

**Files:**
- Create: `modules/stunden/pdf.js`
- Modify: `modules/stunden/index.js`
- Test: `test/stunden-export.test.js`

**Interfaces:**
- Consumes: Task 3 Monatsübersicht (`store.month(month, probe)` liefert die `rows` wie die Route).
- Produces: `GET /api/admin/stunden/summen?month=` → `text/plain`; `GET /api/admin/stunden/pdf?month=` → `application/pdf`, Dateiname `Stunden-JJJJ-MM.pdf`; `monthPdf(data) -> Buffer` in `pdf.js`.

- [ ] **Step 1: Write the failing tests:**
  - Fixture: `Fritz Fest` vollzeit mit 150:00 h, `Lisa Werk` werkstudent mit 61:30 h und Konto 6 h, `Max Beispiel` minijob 15 € mit 52:00 h, alle im November 2026, November freigegeben.
  - `Summen je Person`: Text gleich `'Fritz Fest\tfest\nLisa Werk\t67,50\nMax Beispiel\t40,00\n'` (nach Name sortiert, `paidMin / 60` mit Komma und zwei Stellen, `mode: 'fest'` als `fest`, `mode: 'fehlt'` als `fehlt`).
  - `PDF ohne Stundenlohn`: Antwort beginnt mit `%PDF`, `content-disposition` enthält `Stunden-2026-11.pdf`; der Text der PDF (mit `pdfjs-dist` gelesen, wie in bestehenden PDF-Tests) enthält `Max Beispiel`, `15:30`, `freigegeben` und nicht `15,00 €`.
  - `Rechte`: Mitarbeiter 403/401, `buero` ohne Personal 403.
- [ ] **Step 2: Run** `node --test test/stunden-export.test.js`. Expected: FAIL.
- [ ] **Step 3: Implement** `pdf.js` mit pdfkit: Kopf „Stunden <Monat Jahr>“, Stand („freigegeben am TT.MM.JJJJ von <Name>“ oder „nicht freigegeben“, bei Probe „Probe“), je Person ein Abschnitt mit Tabelle Tag, Art/Event, Beginn, Ende, Pause, Dauer, darunter gearbeitet, Grenze, auszahlen, Konto (je nach `mode`). Schriften aus `public/fonts/` wie andere pdfkit-Stellen im Repo, falls vorhanden, sonst Helvetica.
- [ ] **Step 4: Run** `node --test test/stunden-export.test.js`. Expected: PASS.
- [ ] **Step 5: Commit** „Stunden: Summen und PDF“.

### Task 6: Mitarbeiter-Seite „Meine Stunden“

**Files:**
- Create: `public/stunden.html`, `public/js/stunden.js`
- Modify: `public/employee.html` (Kachel `#stundenTile` in `#quickTiles`, versteckt), `public/js/employee.js` (Kachel zeigen, `todoCounts.stunden`, Punkt unter „Zu erledigen“), `public/css/style.css` (Abschnitt „Stunden“)
- Test: `test/stunden-mitarbeiter-ui.test.js`

**Interfaces:**
- Consumes: Task 2 Mitarbeiter-Routen.
- Produces: Seite `/stunden.html` (Kopf mit „Start“), Kachel „Meine Stunden“ (Icon `clock`), Zu-erledigen-Zeile „N Stunden eintragen“ (gold, `overdue` → rot) mit Link `/stunden.html`.

- [ ] **Step 1: Write the failing tests** (Playwright, 390 px, dunkel und hell):
  - `ohne Schalter keine Kachel und kein Punkt`: `#stundenTile` versteckt, kein Text „Stunden eintragen“.
  - `Testkonto: Kachel, Punkt, eintragen mit Vorschlag`: Startseite zeigt „1 Stunden eintragen“ und zählt in `#homeStatus`; auf `/stunden.html` „Eintragen“ bei „Hochzeit Probe“ öffnet Formular mit `15:00`, `23:00`, Pause `30`; Speichern zeigt Zeile mit `7:30 h` und Summe `7:30 h`; „Noch eintragen“ leer.
  - `Sonstiges eintragen`: „Stunden eintragen“, Art Sonstiges, Text „Lager“, 10:00 bis 14:00, Pause 0 → Zeile „Lager“ `4:00 h`.
  - `freigegebener Monat ohne Bearbeiten`: Schloss mit „Freigegeben“, keine Knöpfe Bearbeiten/Löschen.
  - `kein Überlauf bei 390 px`: `document.documentElement.scrollWidth <= 390`; keine Konsolenfehler.
- [ ] **Step 2: Run** `node --test test/stunden-mitarbeiter-ui.test.js`. Expected: FAIL.
- [ ] **Step 3: Implement** nach Skizze in Spec Abschnitt 6: Monatsleiste ‹ ›, Kopfzahlen „Bisher“ und „Konto“, Knopf „Stunden eintragen“, Bereiche „Noch eintragen“ (je Zeile „Eintragen“ und „Nicht gearbeitet“) und „Eingetragen“. Formular als Fenster (`.modal-overlay`), Pause vorbelegt mit `minPause` der Dauer (gleiche Regel wie Task 1, im Browser nachgebaut), Dauer live angezeigt. Keine Markierungen oder Warnungen für Mitarbeiter.
- [ ] **Step 4: Run** `node --test test/stunden-mitarbeiter-ui.test.js test/mitarbeiter-start-ui.test.js test/mitarbeiter-start-events-ui.test.js`. Expected: PASS.
- [ ] **Step 5: Commit** „Stunden: Seite Meine Stunden“.

### Task 7: Admin-Seite „Stunden“

**Files:**
- Create: `public/stunden-admin.html`, `public/js/stunden-admin.js`
- Modify: `public/admin.html` (Kachel `#nav-stunden` in `#teamList` nach `#nav-employees`, versteckt, Link auf `/stunden-admin.html`), `public/js/admin.js` (Kachel nach `/api/admin/stunden/status` `visible` zeigen; Startseite „Stunden <Monat> freigeben“ gold, wenn Schalter an, `visible` und Vormonat vorbei und nicht freigegeben, Ziel `/stunden-admin.html#<JJJJ-MM>`; dafür liefert `status` zusätzlich `due: 'JJJJ-MM' | null`), `public/css/style.css`, `modules/stunden/index.js` (`due` in `status`)
- Test: `test/stunden-admin-ui.test.js`

**Interfaces:**
- Consumes: Task 3, 4, 5 Routen.
- Produces: Seite `/stunden-admin.html` (Kopf mit „Start“).

- [ ] **Step 1: Write the failing tests** (Playwright, 390 px und 1280 px, dunkel und hell):
  - `Kachel nur für Inhaber, solange aus`: Inhaber sieht `#nav-stunden`, `buero` mit Personal nicht; nach Schalter an sieht `buero` sie.
  - `Schalterbereich nur Inhaber`: Inhaber sieht „Stundenerfassung“ mit Schalter und Testkonten-Auswahl, `buero` nicht.
  - `Monat mit Zeilen und Markierung`: Zeile `Max Beispiel` zeigt `52:00`, `40:00`, `+12:00`; Aufklappen zeigt Eintrag mit rotem Schild „über 10 h“ und „vor Ort 18:00 bis 23:00“.
  - `Freigeben mit Bestätigung`: Knopf „Monat freigeben“ (bei Schalter aus „Probe-Freigabe“) öffnet Bestätigung mit Zahl der Personen und Markierungen; danach Schloss und „Freigabe zurücknehmen“.
  - `Summen kopieren`: Klick legt Text in die Zwischenablage (Rechte `clipboard-read`/`clipboard-write` im Test) gleich der Antwort von `/api/admin/stunden/summen`.
  - `Startseite: Stunden freigeben`: Schalter an, November vorbei und offen: Punkt „Stunden November freigeben“.
  - `kein Überlauf` bei 390 px (Tabelle wird zu Zeilen), keine Konsolenfehler.
- [ ] **Step 2: Run** `node --test test/stunden-admin-ui.test.js`. Expected: FAIL.
- [ ] **Step 3: Implement** nach Skizze in Spec Abschnitt 7. Auszahlen je Konto-Person als Zahlenfeld (Stunden:Minuten) vor der Freigabe, Warnungen als Text unter der Zeile („Mehr als 50 % der Grenze aufs Konto. Bitte mit dem Steuerberater klären.“, „Stunden älter als 12 Monate auf dem Konto.“), Personen mit `mode: 'fehlt'` mit Link zur Personalakte `/personal.html#<id>`. Eintrag ändern oder nachtragen im Fenster, in freigegebenem Monat mit Pflichtfeld „Vermerk“. Statusfarben: rot nur Markierungen und fehlende Angaben, grün nur „freigegeben“.
- [ ] **Step 4: Run** `node --test test/stunden-admin-ui.test.js test/admin-start-ui.test.js`. Expected: PASS (Kachellisten in `admin-start-ui` ggf. um `Stunden` ergänzen, nur wenn sichtbar).
- [ ] **Step 5: Commit** „Stunden: Admin-Seite“.

### Task 8: Doku, Cache, ganze Suite

**Files:**
- Modify: `public/sw.js` (`STATIC_CACHE` von `mf-portal-static-v118` auf `v119`; neue Seiten und Skripte in `APP_SHELL`, falls `unterlagen.html` dort steht), `CLAUDE.md` (Abschnitt „Stundenerfassung“ nach „Personalakte“: Modul, Tabellen, Schalter, Rechte, Regeln, Tests), `README.md` (kurzer Abschnitt), Spec Abschnitt 12 offen lassen.

- [ ] **Step 1:** Doku und Cache ändern.
- [ ] **Step 2: Run** `npm test > /tmp/stunden-suite.log 2>&1; grep -E "^# (tests|pass|fail)" /tmp/stunden-suite.log`. Expected: `# fail 0`.
- [ ] **Step 3: Run** Gedankenstrich-Prüfung `git diff main --name-only | xargs grep -n -e $'\u2014' -e $'\u2013'`. Expected: keine Treffer.
- [ ] **Step 4: Commit** „Stunden: Doku und Cache“, Branch pushen. Nicht zusammenführen, bevor der Inhaber zustimmt.

## Offen für den Stichtag (nicht in diesem Plan)

### Vor dem Einschalten

- [ ] Anleitung Mitarbeiter (Text, Screenshots, PDF) um „Meine Stunden“ ergänzen und den Eintrag in „Neu in der App“
  (`lib/neuigkeiten.js`) schreiben; beides erst zum Einschalten veröffentlichen, den Text vorher dem Inhaber zeigen.
- [ ] PDF-Schrift prüfen: `pdf.js` nutzt Helvetica (WinAnsi) und kann Buchstaben wie ł, ş oder ć nicht drucken. Die Namen
  aller Mitarbeiter durchsehen; kommt so ein Buchstabe vor, eine TTF-Schrift einbetten (zum Beispiel Archivo aus `public/fonts/`).
- [ ] Am 1. eines Monats einschalten. Die Mitarbeiter tragen dann alle Stunden dieses Monats in der App ein, und er ist der
  erste Monat, der freigegeben wird. „Noch eintragen“ und „fehlt“ zählen ab dem Ersten des Startmonats, Erinnerungen erst
  für Einteilungen ab dem Tag des Einschaltens.
- [ ] Testkonten zurücksetzen (`stunden_test_users` leeren), damit für sie derselbe Boden gilt wie für alle anderen.
