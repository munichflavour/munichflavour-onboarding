# Personalakte Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Personalakte je Mitarbeiter im Portal (Admin-Bereich „Personal“ mit Freigabe, „Meine Unterlagen“ für Mitarbeiter, Fristen mit Erinnerungen, Ausgeschieden statt Löschen).

**Architecture:** Neues Modul `modules/personal/` (Schema, Regeln als reine Funktionen, Routen, Erinnerungslauf), eingehängt in `server.js` wie der Eventabschluss. Eigene Seiten `public/personal.html` (Admin) und `public/unterlagen.html` (Mitarbeiter) statt die großen Dateien `admin.js`/`employee.js` weiter aufzublähen; dort nur Kachel, Zähler und „Zu erledigen“.

**Tech Stack:** Node/Express, better-sqlite3, multer, node:test, Playwright, Vanilla JS.

**Spec:** `docs/superpowers/specs/2026-12-16-personalakte-design.md`

## Global Constraints

- Keine Gedankenstriche (– —) in Texten, Oberflächen, Commits.
- Farben nur über CSS-Variablen aus `public/css/style.css`; Statusfarben nach CLAUDE.md (`statusChip`, `.st-*`); hell und dunkel; 390 px und Desktop.
- Testdaten nur erfunden (Max Muster, Erika Beispiel), keine echten Namen oder Beträge aus dem Betrieb.
- Neue Server-Funktion = Test, der vorher fehlschlägt. `npm test` muss am Ende grün sein.
- `STATIC_CACHE` in `public/sw.js` von v96 auf v97.
- Personaldateien nie in `uploadsDir`, nie in Suche, Dokumentenliste oder „Neu“; Abruf mit `Cache-Control: no-store`.
- Mindestlohn: 1390 Cent ab 2026-01-01, 1460 Cent ab 2027-01-01.
- Hygienebelehrung fällig 2 Jahre nach Datum, „bald“ 30 Tage vorher. Immatrikulation „bald“ 14 Tage vor „gültig bis“. Führerschein „bald“ 30 Tage vor „gültig bis“, Prüfung fällig 6 Monate nach „zuletzt geprüft“.

## Review Focus

1. Admin mit `admin_programs = NULL` (bisher „alles“) darf Personal nicht sehen, auch nicht per direkter URL oder Datei-Route: Test in Task 1 und 3.
2. Ausgeschiedener mit offener Sitzung ruft weiter APIs auf: muss sofort abgemeldet sein (auth_version): Test in Task 5.
3. Mitarbeiter ruft Datei-Route mit der Dokument-ID eines Kollegen auf: 404: Test in Task 4.
4. Upload mit falscher Dateiart (z. B. `.html`) oder ohne Datei: 400, nichts gespeichert: Test in Task 3 und 4.
5. Erinnerungslauf zweimal hintereinander oder nach Neustart: keine doppelten Pushes; Mitarbeiter ohne Push-Abo bekommt die Push nach, sobald er eins hat: Test in Task 6.

---

### Task 1: Schema und Freigabe „Personal“

**Files:**
- Create: `modules/personal/schema.js`, `modules/personal/index.js` (nur `mount` mit `migrate`, Routen folgen)
- Modify: `server.js` (`ADMIN_PROGRAMS`, `adminProgramsOf`, Einhängen)
- Test: `test/personal-rechte.test.js`

