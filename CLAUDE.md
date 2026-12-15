# Munich Flavour App (Portal): Hinweise für Claude

Munich Flavour ist eine mobile Bar und ein Event-Catering. Dieses Repository enthält die App von Munich Flavour. In allen Texten für Mitarbeiter und Admin heißt sie einfach
**„Munich Flavour“** bzw. „die App“, nicht mehr „Mitarbeiterportal“ (im Code weiter „Portal“). Dazu kommen die Programme,
die darin laufen. Details zu Einrichtung und Betrieb stehen in der `README.md`.

## Zusammenarbeit mit dem Inhaber

- Immer auf Deutsch antworten, freundlich, kunden- und lösungsorientiert.
- **Keine Gedankenstriche (em-dash, der lange Strich)** in Texten, Oberflächen, Commits und Pull Requests.
- Nicht einfach zustimmen: Unkluge Entscheidungen offen ansprechen und eine Alternative vorschlagen.
- Keine Passwörter oder Schlüssel im Chat erfragen und nie in den Code schreiben.
- Ein **Merge nach `main` veröffentlicht sofort live** (Railway). Nach einer fertigen Änderung **einmal** fragen,
  ob veröffentlicht werden soll. Nach der Bestätigung ohne weitere Rückfrage den Pull Request erstellen und
  zusammenführen. Ohne diese Bestätigung nichts zusammenführen.
- **Ausnahme einfache Änderungen:** Kleine, klar umrissene Korrekturen (Fehler beheben, Texte, Kleinigkeiten an der
  Oberfläche) ohne Datenmigration und ohne neue Funktion nach grünen Tests **sofort** veröffentlichen, ohne zu fragen.
  Größere Funktionen, Änderungen an Daten oder Rechten weiter einmal fragen.
- Am Ende kurz sagen, was sich für Mitarbeiter oder Admin ändert, nicht nur was im Code passiert ist.

## Aufbau

| Teil | Ort | Läuft als | Adresse |
|---|---|---|---|
| Portal (Login, Mitarbeiter, Admin, Dokumentansicht) | `server.js`, `public/`, `lib/` | Railway-Dienst „Portal“ | `/` |
| Catering-Kalkulator | `modules/catering/` | im Portal-Dienst | `/catering/`, `/api/catering/*` |
| Anfragen (Website-Formular, Rentman-Projekte) | `modules/anfragen/` | im Portal-Dienst, nur Admins mit Freigabe | `/anfragen/`, `/api/anfragen/*` |
| Eventabschluss (Abschlusslisten aus Rentman-Crew) | `modules/eventabschluss/` | im Portal-Dienst | `/eventabschluss.html?id=…`, `/api/eventabschluss/*`, `/api/admin/eventabschluss*` |
| Rentman-Ablösung im Schattenbetrieb („Projekte (Test)“) | `modules/betrieb/` | im Portal-Dienst, nur für den Entwickler-Admin, für alle anderen 404 | `/betrieb/`, `/api/betrieb/*` |
| Kartengenerator (Python) | `tools/cocktailkarte/` | eigener Railway-Dienst, nur intern erreichbar | `/karten/` (Proxy in `server.js`) |
| Buchhaltung | eigenes Repository `munichflavour/munichflavour-buchhaltung` | eigener Railway-Dienst, nur intern erreichbar | `/buchhaltung/` (Proxy `modules/buchhaltung/proxy.js`) |

- Datenbank: SQLite `db/onboarding.db` (better-sqlite3), Sitzungen in connect-sqlite3. In Tests setzt
  `PORTAL_DATA_DIR` einen eigenen Ordner.
