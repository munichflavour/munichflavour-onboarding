# Neu in der App Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Mitarbeiter sehen auf der Startseite eine Karte „Neu in der App“ mit kurzen Hinweisen, einmal je Person, und einen Verlauf „Was ist neu“.

**Architecture:** Einträge stehen als Liste im Code (`lib/neuigkeiten.js`), welche eine Person schon weggetippt hat, steht in `users.news_seen_id`. Zwei Routen unter `/api/me/neuigkeiten` liefern ungesehene und alle Einträge und merken „gesehen“. Die Startseite zeigt die Karte als erstes Element in `#annTop`.

**Tech Stack:** Node/Express, better-sqlite3, Vanilla JS, node:test, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-16-neu-in-der-app-design.md`

## Global Constraints

- Nur Mitarbeiter (`role = 'employee'`); Admins bekommen 403.
- Karte: höchstens 3 ungesehene Einträge, nach `id` absteigend; × merkt die größte gezeigte id; ohne Ungesehenes keine Karte; zählt nicht zu „N Dinge warten auf dich“.
- Ungesehen = `id > news_seen_id` und `date >= created_at` (Tag) der Person.
- `news_seen_id` sinkt nie und steigt höchstens bis zur größten vorhandenen id.
- Erste Einträge und Texte genau wie im Abschnitt „Erste Einträge“ der Spec, Abschlussliste mit der höchsten id.
- Farben nur über Variablen, hell und dunkel, 390 px und Desktop; keine Gedankenstriche; `STATIC_CACHE` erhöhen.
- Tests nur mit erfundenen Personen.

## Review Focus

1. `upTo` als Text, negativ, Kommazahl oder riesig: Antwort 400 bzw. begrenzt, `news_seen_id` sinkt nie (Test in Task 1).
2. Person nach einem Eintrag angelegt: Eintrag nicht in `unseen`, aber in `all` (Test in Task 1).
3. Laden der Neuigkeiten schlägt fehl: keine Karte, kein Fehlertext, Rest der Startseite lädt (Test in Task 2).
4. Nach × und Neuladen bleibt die Karte weg, auch in einem zweiten Browser (Test in Task 2).
5. Karte zählt nicht mit: „Alles erledigt“ bleibt trotz Karte (Test in Task 2).

---

### Task 1: Einträge, Spalte, Routen

**Files:**
- Create: `lib/neuigkeiten.js`
- Modify: `server.js` (Spalte über `ensureColumn`, Routen nach `PUT /api/me/theme`)
- Test: `test/neuigkeiten-api.test.js`

**Interfaces:**
- Produces: `NEUIGKEITEN` (Array `{ id: number, date: 'YYYY-MM-DD', title, text, link?: string }`), `unseenFor({ news_seen_id, created_at }, entries = NEUIGKEITEN) -> entry[]` (absteigend nach id), `maxId(entries = NEUIGKEITEN) -> number`.
- `GET /api/me/neuigkeiten` → `{ unseen: entry[], all: entry[] }` (beide absteigend nach id).
- `POST /api/me/neuigkeiten/gesehen` Body `{ upTo: number }` → `{ ok: true, seen: number }`.

- [ ] **Step 1: Failing tests** in `test/neuigkeiten-api.test.js` (`startPortal`, `addUser`, `c.call`):
  - `bisheriger Mitarbeiter sieht die ersten drei Einträge, Abschlussliste zuerst`: `created_at` per SQL auf `2026-01-01 08:00:00`; `unseen.map(e => e.title)` deepEqual `['Abschlussliste nach jedem Event', 'Meine Unterlagen', 'Als Nächstes']`; `unseen[1].link === '/unterlagen.html'`; `all.length >= 3`.
  - `gesehen merkt die Stelle, nie rückwärts, nie über die größte id`: POST `{ upTo: maxId }` → 200, danach `unseen` leer; POST `{ upTo: 0 }` → 200 und `unseen` bleibt leer; POST `{ upTo: 99999 }` → `seen === maxId`; POST `{ upTo: 'x' }`, `{ upTo: -1 }`, `{ upTo: 1.5 }` → 400.
  - `nach dem Eintrag angelegt: nicht neu, aber im Verlauf`: `created_at` auf `2030-01-01 08:00:00`; `unseen` leer, `all` enthält alle.
  - `Admins: 403` für GET und POST.
  - `unseenFor` direkt: Einträge `[{id:1,date:'2026-12-01'},{id:2,date:'2026-12-10'}]`, Person `{news_seen_id:1, created_at:'2026-11-01 10:00:00'}` → ids `[2]`; Person `{news_seen_id:null, created_at:'2026-12-05 10:00:00'}` → ids `[2]`.
- [ ] **Step 2:** `node --test test/neuigkeiten-api.test.js` → FAIL (Modul fehlt / 404).
- [ ] **Step 3:** `lib/neuigkeiten.js` mit den drei Einträgen der Spec (ids 1 Als Nächstes 2026-12-15, 2 Meine Unterlagen 2026-12-16, 3 Abschlussliste 2026-12-16) und den Funktionen; `ensureColumn('users', 'news_seen_id', 'news_seen_id INTEGER NOT NULL DEFAULT 0')`; Routen mit `requireAuth`, Rolle aus der Sitzung, `upTo` muss `Number.isInteger` und `>= 0` sein, Update `news_seen_id = MAX(news_seen_id, MIN(?, maxId))`. Antworten `Cache-Control: no-store`.
- [ ] **Step 4:** Test → PASS.
- [ ] **Step 5:** Commit.

### Task 2: Karte und Verlauf auf der Startseite

**Files:**
- Modify: `public/employee.html` (Abschnitt `#newsCard` als erstes Kind von `#annTop`; Knopf `#newsAllBtn` „Was ist neu“ am Ende von `#homeView`; Fenster `#newsModal`; Stile)
- Modify: `public/js/employee.js` (`loadNews()` in `init`s `Promise.all`, `renderNews(unseen)`, `dismissNews()`, `openNewsModal()`)
- Modify: `public/sw.js` (`STATIC_CACHE` +1)
- Test: `test/neuigkeiten-ui.test.js`