**Interfaces:**
- Produces: `migrate(db)`; Tabellen `personal_profiles(user_id PK, birth_date, street, zip, city, phone, email, emergency_name, emergency_phone, entry_date, employment, werk_new INTEGER DEFAULT 0, clothing_size, notes, license_classes TEXT JSON, license_other, license_valid_until, license_checked_at, updated_at)`, `personal_wages(id, user_id, valid_from, cents, by_name, at)`, `personal_docs(id, user_id, kind, title, doc_date, valid_until, stored_name, original_name, size, by_name, by_self INTEGER, at, seen_at)`, `personal_log(id, user_id, at, by_name, text)`, `personal_push(user_id, code, due_key, at, PRIMARY KEY(user_id, code, due_key))`; Spalten `users.is_new INTEGER NOT NULL DEFAULT 0`, `users.left_at TEXT`. Upload-Ordner `<dbDir>/uploads/personal`. `mount(app, db, { requireAuth, requireAdmin, mayPersonal(userId), uploadsDir, push })` liefert `{ reminders }`.
- `ADMIN_PROGRAMS.personal = 'Personal'`; `adminProgramsOf` nimmt `personal` bei `admin_programs = NULL` nicht auf (Inhaber immer, sonst nur explizit in der Liste).

- [ ] Test: Inhaber hat `personal` in `/api/me` programs; Admin mit NULL nicht; Admin mit `["personal"]` ja; `PUT` Admin-Programme mit `personal` wird angenommen; Tabellen und Spalten existieren nach Start.
- [ ] Rot sehen, umsetzen, grün, Commit.

### Task 2: Regeln (reine Funktionen)

**Files:** Create `modules/personal/rules.js`; Test `test/personal-regeln.test.js`

**Interfaces:**
- `MINDESTLOHN = [['2026-01-01',1390],['2027-01-01',1460]]`, `minimumWage(day) -> cents|null`, `currentWage(wages, day) -> {valid_from,cents}|null` (jüngstes `valid_from <= day`).
- `hintsFor({ user:{is_new,left_at}, profile, docs, wages }, day) -> Hint[]`, `Hint = { code, level:'open'|'todo', text, forEmployee:boolean, dueKey:string }`. Leer, wenn `left_at`.
- Codes: `fragebogen` (fehlt, open, beide), `hygiene_fehlt` (nur `is_new`, open, beide), `hygiene_bald`/`hygiene_faellig` (jüngstes Hygiene-Dokument mit `doc_date`, dueKey = Fälligkeitstag, beide), `immatrikulation_fehlt` (nur `employment='werkstudent'` und (`is_new` oder `werk_new`), beide), `immatrikulation_bald`/`immatrikulation_abgelaufen` (jüngstes `valid_until`, nur Werkstudent, beide), `fs_bald`/`fs_abgelaufen` (Profil `license_valid_until`, nur Admin), `fs_pruefen` (nur mit Klassen: nie geprüft = todo, dueKey 'nie'; 6 Monate nach `license_checked_at` erreicht = open, dueKey = Fälligkeitstag; nur Admin), `mindestlohn` (open, nur Admin), `neue_dokumente` (Dokumente mit `by_self=1` und `seen_at IS NULL`, todo, nur Admin).
- Texte für Mitarbeiter in Du-Form, z. B. „Hygienebelehrung machen und hochladen“, „Personalfragebogen hochladen“, „Neue Immatrikulationsbescheinigung hochladen“.

- [ ] Tests (Tag fest als Parameter): Bestandskraft ohne Hygiene → kein Hinweis; neu ohne Hygiene → `hygiene_fehlt`; Hygiene 2025-01-10 am 2026-12-16 → `hygiene_bald` (fällig 2027-01-10), am 2027-01-10 → `hygiene_faellig`; Werkstudent neu ohne Bescheinigung → `immatrikulation_fehlt`, Minijob → nichts; Lohn 1300 ab 2026-01-01 → `mindestlohn`, 1460 ab 2027-01-01 am 2027-01-02 → nichts; Klassen ohne Prüfung → `fs_pruefen` todo; geprüft 2026-06-01 am 2026-12-01 → open; ausgeschieden → `[]`.
- [ ] Rot, umsetzen, grün, Commit.

### Task 3: Admin-API

**Files:** Create `modules/personal/routes-admin.js`; Modify `modules/personal/index.js`; Test `test/personal-admin-api.test.js`