- Rollen: `admin` und `employee`. Jede Person, die verwaltet, hat ein eigenes Admin-Konto; Admins legen weitere Admins an
  (`POST /api/admin/employees` mit `role`, Liste liefert `role` und `self`, Admins zuerst). Zurücksetzen und Löschen gelten
  für beide Rollen, aber nie für das eigene Konto (so bleibt immer ein Admin übrig); Programme und Überstunden nur für
  Mitarbeiter (`employeeOr404`, sonst `accountOr404`). `seed.js` legt `admin` nur an, wenn es kein Admin-Konto gibt
  (Tests `test/admin-konten*.test.js`). **Admin-Programme:** Der Inhaber (Entwickler-Admin) gibt anderen Admins einzeln
  `ADMIN_PROGRAMS` frei (anfragen, catering, karten, buchhaltung, finanzen; Spalte `users.admin_programs`, JSON, NULL = alle;
  `adminProgramsOf`, `adminMayUse`). Geprüft in `mayUseProgram` (Karten, Catering), in der Sperre vor `/anfragen` und im
  Buchhaltungs-Proxy (`adminMayUse`, Finanzen getrennt über `finanzenOnly`/`finanzenShared`; der Proxy schickt der App die
  Rolle in `x-buchhaltung-role`, `admin` nur mit Buchhaltung oder Finanzen, sonst `scanner`); `sendPushToAdmins(…, program)`
  schickt nur an Admins mit Freigabe. Admin-Konten verwaltet nur der Inhaber (`canManageAdmins`; ohne Inhaber-Konto jeder
  Admin). `/api/me` liefert `programs` und `manageAdmins`, die Liste `owner` nur an den, der Admins verwaltet
  (Tests `test/admin-programme*.test.js`). Mitarbeiter können einzelne Programme freigegeben bekommen
  (Tabelle `user_programs`, Schlüssel `karten` und `catering`, Funktion `mayUseProgram` in `server.js`).
  Die Freigabe wird bei jedem Aufruf geprüft. Kein Programm hat ein eigenes Passwort mehr; allein Anmeldung und Freigabe
  entscheiden (Test `test/programme-ohne-passwort.test.js`, Fehlversuchs-Begrenzung des Logins in `lib/limiter.js`).
- `/zurueck` leitet aus den Programmen zurück: Admins nach `/admin.html#programme` (landet auf der
  Admin-Startseite), Mitarbeiter nach `/employee.html`.
- Admin-Bereich (`public/admin.html`, `public/js/admin.js`): keine Reiter. Die Startseite zeigt oben (ab 1100 px links) „Braucht deine
  Aufmerksamkeit“, darunter die Schnellaktionen und „Nächste 7 Tage“ (bestätigte, nicht abgesagte Events, die bis Ende des 7. Tages
  beginnen und noch nicht vorbei sind, aus `GET /api/admin/eventabschluss/woche`, `weekForAdmin` in `logic.js`; je Event eine aufklappbare
  Zeile mit Projektnummer, Status, Zeitraum, Kunde, Ort mit Anschrift (öffnet Google Maps), Team samt Zeiten und „ohne App-Konto“ sowie
  den Namen der gebuchten Getränkegruppen ohne Artikel und ohne Pauschalen wie „Auftragspauschale“; Daten aus `bt_*` werden dafür nicht genutzt), danach (ab 1100 px rechts) drei Bereiche: „Events“ (Eventabschlüsse, dann Anfragen,
  Kartengenerator, Catering-Kalkulator, `#eventsList`), „Team“ (Mitarbeiter, Codes, Ankündigungen, Dokumente, `#teamList`) und
  „Controlling“ (Buchhaltung, Finanzen und die Kacheln aus `extraPrograms`, `#controllingList`; ohne freigegebenes Programm
  ausgeblendet). Programme tragen dafür `group` in `PROGRAMS` (`renderPrograms`). „Zuletzt hochgeladen“ gibt es nicht mehr.
  Eventabschlüsse und die Team-Bereiche öffnen Unterseiten (`showTab`); jede Unterseite hat oben „‹ Start“,
  und die Zurück-Geste führt per Verlaufseintrag zur Startseite (Test in `test/admin-start-ui.test.js`). Die große Überschrift der Startseite (`#homeTitle`) zeigt, wie viel ansteht: „1 Sache wartet auf dich“, „N Dinge warten auf dich“, „Alles erledigt“ oder bei Ladefehlern ohne andere Punkte „Nicht alles geladen“ (Fehlerpunkte zählen nicht mit). Die Startseite zeigt offene Punkte (darunter „N Abschlusslisten offen“ in Gold für Events, die vorbei und noch nicht ausgefüllt sind, „N Abschlusslisten überfällig“ in Rot ab 1 Tag nach dem Event, und „N Personen aus Rentman ohne App-Konto“, „N Auslagen offen“ aus
  `/buchhaltung/api/auslagen/count`, führt zu `/buchhaltung/#auslagen`; „N Rechnungen überfällig“ bzw. „bald fällig“ aus `/buchhaltung/api/zu-bezahlen/count`, sobald eine Frist in 7 Tagen oder weniger abläuft, führt zu `/buchhaltung/#zu-bezahlen`; „N Belege zu prüfen“ aus `/buchhaltung/api/pruefen/count` (Prüfliste der Buchhaltung), führt zu `/buchhaltung/#pruefen`; antwortet die Buchhaltung nicht, steht dort „Buchhaltung gerade nicht erreichbar“, und „Alles erledigt“ erscheint nur, wenn alles geladen wurde), Schnellaktionen unter den Hinweisen (Belege scannen für alle Admins, auch ohne Freigabe Buchhaltung, Ankündigung
  schreiben, Mitarbeiter anlegen); alle Hinweise und Push-Mitteilungen aus einem Programm (Buchhaltung, Anfragen) bekommen nur Admins mit dessen Freigabe (`mayUse` in `admin.js`, `sendPushToAdmins(…, program)`, Test in `test/admin-programme-ui.test.js`), die Kachel „Anfragen“ (`/anfragen/`, Einrichtung in `docs/anfragen-einrichtung.md`) und Buchhaltung
  `/buchhaltung/` und Finanzen `/buchhaltung/finanzen` (dieselbe App).