**Interfaces:**
- Consumes: Routen aus Task 1.

- [ ] **Step 1: Failing tests** in `test/neuigkeiten-ui.test.js` (390 px, Kontext mit `serviceWorkers: 'block'`):
  - `Karte zeigt drei Einträge, Ansehen führt zu Meine Unterlagen`: `#newsCard` sichtbar, Titel in `.news-item-title` in der Reihenfolge wie Task 1; `#newsCard a[href="/unterlagen.html"]` vorhanden; `#homeStatus` enthält „Alles erledigt“ (Person mit Fragebogen, ohne offene Punkte).
  - `× blendet aus, auch nach Neuladen und auf einem zweiten Gerät`: Klick `#newsDismiss` → Karte versteckt; neue Seite im selben Kontext und in einem neuen Kontext → `#newsCard` versteckt; `#newsAllBtn` öffnet `#newsModal` mit allen Titeln.
  - `Laden schlägt fehl: keine Karte, Startseite lädt`: `page.route('**/api/me/neuigkeiten', r => r.abort())`; `#newsCard` versteckt, `#homeStatus` nicht leer, keine `pageerror`.
  - hell und dunkel: Hintergrund von `#newsCard` ist nicht transparent und die Titelfarbe unterscheidet sich vom Hintergrund (beide Modi).
- [ ] **Step 2:** Test → FAIL.
- [ ] **Step 3:** Umsetzen. Karte wie die übrigen Blöcke (`.block`), Titel „Neu in der App“ in `.block-title`, je Eintrag Titel, Text, optional Link „Ansehen“ (`.btn btn-secondary btn-sm`); × als `button` mit `aria-label="Neuigkeiten ausblenden"`; Texte mit `escHtml`. × blendet sofort aus und schickt `upTo` = größte gezeigte id; `layoutHome()` danach aufrufen. Fenster wie bestehende Modals (`modal-overlay`), Einträge mit Datum `TT.MM.JJJJ`.
- [ ] **Step 4:** Test → PASS; Screenshots 390 px und 1280 px, hell und dunkel, ansehen.
- [ ] **Step 5:** Commit.

### Task 3: Doku, Anleitung, Regel

**Files:**
- Modify: `CLAUDE.md` (Mitarbeiter-Startseite: Karte; Regel „jede Änderung an der Mitarbeiteransicht bekommt einen Eintrag in `lib/neuigkeiten.js`, Text vorher dem Inhaber zeigen“), `README.md` (kurzer Absatz)
- Modify: `Anleitung Mitarbeiter/quelle/src.html` (Kapitel Startseite: ein Satz zur Karte und zu „Was ist neu“), HTML und PDF neu bauen nach `Anleitung Mitarbeiter/quelle/README.md`

- [ ] **Step 1:** Texte ändern, `python3 build.py`, `node pdf.js`, `python3 pages.py`, mit Seitenzahlen erneut bauen; PDF-Seite ansehen.
- [ ] **Step 2:** `npm test` → alles grün (bis auf den bekannten übersprungenen Test).
- [ ] **Step 3:** Commit, Push.