**Interfaces (alle `requireAdmin` + `mayPersonal`, sonst 403 „Kein Zugriff“):**
- `GET /api/admin/personal` → `{ active:[{id,name,employment,wage,licenseClasses,hints}], former:[{id,name,left_at}] }`
- `GET /api/admin/personal/count` → `{ count }` (aktive mit mindestens einem Hinweis)
- `GET /api/admin/personal/:id` → `{ user:{id,name,is_new,left_at,created_at}, profile, wages, docs, hints, log }` (404 ohne Mitarbeiter)
- `PUT /api/admin/personal/:id/profile` (Felder aus Task 1, Datum `YYYY-MM-DD` oder leer, `employment` in `minijob|werkstudent|teilzeit|vollzeit|aushilfe|''`, Klassen aus `B,BE,C1,C1E,C,CE`; Wechsel auf werkstudent setzt `werk_new=1`) und `is_new` boolean
- `POST /api/admin/personal/:id/wages {valid_from, euro}` (Zahl > 0, Komma erlaubt) / `DELETE /api/admin/personal/:id/wages/:wid`
- `POST /api/admin/personal/:id/docs` multipart `file` + `kind` (fragebogen|hygiene|immatrikulation|fuehrerschein|aufenthalt|sonstiges), `title` (Pflicht bei sonstiges), `doc_date`, `valid_until`; Endungen `.pdf .jpg .jpeg .png .webp .heic`, sonst 400 und Datei weg
- `PUT /api/admin/personal/:id/docs/:did` (kind, title, doc_date, valid_until; setzt `seen_at`), `DELETE …/docs/:did` (Datei weg)
- `GET /api/admin/personal/:id/docs/:did/file` (setzt `seen_at`, Ausgabe wie `sendInline` plus `Cache-Control: no-store`)
- Jede Änderung schreibt `personal_log` mit Name des Admins.

- [ ] Tests: 403 für Admin ohne Freigabe (Liste, Akte, Datei) und für Mitarbeiter; Profil speichern und lesen; ungültiges Datum 400; Lohn anlegen, aktueller Lohn in Liste; Upload PDF landet in `uploads/personal`, nicht in `uploads/documents`, Datei-Route liefert `no-store`; `.html` → 400; Dokument erscheint nicht in `/api/documents`; Log-Einträge vorhanden; `count` zählt.
- [ ] Rot, umsetzen, grün, Commit.

### Task 4: Mitarbeiter-API „Meine Unterlagen“

**Files:** Create `modules/personal/routes-me.js`; Test `test/personal-me-api.test.js`

**Interfaces (`requireAuth`, nur Rolle employee, sonst 403):**
- `GET /api/me/unterlagen` → `{ profile (ohne notes), wage, wages, docs (ohne stored_name), hints (nur forEmployee) }`
- `POST /api/me/unterlagen` multipart wie Admin-Upload, ohne `DELETE`/`PUT`; setzt `by_self=1`; Push an Admins mit Freigabe: `sendPushToAdmins('Neue Unterlage', '<Name> hat <Art> hochgeladen.', '/personal.html#<id>', 'personal')`
- `GET /api/me/unterlagen/:did/file` nur eigene, sonst 404; `no-store`.

- [ ] Tests: eigene Akte ohne Notizen; Upload legt Dokument an und löst Push an Admins mit `personal` aus (in Tests über `app.locals.personalPush` abfangen, Muster wie `eventabschlussPush`); fremde Datei 404; Admin auf `/api/me/unterlagen` 403; Hinweis `hygiene_fehlt` verschwindet nach Upload einer Hygiene mit Datum.
- [ ] Rot, umsetzen, grün, Commit.

### Task 5: Neu anlegen, Ausgeschieden statt Löschen

**Files:** Modify `server.js`, `modules/eventabschluss/sync.js`; Test `test/personal-austritt.test.js`; bestehende Tests mit `POST /api/admin/employees` (Mitarbeiter) um `is_new` ergänzen.