- Mitarbeiter-Startseite (`public/employee.html`, `public/js/employee.js`): Überschrift ist der Gruß „Servus, <Vorname>.“
  (`.page-hello-title`), darunter das Datum (Test `test/mitarbeiter-start-ui.test.js`); dann ganz oben
  Pflicht-Ankündigungen, „Abschlussliste offen“ (Eventabschluss) und Ankündigungen, dann „Deine Events“ (eingeplante Events der nächsten 7 Tage), Suche, Kacheln (Belege scannen, Überstunden
  mit aufklappbarem Verlauf), Bereich „Für dich freigeschaltete Programme“ (z. B. Kartengenerator), Codes, Neues, Ablage.
- Ankündigungen können Anhänge haben (Tabelle `announcement_attachments`): hochgeladene Dateien in
  `db/uploads/announcements` (werden mit der Ankündigung gelöscht, öffnen über `view.html?att=ID`) oder
  Verweise auf vorhandene Dokumente (`view.html?id=ID`, fallen weg, wenn das Dokument gelöscht wird).
- **Eventabschluss** (`modules/eventabschluss/`, Entwurf in `docs/superpowers/specs/2026-12-12-eventabschluss-design.md`):
  `sync.js` liest mit `RENTMAN_API` alle 15 Minuten Crew, Projekte und Crew-Planung (nur lesen, Start im Hauptblock von
  `server.js`). Nur bestätigte Projekte werden Events (bleiben es auch danach); abgesagte oder gelöschte zählen nicht.
  Tabellen `ea_crew`, `ea_events`, `ea_assignments`, `ea_reports`, `ea_history`, `ea_meta` (Schlüssel `ab`: Tag des
  ersten Abgleichs, ältere Events zählen nicht) und Spalte `users.rentman_crew_id`. Zuordnung Rentman-Person zu Konto
  nur automatisch bei eindeutig gleichem Namen (eine Zuordnung von Hand gibt es nicht mehr; frühere wurden einmalig
  aufgelöst, Schlüssel `hand_aufgeloest` in `ea_meta`). Ausfüllen ab Beginn am letzten
  Event-Tag, offen ab Ende, überfällig 1 Tag nach Ende. Die erste Abgabe schließt die Liste für alle (409 für spätere);
  danach ändert nur der Admin (Bearbeiten, Wieder öffnen, Ohne Liste schließen mit Grund, jeweils im Verlauf). Meldungen (alle Pushes über `send` in `index.js`, in Tests
  `app.locals.eventabschlussPush(to, title, body, url)`): bei Eingang nur an den Inhaber „<Event>: Die Rechnung kann gestellt
  werden.“ mit Link `/admin.html#eventabschluss=<id>` (`sendPushToOwner`, Inhaber wie `canManageAdmins`); „N Rechnungen stellen“
  auf der Startseite ebenso nur für ihn (`isOwner`, für andere Admins sind `toInvoice` und `counts.invoice` leer). Erinnerungen
  (`reminders.run`, alle 5 Minuten mit `RENTMAN_API`, je Event nur einmal über `ea_events.end_push_at`/`overdue_push_at`, Migration 5):
  am Eventende Push „Abschlussliste ausfüllen“ an alle eingeplanten Personen mit App-Konto (bis 12 Stunden danach), bei
  überfälliger Liste Push „Abschlussliste überfällig“ an alle Admins (bis 1 Tag danach); Test `test/eventabschluss-meldungen.test.js`.
  Die Unterseite zeigt „Offen“, darunter eingeklappt „Abgeschlossen“ (eingegangen, erledigt oder ohne Liste, mit Suche;
  `<details>`, Zustand in `eaDoneOpen`) und nur bei Bedarf „Aus Rentman ohne App-Konto“ mit „Ausblenden“. Eine Liste der
  Ausgeblendeten und einen Rentman-Bereich gibt es dort nicht mehr: Ein fehlgeschlagener Abgleich steht nur rot auf der
  Admin-Startseite („Rentman-Abgleich fehlgeschlagen“, Tippen startet `eaRetrySync`).
  Eingegangene Listen zeigt der Admin als gegliederte Zusammenfassung (`summaryParts` in `logic.js`; Kopiertext weiter
  `summaryText`, kein Drucken). Darüber der Hinweis „Rechnung in Rentman stellen“ mit Knopf „Rechnung gestellt“
  (`POST /api/admin/eventabschluss/:id/invoiced`, Spalten `invoiced_at`/`invoiced_by`, Wieder öffnen setzt zurück);
  offene Rechnungen erscheinen auf der Admin-Startseite als „N Rechnungen stellen“. Logik in `logic.js` (Prüfung, Stunden über
  Mitternacht, Zusammenfassung für die Rechnung). Uhr in Tests über `app.locals.eventabschlussNow`.
  Verbrauchsfelder kommen aus dem Rentman-Material des Events (`normalizeMaterial`/`fetchMaterial` in `rentmanCrew.js`,
  gespeichert in `ea_events.material`, `fieldsFor` in `logic.js`): Gruppe „Getränke…“ je Artikel in Flaschen (Ausschank-Angaben wie „0,2 im Glas“ fallen aus dem Namen, Gläser wie „Weingläser“ bekommen kein Feld, `bottleLabel`/`GLAESER`), andere
  Drinkgruppen (Cocktails, Smoothies, Shakes, Matcha usw.) eine Gesamtzahl je Gruppe, Kaffee/Hot Drinks/Tee und alles mit
  „Pauschale“ im Namen (Gruppe, Block oder Artikel, `PAUSCHAL`) pauschal ohne Zählfeld; nichts erkannt ergibt die Standardfelder. Kunde und Ort: `sync.js` übernimmt die Verweise `customer`/`location` aus `/projects` (`ea_events.customer_id`/`location_id`, Migration 6)
  und liest für anstehende Events Name und Anschrift über `/contacts/:id` (`refreshContacts`, `normalizeContact`/`fetchContact` in
  `rentmanCrew.js`): bei neuem Verweis sofort, sonst alle 6 Stunden, jeder Kontakt einmal je Lauf, Fehler lassen den alten Stand stehen.
  Gespeichertes Material trägt die Version `MATERIAL_V`; ältere wird einmal neu gelesen, auch wenn die Liste schon ausfüllbar ist. Jedes Zählfeld, die Zeiten und Besonderheiten sind Pflicht (0 erlaubt),
  sonst lässt sich die Liste nicht abschicken (Prüfung in `validateReport` und im Formular). „Sonstige Getränke“ (Getränk und Menge) gibt es immer, mit einer Zeile und „Weiteres Getränk hinzufügen“; das frühere Feld
  „Diverse Getränke“ steht nur noch in alten Listen. In der Auftragszeit stehen die Namen aus der Planung, die Zeiten sind
  leer. Rentman-Personen kann der Admin ausblenden (`ea_crew.ignored`, `PUT /api/admin/rentman-crew/:id/ignored`):
  kein Hinweis „ohne App-Konto“, kein Name in der Auftragszeit, solange die Person kein App-Konto hat (`crewList`). Zur
  Fehlersuche ohne Oberfläche: `GET /api/admin/eventabschluss/material` (erkannte Gruppen) und `/diagnose` (Rentman-Felder).