**Interfaces:**
- `POST /api/admin/employees` mit Rolle employee verlangt `is_new` boolean, sonst 400 „Bitte wählen: Neu im Team oder Schon länger dabei.“; speichert `users.is_new`.
- `POST /api/admin/employees/:id/leave {date}` (jeder Admin, nur Mitarbeiter, Datum Pflicht): `left_at`, `auth_version + 1`, Push-Abos und offene Einladungen löschen, `rentman_crew_id = NULL`, Log. `POST /api/admin/employees/:id/reactivate`: `left_at = NULL`.
- Login lehnt Ausgeschiedene ab (401 wie falsches Passwort). `sendPushToAllEmployees` und `GET /api/admin/employees` liefern `left_at`; Push an alle nur aktive.
- `DELETE /api/admin/employees/:id` für Mitarbeiter: nur Inhaber (`canManageAdmins`) und nur mit `left_at`, sonst 409 „Erst als ausgeschieden markieren.“ bzw. 403; löscht dann zusätzlich `personal_*` und Dateien. Admin-Konten wie bisher.
- `autoMatch` ignoriert Konten mit `left_at`.

- [ ] Tests: Anlegen ohne `is_new` 400; Austritt beendet laufende Sitzung (nächster Aufruf 401) und sperrt Login; Reaktivieren erlaubt Login; Löschen aktiver Mitarbeiter 409, durch Nicht-Inhaber 403, Inhaber nach Austritt ok und Dateien weg; `autoMatch` ordnet Ausgeschiedenen nicht zu.
- [ ] Rot, umsetzen, bestehende Tests anpassen, volle Suite grün, Commit.

### Task 6: Erinnerungslauf

**Files:** Create `modules/personal/reminders.js`; Modify `server.js` (Start im Hauptblock, alle 6 Stunden, erster Lauf nach 1 Minute); Test `test/personal-erinnerungen.test.js`

**Interfaces:** `createReminders(db, { send(to, title, body, url), now() }) -> { run(): Promise<number> }`, `to = { user:id }` oder `'admins'`.
- Mitarbeiter-Pushes für Codes `hygiene_fehlt`, `hygiene_bald`, `hygiene_faellig`, `immatrikulation_fehlt`, `immatrikulation_bald`, `immatrikulation_abgelaufen`, nur wenn ein Push-Abo existiert; Admin-Pushes (`sendPushToAdmins(…, 'personal')`) für `fs_bald`, `fs_abgelaufen`, `fs_pruefen` (nur level open). Je `(user, code, dueKey)` einmal, gespeichert in `personal_push`.

- [ ] Tests: zweiter Lauf schickt nichts; ohne Abo nichts gespeichert, mit Abo beim nächsten Lauf gesendet; neues Datum (neuer dueKey) schickt wieder; Ausgeschiedene nie.
- [ ] Rot, umsetzen, grün, Commit.

### Task 7: Admin-Oberfläche

**Files:** Create `public/personal.html`, `public/js/personal.js`; Modify `public/admin.html`, `public/js/admin.js`, `public/sw.js`; Test `test/personal-admin-ui.test.js` (Playwright, Muster `test/admin-programme-ui.test.js`)

- `admin.html` Team: Kachel „Personal“ (`#nav-personal`, Link `/personal.html`, Text „Akten, Löhne, Führerscheine und Unterlagen“), nur sichtbar mit `mayUse('personal')`; Freigabe-Schalter für Admins zeigt „Personal“ (Eintrag in `PROGRAMS` mit `group:'team'`, ohne Kachel im Controlling).
- Startseite: Punkt „N Personalunterlagen offen“ aus `/api/admin/personal/count`, gold, führt zu `/personal.html`, nur mit Freigabe.
- „Mitarbeiter anlegen“: Pflichtauswahl „Neu im Team“ / „Schon länger dabei“ (nur Rolle Mitarbeiter). Mitarbeiterliste: bei Mitarbeitern „Ausgeschieden“ statt Papierkorb (Dialog mit Datum, Standard heute); Ehemalige eingeklappt darunter mit „Wieder aktivieren“ und beim Inhaber „Endgültig löschen“. Zähler (ohne Benachrichtigungen, inaktiv) ohne Ehemalige.
- `personal.html`: Kopfzeile wie Programme (Logo, Titel „Personal“, Darstellung, „Zum Portal“). Liste (Suche, Filter „Nur mit Hinweis“, Zeile: Name, Beschäftigungsart, Lohn, Klassen, Statusschilder), Ehemalige eingeklappt. Akte unter `#<id>`: Teile Person, Lohn (Verlauf, „Neuer Lohn“), Führerschein (Klassen, gültig bis, zuletzt geprüft mit Knopf „Heute geprüft“), Dokumente (je Art mit Status, Hochladen, Bearbeiten, Löschen, neue mit Schild „neu“), Verlauf. Notizen nur hier.
- `sw.js`: `/personal`, `/unterlagen`, `/api/admin/personal`, `/api/me/unterlagen` nie zwischenspeichern; `STATIC_CACHE` v97.

- [ ] UI-Test: Admin ohne Freigabe sieht Kachel nicht; Inhaber öffnet Personal, legt Lohn an, lädt PDF hoch, sieht Hinweis verschwinden; Anlegen ohne Auswahl zeigt Fehler; Ausgeschieden setzen verschiebt zu Ehemaligen. Screenshots 390 px und 1280 px, hell und dunkel, ansehen.
- [ ] Rot, umsetzen, grün, Commit.

### Task 8: Mitarbeiter-Oberfläche

**Files:** Create `public/unterlagen.html`, `public/js/unterlagen.js`; Modify `public/employee.html`, `public/js/employee.js`; Test `test/personal-mitarbeiter-ui.test.js`

- Kachel „Meine Unterlagen“ in `#quickTiles` („Personalfragebogen, Belehrungen, Führerschein“).
- „Zu erledigen“: je Hinweis aus `/api/me/unterlagen` eine Zeile (open rot, todo gold) mit Link `/unterlagen.html`; `todoCounts.personal` zählt mit.
- `unterlagen.html`: Kopfzeile mit „‹ Start“; Teile Meine Angaben (ohne Notizen), Lohn, Führerschein, Dokumente mit Status, Knopf „Dokument hochladen“ (Art, Kamera oder Datei, Datum der Belehrung bzw. gültig bis je Art), Hinweis „Ändern kann nur die Geschäftsführung. Stimmt etwas nicht, sag Bescheid.“

- [ ] UI-Test: neuer Mitarbeiter sieht „Hygienebelehrung machen und hochladen“ unter Zu erledigen, lädt hoch, Punkt verschwindet; Bestandskraft sieht keinen Hygiene-Punkt; Screenshots 390 px hell und dunkel ansehen.
- [ ] Rot, umsetzen, grün, Commit.

### Task 9: Doku, Anleitung, Abschluss

**Files:** `Anleitung Mitarbeiter/quelle/src.html`, `cap.js`, `build.py` (Abschnitt „Meine Unterlagen“ mit Screenshot, Inhaltsverzeichnis, Kurzfassung), neue PDF; `README.md` (Personal, Rechte, Fristen, Railway-Volume-Sicherung einschalten); `CLAUDE.md` (Abschnitt Personal).

- [ ] Anleitung bauen nach `Anleitung Mitarbeiter/quelle/README.md`, PDF ansehen, keine Gedankenstriche.
- [ ] Volle Suite `npm test` grün, Commit, Push.
- [ ] Abschließende Prüfung des ganzen Branches durch einen frischen Prüfer, Befunde beheben.