- **Rentman-Ablösung** (`modules/betrieb/`, Konzept `docs/superpowers/specs/2026-12-13-rentman-abloesung-design.md`, Plan Phase 0
  `docs/superpowers/plans/2026-12-13-betrieb-phase-0.md`): Rentman wird im Hintergrund nachgebaut und Anfang Januar 2028 an einem
  Stichtag abgelöst. Bis dahin **Schattenbetrieb**: Mitarbeiter und der Büro-Admin dürfen nichts davon sehen oder bekommen, in Rentman
  wird nur gelesen. **Entwickler-Admin** = Admin, dessen Benutzername in `PORTAL_ENTWICKLER` steht (`isDeveloper` in `access.js`; die
  Rolle bleibt `admin`; `/api/me` liefert nur ihm `extraPrograms`, also die Kachel, alle anderen bekommen kein zusätzliches Feld).
  **In `public/` darf weder Name noch Adresse des Bereichs stehen** (jeder lädt diese Dateien ohne Anmeldung; Test „keine
  öffentliche Datei verrät den Bereich“). Alle Seiten und Routen des Moduls hängen an einem Router, der für alle anderen
  mit `next('router')` aussteigt: dieselbe 404 wie für eine Adresse, die es nicht gibt (Test `test/betrieb-api.test.js`); neue Routen
  immer in diesen Router. Alles daraus trägt `Cache-Control: no-store`; `public/sw.js` speichert solche Antworten nie
  (`storable`), der Pfad selbst steht dort nicht. Die Sperre „neues Passwort fällig“ (`checkSessionUser`) gilt für `/betrieb` nur
  beim Entwickler, sonst verriete sie den Bereich. Tabellen `bt_meta` (Schlüssel `modus`: `schatten` oder `live`, `bestand`: letzter Bericht) und `bt_access`
  (Zugang im Schattenbetrieb, der Entwickler hat ihn immer), Spalte `users.is_test` (Testkonto, nur Mitarbeiter, nie über den Namen
  erkannt; zählt in den neuen Bereichen nirgends mit). **Nachrichten aus den neuen Bereichen gehen nur über `createSender` in
  `send.js`**: im Schattenbetrieb bekommen nur Konten mit Zugang etwas. Seite `/betrieb/` (`modules/betrieb/web/`, Kachel
  „Projekte (Test)“ nur für den Entwickler): Zugang und Testkonto schalten, Probe-Nachricht, Bestandsaufnahme der Rentman-Daten
  (`bestand.js`: Füllgrad je Feld; Werte nur für freigegebene Felder in `ENDPOINTS` und erst ab 3 gleichen Einträgen (`minCount`),
  längere Ziffernfolgen ersetzt, Nummern nur als Muster, Zeiträume bei Personenlisten nur für Anlage und Änderung, Zusatzfelder
  `custom.*` einzeln ohne Werte. Die Freigaben stehen zur Kontrolle noch einmal im Test. Antwortet Rentman nicht, bricht der
  Lauf ab und der letzte Bericht bleibt). Vor dem Freischalten eines Kontos, das kein Testkonto ist, fragt die Seite nach.
  **Phase 1 (Kunden, Orte, Lager**, Entwurf `docs/superpowers/specs/2026-12-13-betrieb-phase-1-design.md`, Plan
  `docs/superpowers/plans/2026-12-13-betrieb-phase-1.md`): Tabellen `bt_steuerklassen`, `bt_ordner`, `bt_artikel`, `bt_set_inhalt`,
  `bt_kontakte`, `bt_ansprechpartner`, `bt_art_regeln`, `bt_import_laeufe` (`MIGRATIONS[1]`, gemeinsame Spalten `rentman_id`,
  `herkunft` `rentman|app`, `test`, `verschwunden_am`, `pruefwert`). Import in `import/`: Teile `lager` und `kontakte` holen erst alles
  (`fetchAll`, nur GET, seitenweise) und schreiben dann in **einer** Transaktion (`runImport`, jeder Lauf im Protokoll ohne Namen);
  leere Liste bei vorhandenen Daten bricht mit `LEER` ab; nur `herkunft = 'rentman'` wird angefasst, Fehlendes bekommt
  `verschwunden_am`. 3-Jahres-Regel in `einteilen.js` (Projektende, bei fehlendem oder zu frühem Ende die Anlage; jeder Status zählt):
  Firmen immer, Privatkontakte und Ansprechpartner nur mit Projekt in 3 Jahren, sonst gelöscht (bei Firmen nur die Ansprechpartner).
  Ohne Projekt: Ort, wenn im Rentman-Ordner der Orte (`ORTE_ORDNER` aus `modules/anfragen/create.js`), sonst Kunde. Bestand = Summe
  der Lagerbewegungen. `importer.starten()` (Knopf) und `importer.nachts()` (3 bis 6 Uhr Berlin, `istFaellig` in `import/nachts.js`,
  Start im Hauptblock von `server.js`). Importierte Datensätze sind über die API schreibgeschützt (409); Testdatensätze
  (`herkunft = 'app'`, `test = 1`) frei änderbar und in keinem Abgleich. Seiten `lager.html`, `kontakte.html?liste=kunden|orte`,
  `abgleich.html` (Abgleich der Anzahlen, Stichprobe, Testprotokoll in `bt_meta.testprotokoll_1`). In Tests ersetzen
  `app.locals.betriebRentmanGet` und `app.locals.betriebImportPause` Rentman und die Pause; erfundene Daten in
  `test/betrieb-fake-rentman.js`. Optional `RENTMAN_WEB_URL` für „In Rentman öffnen“.
  **Phase 2a (Projekte und Material**, Entwurf `docs/superpowers/specs/2026-12-14-betrieb-phase-2a-design.md`, Plan
  `docs/superpowers/plans/2026-12-14-betrieb-phase-2a.md`): Tabellen `bt_status`, `bt_projektarten`, `bt_projekte`, `bt_projekt_gruppen`,
  `bt_projekt_material` (Set-Inhalte über `eltern_id`), `bt_anzahl` (`MIGRATIONS[2]`; `bt_art_regeln` kennt zusätzlich `miete`, nur je
  Artikel). Import-Teil `projekte` nach `lager` und `kontakte`: Projekte nach der 3-Jahres-Regel (`projektDatum`), Status aus dem ersten
  Unterprojekt, Material je Projekt; vergangene unveränderte Projekte (Ende vor 14 Tagen) überspringt der Lauf, in der Nacht auf Sonntag
  und mit „Alles neu lesen“ (`starten({ voll: true })`) wird alles gelesen. Fehler mitten im Material bricht den ganzen Lauf ab.
  `projekte.js`: Liste, Detail mit Zeitplan (Aufbau, Service, Abbau aus Planungs- und Nutzungszeitraum, Anzeige immer Münchner Zeit),
  Testprojekte (anlegen, als Testprojekt kopieren mit `kopie_von`, ändern, Gruppen und Material, Sets bringen ihren Inhalt mit;
  Kunde und Ort per Suche, findet sie nichts Passendes, legt der Dialog den Kontakt gleich als Testeintrag an, ebenso einen
  Ansprechpartner: `POST /api/betrieb/kontakte/:id/ansprechpartner`, Testperson auch an importierten Kontakten, der Import lässt sie stehen).
  `belegung.js`: belegt wird auf die genaue Uhrzeit vom Beginn des Aufbaus bis zum Ende des Abbaus (Ende exklusiv) von Projekten mit Status
  Bestätigt, Gepackt, Am Veranstaltungsort oder Retour; Option und optionale Positionen sind vorgemerkt („knapp“). Anzahl im Lager: in der App
  eingetragen (`PUT /api/betrieb/artikel/:id/anzahl`) vor der Rentman-Menge; Mietmaterial ohne Anzahl steht im Lager unter „Ohne Anzahl“.
  Testprojekte zählen nie in den echten Überbuchungen, nur in ihrer eigenen Ansicht (eine Kopie ersetzt dort ihr Original). Seiten
  `projekte.html`, `projekt.html?id=`, `ueberbuchungen.html` (nächste 12 Monate). Abgleich zusätzlich mit Status, Projektarten, Projekten,
  Materialpositionen, „Hinweise gefüllt“, Liste „Auffällig“ (Datum vor 2022 oder mehr als 2 Jahre voraus, mehrere Unterprojekte, fehlender
  Kunde oder Ort, kommendes Mietmaterial ohne Anzahl) und Stichprobe von Projekten samt Positionen; Testprotokoll 2a in
  `bt_meta.testprotokoll_2a` (`/api/betrieb/testprotokoll/2a`). Uhr in Tests über `app.locals.betriebJetzt`.
  **Projektseite** (Entwurf `docs/superpowers/specs/2026-12-15-betrieb-projektseite-design.md`): Kopf mit Status und Herkunft
  („Angelegt von … am …“ bzw. „Aus Rentman übernommen, zuletzt abgeglichen am …“), „Was fehlt noch“ (`offenePunkte` in `projekte.js`:
  Überbuchung zuerst, dann Kunde, Ort, Zeitplan, Material, Positionen ohne Menge, knapp; leer „Alles da“), links Zeitplan, Eckdaten,
  „Kunde und Ort“ (Anschrift öffnet Google Maps), rechts Material. Nur oberste Positionen sind Leistungen und zeigen den Stückpreis
  („je 7,00 €“, `preisCent`), Set-Inhalte stehen unter „Was eingepackt wird (N)“ ohne Preis; „Menge fehlt“ bei Menge 0 (nicht bei
  Inhalt eines Sets mit Menge 0). Verlauf je Testprojekt in `bt_projekt_verlauf` (`MIGRATIONS[3]`, mit Name aus dem Konto,
  `schreibeVerlauf`; jede ändernde Funktion bekommt `wer`; gleiche Werte schreiben nichts). `bt_projekt_material.zugemietet` und
  `lieferant` sind für die Zumietung in 2c vorgesehen und haben noch keine Oberfläche.
- Push-Benachrichtigungen über web-push (VAPID-Schlüssel in der Datenbank). „Neue Auslage“ an Admins:
  `modules/buchhaltung/auslagenPush.js` fragt alle 3 Minuten `/internal/auslagen-neu` der Buchhaltung ab
  (Benutzer `portal-system`); der Proxy sperrt `/internal` für alle Besucher.

## Design

- **Hell und Dunkel:** Jede Person wählt in der Kopfzeile unter „Darstellung“ Dunkel (Standard), Hell oder
  Automatisch (wie am Gerät). Gespeichert im Konto (`users.theme`, `PUT /api/me/theme`) und im Cookie
  `mf_theme`. `public/js/theme.js` steht in jeder Seite im `<head>` vor dem Stylesheet und setzt
  `data-theme="light|dark"` am `<html>`, damit nichts aufblitzt. Den Schalter baut `public/js/theme-menu.js`
  (bringt sein Aussehen selbst mit) in **jede** Kopfzeile: Portal, Anfragen, Catering,
  Dokumentansicht, Kartengenerator und Buchhaltung (dort vom Buchhaltungs-Server im Portal-Betrieb eingefügt).
  Catering, Kartengenerator (`html.portal-light`) und Buchhaltung lesen dasselbe Cookie. PDFs bleiben unverändert.
- **Kopfzeile der Programme:** Logo, Titel, eigene Knöpfe, dann „Darstellung“ und ganz rechts immer
  `<a href="/zurueck" class="logout-btn portal-back">` mit Pfeil und „Zum Portal“ (Test `test/kopfzeile-ui.test.js`).
- **Große Bildschirme:** ab 1100 px ist `main` 1180 px breit (ab 1700 px 1440 px), Admin-Start, Ankündigungen,
  Codes und die Mitarbeiter-Startseite stehen zweispaltig (Abschnitt am Ende von `public/css/style.css`).
- **Designsprache „Bar-Karte“** (angelehnt an www.munichflavour.de, Einzelheiten in `DESIGN.md` Teil B; für den
  Eventplaner gilt der dichtere Arbeitsmodus in Teil C): Schwarz-Weiß
  mit Gold `#f3bc66` als einzigem Akzent, viel Weißraum, große Überschriften in Versalien. Schriften liegen selbst
  gehostet in `public/fonts/` (Archivo für alles, Space Mono für Feldbeschriftungen, Daten und Metazeilen,
  Instrument Serif kursiv nur für die Begrüßung „Servus, <Vorname>.“). Startseiten haben oben `.page-head` mit
  `.page-hello`, `.page-title` und `.page-meta`.
- Farben nur über Variablen in `public/css/style.css`, keine festen Farbwerte in Seiten. Dunkel: `--bg #0d0d0d`,
  `--surface #161615`, `--surface-2 #21201e`, Linien `--border-strong #7a766f`. Hell (`:root[data-theme="light"]`):
  `--bg #f2f1ee`, `--surface #fff`, `--surface-2 #e6e4df`. `--white` und `--black` bedeuten Vordergrund und
  Hintergrund und tauschen im hellen Modus (Hauptknöpfe sind also im Dunkeln weiß, im Hellen schwarz). Für Text auf
  farbigem Grund `--on-color`, auf Gold `--on-accent`. Gold ist im Hellen nie Schrift: dort `--accent-text`
  (dunkles Gold) und Flächen `--accent-soft`. **Statusfarben** nur wo Handlungsbedarf besteht oder etwas erledigt ist
  (`--st-open` rot: fehlt oder überfällig, `--st-todo` gold: zu tun, `--st-done` grün: erledigt, `--st-none` grau: ohne Vorgang,
  je mit `-soft`, eigene Stufen für Hell): Leiste links (`.st-row-*`), Schild mit Symbol und Text (`statusChip(kind, text)` in
  `shared.js`, `.st-chip`), roter Zähler `.st-count`. Nie Farbe allein, nie als Schmuck (Symbole der Bereiche auf der Startseite bleiben
  schwarz-weiß). Offene Punkte der Admin-Startseite: gold, überfällig oder Fehler rot (`urgent`, `.att-urgent`). Das weiße Logo wird im hellen Modus per Filter schwarz.
- Maße: `--radius 4px` (Pillen `--radius-pill`), `--min-touch 48px`, Abstände `--sp-1` bis `--sp-9`
  (4 bis 96 px), Schriftgrößen `--fs-xs` bis `--fs-display`. Listen mit Linien statt Kästen (`.row-list`,
  `.list-row`), kleine Löschknöpfe nur mit rotem Umriss.
- Icons als schlichte SVG-Linien (`ICON_PATHS` in `public/js/icons.js`, gemeinsam für Admin und Mitarbeiter), keine Emojis.
  Gemeinsame Hilfsfunktionen (`escHtml`, `attachmentLinks`, `logout` usw.) stehen in `public/js/shared.js`.
- Überschriften im HTML in normaler Schreibweise (Versalien macht das CSS), Texte aus Sicht der Nutzer, kurz und konkret.
- Nach Änderungen an Dateien in `public/` die Cache-Version `STATIC_CACHE` in `public/sw.js` erhöhen,
  sonst sehen Handys die alte Ansicht.

## Arbeiten im Repository

- **Anleitung immer aktuell halten:** Jede Änderung an der Mitarbeiteransicht (Mitarbeiter-Startseite, Belege
  scannen, Anmeldung, Einstellungen, für Mitarbeiter freigegebene Programme) aktualisiert im selben Branch auch die
  Anleitung `Anleitung Mitarbeiter/` (Text, Screenshots, Inhaltsverzeichnis) und legt die neue PDF ab. Bauanleitung
  und Skripte in `Anleitung Mitarbeiter/quelle/README.md`. Beim Serverstart ersetzt `modules/anleitung.js` die PDF
  in Dokumente › Anleitungen. Ohne Änderung an der Mitarbeiteransicht die PDF nicht neu bauen (sie würde sonst bei
  allen als „Neu“ erscheinen).

- Tests: `npm test` (node:test, `test/*.test.js`). `test/portal-helpers.js` startet das echte Portal mit
  eigener Datenbank. Neue Server-Funktionen bekommen einen Test, der vorher fehlschlägt.
- Oberflächen im Browser prüfen (Playwright ist installiert), am Handy (390 px) und am Desktop.
  Für Claude Code ist zusätzlich der Playwright-MCP-Server eingetragen (`.mcp.json`, Start über
  `scripts/playwright-mcp.js`, in der Cloud mit dem vorinstallierten Chromium).
- Neue Arbeit auf einem eigenen Branch, nie direkt auf `main`.
- Die Buchhaltung wird wie das Portal aus dem Branch `main` ihres Repositorys veröffentlicht.
