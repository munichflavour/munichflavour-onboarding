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

## Später auch für andere Firmen

Die App und der Eventplaner sollen später auch an andere Betriebe (mobile Bars, kleine Caterer) verkauft werden
können. Die App wird dafür noch nicht umgebaut, aber bei jeder neuen Funktion gilt:

- Keine neuen festen Munich-Flavour-Angaben im Code: Name, Logo, Adresse, Mailadressen, Preise, Steuersätze,
  Kategorien, Rentman-Adresse. Solche Werte kommen in die Einstellungen oder an eine zentrale Stelle.
- Eine Firma pro Installation mit eigener Datenbank. Der Code braucht keine Firmen-Kennung und rechnet nicht mit
  mehreren Firmen in einer Datenbank.
- Fremde Dienste (Rentman, Google Drive, Mail) werden über eine eigene Zwischenschicht angebunden, damit man sie
  austauschen oder abschalten kann.
- Gewohnheiten von Munich Flavour, die andere Betriebe anders handhaben (zum Beispiel Pauschalen, Schichtarten,
  Abschlusslisten), werden als Option gebaut und nicht fest eingebaut.
- Bestehende feste Stellen werden nur angepasst, wenn ohnehin an der Datei gearbeitet wird. Es gibt keinen großen
  Umbau auf Vorrat.
- Wenn eine Änderung den späteren Verkauf erschwert, spricht Claude das kurz an.
- Die Buchhaltung (eigenes Repository) gehört nicht dazu und bleibt auf Munich Flavour zugeschnitten.

## Aufbau

| Teil | Ort | Läuft als | Adresse |
|---|---|---|---|
| Portal (Login, Mitarbeiter, Admin, Dokumentansicht) | `server.js`, `public/`, `lib/` | Railway-Dienst „Portal“ | `/` |
| Catering-Kalkulator | `modules/catering/` | im Portal-Dienst | `/catering/`, `/api/catering/*` |
| Anfragen (Website-Formular, Rentman-Projekte) | `modules/anfragen/` | im Portal-Dienst, nur Admins mit Freigabe | `/anfragen/`, `/api/anfragen/*` |
| Eventabschluss (Abschlusslisten aus Rentman-Crew) | `modules/eventabschluss/` | im Portal-Dienst | `/eventabschluss.html?id=…`, `/api/eventabschluss/*`, `/api/admin/eventabschluss*` |
| Kartengenerator (Python) | `tools/cocktailkarte/` | eigener Railway-Dienst, nur intern erreichbar | `/karten/` (Proxy in `server.js`) |
| Buchhaltung | eigenes Repository `munichflavour/munichflavour-buchhaltung` | eigener Railway-Dienst, nur intern erreichbar | `/buchhaltung/` (Proxy `modules/buchhaltung/proxy.js`) |

- Datenbank: SQLite `db/onboarding.db` (better-sqlite3), Sitzungen in connect-sqlite3. In Tests setzt
  `PORTAL_DATA_DIR` einen eigenen Ordner.
- Rollen: `admin` und `employee`. Jede Person, die verwaltet, hat ein eigenes Admin-Konto; Admins legen weitere Admins an
  (`POST /api/admin/employees` mit `role`, Liste liefert `role` und `self`, Admins zuerst). Zurücksetzen und Löschen gelten
  für beide Rollen, aber nie für das eigene Konto (so bleibt immer ein Admin übrig); Programme und Überstunden nur für
  Mitarbeiter (`employeeOr404`, sonst `accountOr404`). `seed.js` legt `admin` nur an, wenn es kein Admin-Konto gibt
  (Tests `test/admin-konten*.test.js`). **Admin-Programme:** Der Inhaber (Entwickler-Admin) gibt anderen Admins einzeln
  `ADMIN_PROGRAMS` frei (anfragen, catering, karten, buchhaltung, finanzen, personal; Spalte `users.admin_programs`, JSON, NULL = alle
  außer `NUR_AUSDRUECKLICH` (personal: bei NULL nur, wenn `canManageAdmins`);
  `adminProgramsOf`, `adminMayUse`). Geprüft in `mayUseProgram` (Karten, Catering), in der Sperre vor `/anfragen` und im
  Buchhaltungs-Proxy (`adminMayUse`, Finanzen getrennt über `finanzenOnly`/`finanzenShared`; der Proxy schickt der App die
  Rolle in `x-buchhaltung-role`, `admin` nur mit Buchhaltung oder Finanzen, sonst `scanner`; Benutzernamen, die die Buchhaltung nicht annimmt (Umlaut, ß, Leerzeichen, Namensvetter in Groß/Klein), gehen als Ersatzname `<name>-u<Konto-Nr>` hinüber, `ersatzname` in `proxy.js`, gehört der schon einem anderen Konto, 403); `sendPushToAdmins(…, program)`
  schickt nur an Admins mit Freigabe. Admin-Konten verwaltet nur der Inhaber (`canManageAdmins`; ohne Inhaber-Konto jeder
  Admin). `/api/me` liefert `programs` und `manageAdmins`, die Liste `owner` nur an den, der Admins verwaltet
  (Tests `test/admin-programme*.test.js`). Mitarbeiter können einzelne Programme freigegeben bekommen
  (Tabelle `user_programs`, Schlüssel `karten` und `catering`, Funktion `mayUseProgram` in `server.js`).
  Die Freigabe wird bei jedem Aufruf geprüft. Kein Programm hat ein eigenes Passwort mehr; allein Anmeldung und Freigabe
  entscheiden (Test `test/programme-ohne-passwort.test.js`, Fehlversuchs-Begrenzung des Logins in `lib/limiter.js`).
- **Einladungslink mit Einrichtung:** „Neuer Zugang“ erzeugt `/passwort.html#<token>` und eine Nachricht, die die Einrichtung
  ankündigt (`openInviteModal` in `admin.js`). Nach dem Passwort führt eine Einladung (nicht das Zurücksetzen) auf `public/einrichten.html`
  + `js/einrichten.js`: je nach Gerät iPhone (in Safari öffnen, sonst „Link kopieren“; Teilen, Zum Home-Bildschirm), Android (Knopf
  „App installieren“ über `beforeinstallprompt`, sonst drei Punkte) oder Computer (am Handy öffnen), dann „In der App anmelden“ mit
  Benutzername (das iPhone teilt die Anmeldung nicht zwischen Safari und App) und Glocke. Die Seite braucht weder Token noch Anmeldung,
  in der installierten App geht sie zur Anmeldung. Bilder `assets/einrichten-iphone.jpg`, `assets/einrichten-android.jpg` (aus den
  Handy-Hinweisen der Anleitung). Test `test/einrichtung-ui.test.js`. Vorschau im Messenger (WhatsApp): `passwort.html` trägt
  Open-Graph-Angaben mit Bild `assets/einladung-vorschau.jpg` (1200 x 630); `server.js` liefert die Seite selbst aus und setzt für
  `__ORIGIN__` die absolute Adresse ein (Test `test/link-vorschau.test.js`). Messenger merken sich Vorschauen, alte Nachrichten zeigen weiter das Logo.
- `/zurueck` leitet aus den Programmen zurück: Admins nach `/admin.html#programme` (landet auf der
  Admin-Startseite), Mitarbeiter nach `/employee.html`.
- Admin-Bereich (`public/admin.html`, `public/js/admin.js`): keine Reiter. Die Startseite zeigt oben (ab 1100 px links) „Braucht deine
  Aufmerksamkeit“, darunter die Schnellaktionen und „Nächste 7 Tage“ (bestätigte, nicht abgesagte Events, die bis Ende des 7. Tages
  beginnen und noch nicht vorbei sind, aus `GET /api/admin/eventabschluss/woche`, `weekForAdmin` in `logic.js`; je Event eine aufklappbare
  Zeile mit Projektnummer, Status, Zeitraum, Kunde, Ort mit Anschrift (öffnet Google Maps), Team samt Zeiten und „ohne App-Konto“ sowie
  den Namen der gebuchten Getränkegruppen ohne Artikel und ohne Pauschalen wie „Auftragspauschale“; darüber in `#weekNext` „Als Nächstes“ für den
  ersten Tag mit einer noch nicht beendeten Schicht (`nextDayEvents`, `renderWeekNext`, Schichten je Event aus `shifts` von `weekForAdmin`):
  ein Event als große goldene Karte mit Projekt und Status, Ort, Team, Kunde, Getränke, Ende und „Route öffnen“, mehrere am selben Tag als
  einzelne goldene Kacheln (`.ea-next-group`, `.ea-next-tile`: Zeit von bis, Projekt und Kunde, Ort, Team, Getränke; im Dunkeln auf schwarzer
  Fläche, im Hellen direkt auf der Seite); mehrtägige Events mit „Tag X von N“, Zeiten und Team nur des Tages; Events aus der Karte fehlen in
  der Liste, Test `test/admin-start-farbe-ui.test.js`), danach (ab 1100 px rechts) drei Bereiche: „Events“ (Eventabschlüsse, dann Anfragen,
  Kartengenerator, Catering-Kalkulator, `#eventsList`), „Team“ (Mitarbeiter, Codes, Ankündigungen, Dokumente, `#teamList`; Personal hat keine eigene Kachel, `tile: false`) und
  „Controlling“ (Buchhaltung und Finanzen, `#controllingList`; ohne freigegebenes Programm
  ausgeblendet). Programme tragen dafür `group` in `PROGRAMS` (`renderPrograms`). „Zuletzt hochgeladen“ gibt es nicht mehr.
  Eventabschlüsse und die Team-Bereiche öffnen Unterseiten (`showTab`); auf jeder Unterseite steht oben rechts in der Kopfzeile „Start“
  (`#headStart`, statt „Abmelden“, das nur die Startseite zeigt: `#headLogout`), und die Zurück-Geste führt per Verlaufseintrag zur Startseite (Test in `test/admin-start-ui.test.js`). Die große Überschrift der Startseite (`#homeTitle`) zeigt, wie viel ansteht: „1 Sache wartet auf dich“, „N Dinge warten auf dich“, „Alles erledigt“ oder bei Ladefehlern ohne andere Punkte „Nicht alles geladen“ (Fehlerpunkte zählen nicht mit). Die Startseite zeigt offene Punkte (darunter „N Abschlusslisten offen“ in Gold für Events, die vorbei und noch nicht ausgefüllt sind, „N Abschlusslisten überfällig“ in Rot ab 1 Tag nach dem Event, und „N Personen aus Rentman ohne App-Konto“, „N Auslagen offen“ aus
  `/buchhaltung/api/auslagen/count`, führt zu `/buchhaltung/#auslagen`; „N Rechnungen überfällig“ bzw. „bald fällig“ aus `/buchhaltung/api/zu-bezahlen/count`, sobald eine Frist in 7 Tagen oder weniger abläuft, führt zu `/buchhaltung/#zu-bezahlen`; „N Belege zu prüfen“ aus `/buchhaltung/api/pruefen/count` (Prüfliste der Buchhaltung), führt zu `/buchhaltung/#pruefen`; antwortet die Buchhaltung nicht, steht dort „Buchhaltung gerade nicht erreichbar“, und „Alles erledigt“ erscheint nur, wenn alles geladen wurde), Schnellaktionen unter den Hinweisen (Belege scannen für alle Admins, auch ohne Freigabe Buchhaltung, und Ankündigung
  schreiben; Mitarbeiter legt man unter Team › Mitarbeiter an); alle Hinweise und Push-Mitteilungen aus einem Programm (Buchhaltung, Anfragen) bekommen nur Admins mit dessen Freigabe (`mayUse` in `admin.js`, `sendPushToAdmins(…, program)`, Test in `test/admin-programme-ui.test.js`), die Kachel „Anfragen“ (`/anfragen/`, Einrichtung in `docs/anfragen-einrichtung.md`) und Buchhaltung
  `/buchhaltung/` und Finanzen `/buchhaltung/finanzen` (dieselbe App).
- Mitarbeiter-Startseite (`public/employee.html`, `public/js/employee.js`): Oben ein Fotokopf (`#homeHead.home-hero`, Bild
  `assets/start-bar.jpg`, auch in `APP_SHELL` von `sw.js`; am Handy randlos, ab 800 px abgerundete Fläche mit Foto rechts), darin der Gruß „Servus, <Vorname>.“
  (`.page-hello-title`), darunter wie beim Admin, wie viel ansteht (`#homeStatus`: „1 Sache wartet auf dich“, „N Dinge warten auf dich“,
  „Alles erledigt“ oder bei Ladefehlern ohne offene Punkte „Nicht alles geladen“; `renderStatus`, `todoCounts`) und das Datum
  (Tests `test/mitarbeiter-start-ui.test.js`, `test/mitarbeiter-start-events-ui.test.js`). Dann die Karte „Neu in der App“ (`#newsCard`, erstes Element in `#annTop`, nur mit
  Ungesehenem, höchstens 3, neueste zuerst, zählt nicht zu `#homeStatus`; × merkt über `POST /api/me/neuigkeiten/gesehen` die größte
  gezeigte id in `users.news_seen_id`, gilt auf allen Geräten; Einträge in `lib/neuigkeiten.js`, `GET /api/me/neuigkeiten` nur für
  Mitarbeiter; Verlauf „Was ist neu in der App“ ganz unten in `#newsModal`; Tests `test/neuigkeiten-*.test.js`), dann „Zu erledigen“ (`#todoSection`, nur wenn
  etwas ansteht: Pflicht-Ankündigungen und ausfüllbare Abschlusslisten, schon vor dem geplanten Ende mit „geplantes Ende HH:MM“, gold, ab 1 Tag
  nach dem Event rot mit „überfällig“, `overdue` aus `eventsForUser`) und „Deine Events“ (eingeplante Events der nächsten 14 Tage, `eventsForUser` in `logic.js`, so weit liest der Abgleich auch Kunde, Ort und Getränke; das erste noch nicht beendete als goldene Karte „Als Nächstes“ in `#eaNext`, `eaNextCard`:
  Tag, große Startzeit, Name, Ort mit Anschrift, Funktion und Hinweis aus der Crew-Planung (wenn vorhanden), Team ohne die Person selbst (`self` aus `eventsForUser`, „Nur du“), Kunde, Getränke, Ende, „Route öffnen“ nur mit
  Anschrift und der Abschluss-Hinweis; die übrigen als aufklappbare Zeile `details.week-row`: deine Zeit,
  Funktion, Hinweis, Zeitraum des Events, Kunde, Ort mit Anschrift und Google Maps, Team mit Zeiten, Namen der gebuchten Getränkegruppen; ohne
  Projektnummer, Status und „ohne App-Konto“; Daten aus `eventInfo` in `logic.js`, gemeinsam mit `weekForAdmin`). Danach (`#restCol`)
  in einem Band in umgekehrter Fläche (`.home-band`: im Dunkeln creme, im Hellen schwarz, Test `test/mitarbeiter-start-farbe-ui.test.js`)
  Ankündigungen und Kacheln (Belege scannen, Überstunden mit aufklappbarem Verlauf), „Für dich freigeschaltete Programme“, Codes, Neues,
  Suche und Ablage. Ab 1100 px stehen „Zu erledigen“ und „Deine Events“ links (`#annTop`), der Rest rechts; ist links nichts
  (`layoutHome` blendet `#annTop` aus), Kacheln links und Dokumente rechts.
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
  Event-Tag (erste Einteilung an dem Tag, an dem die zuletzt endende Einteilung beginnt, `fillFrom` in `logic.js`), für Mitarbeiter
  ab dann unter „Zu erledigen“ (Events enden manchmal früher), für den Admin unter „Offen“ ebenfalls ab dann (bis zum Ende mit „läuft, Ende HH:MM“), auf der Admin-Startseite gezählt erst ab Ende (`isOpen`), überfällig 1 Tag nach Ende (Test `test/eventabschluss-offen-laufend.test.js`). Die erste Abgabe schließt die Liste für alle (409 für spätere);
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
  Drinkgruppen (Cocktails, Smoothies, Shakes, Matcha, Hot Drinks, Heißgetränke, Tee usw.) eine Gesamtzahl je Gruppe (Hot Drinks haben Mindest- und Höchstmenge, `MATERIAL_V` 3), Kaffee und alles mit
  „Pauschale“ im Namen (Gruppe, Block oder Artikel, `PAUSCHAL`) pauschal ohne Zählfeld; nichts erkannt ergibt die Standardfelder. Kunde und Ort: `sync.js` übernimmt die Verweise `customer`/`location` aus `/projects` (`ea_events.customer_id`/`location_id`, Migration 6)
  und liest für anstehende Events Name und Anschrift über `/contacts/:id` (`refreshContacts`, `normalizeContact`/`fetchContact` in
  `rentmanCrew.js`): in jedem Lauf (alle 15 Minuten), jeder Kontakt einmal je Lauf, Fehler lassen den alten Stand stehen.
  Gespeichertes Material trägt die Version `MATERIAL_V`; ältere wird einmal neu gelesen, auch wenn die Liste schon ausfüllbar ist. Jedes Zählfeld, die Zeiten und Besonderheiten sind Pflicht (0 erlaubt),
  sonst lässt sich die Liste nicht abschicken (Prüfung in `validateReport` und im Formular). „Sonstige Getränke“ (Getränk und Menge) gibt es immer, mit einer Zeile und „Weiteres Getränk hinzufügen“; das frühere Feld
  „Diverse Getränke“ steht nur noch in alten Listen. In der Auftragszeit stehen die Namen aus der Planung, die Zeiten sind
  leer. Rentman-Personen kann der Admin ausblenden (`ea_crew.ignored`, `PUT /api/admin/rentman-crew/:id/ignored`):
  kein Hinweis „ohne App-Konto“, kein Name in der Auftragszeit, solange die Person kein App-Konto hat (`crewList`). Zur
  Fehlersuche ohne Oberfläche: `GET /api/admin/eventabschluss/material` (erkannte Gruppen) und `/diagnose` (Rentman-Felder).
- **Verfügbarkeiten** (`modules/einsatz/`, nur für Admins; Verlauf im Entwurf `docs/superpowers/specs/2026-12-16-einsatz-verfuegbarkeit-design.md`):
  Die frühere Testphase „Einsätze in der App“ (Anfragen und Absagen für Mitarbeiter, Pushes zur Einteilung, Schreiben nach Rentman) ist
  entfernt, weil Rentman über die Schnittstelle keine Einplanung zulässt (Entscheidung des Inhabers 17.12.2026). Der Lauf alle 5 Minuten mit
  `RENTMAN_API` (`jobs.run` in `index.js`) liest nur die Einladungen der Arten Verfügbarkeit und Planungsentwurf (`ARTEN` in `invitations.js`;
  zurückgezogen erst, wenn sie in zwei Listen am Stück fehlen, eine leere Liste zählt nicht) in `ei_invitations`. Eigener Rentman-Zugang
  `rentman.js` nur lesend mit fester Pfadliste (`/invitations`, `/projectfunctions/{id}`, `/projects/{id}`). Kachel „Verfügbarkeiten“ fest
  nach den Eventabschlüssen für alle Admins (`#nav-verfuegbarkeiten` in `admin.html`), Unterseite `public/js/admin-einsatz.js`: je Projekt
  und Tag kann, kann nicht, offen und die Antworten je Person (`overview.js`; ältere Antworten aus der Testphase in `ei_answers` als
  „in der App (Testphase)“). Nur der Inhaber sieht „Rentman-Verbindung prüfen“ (`/api/admin/einsatz/diagnose`, nur Anzahlen). Keine Pushes,
  keine Hinweise auf der Startseite. Die Tabellen `ei_*` und alte Einträge `einsatz` in `user_programs` bleiben stehen (`programsOf` gibt nur
  Schlüssel aus `PROGRAMS` aus). Der Abgleich des Eventabschlusses liest Einteilungen weiter 90 Tage voraus, nur für die Crew sichtbare
  (Planungsentwurf mit `visible: false` zählt nirgends als eingeteilt, `normalizeRentman`), mit Funktion und Crew-Bemerkung
  (`ea_assignments`, Migration 7). Uhr und Rentman in Tests über `app.locals.einsatzNow`, `einsatzRentman`, `einsatzJobs`. Tests
  `test/einsatz-*.test.js`.
- **Personalakte** (`modules/personal/`, Entwurf `docs/superpowers/specs/2026-12-16-personalakte-design.md`, Plan
  `docs/superpowers/plans/2026-12-16-personalakte.md`): Tabellen `personal_profiles`, `personal_wages`, `personal_docs`,
  `personal_log`, `personal_push`, `personal_meta` und Spalten `users.is_new`/`users.left_at` (`schema.js`); Dateien nur in
  `db/uploads/personal/` (nie `uploadsDir`), abrufbar nur über die eigenen Routen. Admin-Routen `/api/admin/personal`
  (Liste, `/count`, `/:id`, `/:id/profile`, `/:id/wages[/:wid]`, `/:id/docs[/:did]`, `/:id/docs/:did/file`) mit
  `adminMayUse(…, 'personal')`; Mitarbeiter `/api/me/unterlagen` (GET, POST Upload, `/:did/file`), ohne Notizen
  und `werk_new`. **Angaben selbst ändern:** `PUT /api/me/angaben` nimmt nur Straße, PLZ, Ort, Telefon und E-Mail (`SELF_FIELDS`,
  `saveOwn` in `store.js`; E-Mail mit @, PLZ nur Ziffern), Bereich „Anschrift und Kontakt“ mit „Ändern“ in `unterlagen.js`. Bei echter
  Änderung Push „Angaben geändert“ an Admins mit Freigabe Personal, Verlauf „Angaben geändert (selbst)“ und Schild „Angaben geändert“
  (`personal_profiles.self_changed`/`self_changed_at`, Migration 4) in Liste (`akteChip`) und Akte (`#selfChange`), bis ein Admin
  „Gesehen“ drückt (`POST /api/admin/personal/:id/angaben-gesehen`); zählt nicht zu „Personalakten offen“. Test `test/personal-angaben-selbst.test.js`. **Führerschein** nur ja/nein (`personal_profiles.license_has`, Migration 2; ohne Angabe gilt eine eingetragene Klasse als ja)
  und Klassen; kein Ablauf, keine Prüfung, keine Erinnerung und keine neue Kopie als Dokument (`UPLOAD_KINDS` ohne `fuehrerschein`, alte
  Kopien bleiben sichtbar; `license_valid_until`/`license_checked_at` bleiben ungenutzt in der Tabelle und werden nicht ausgegeben). Fristen und Hinweise in `rules.js` (`hintsFor`, `MINDESTLOHN`; Personalfragebogen, Beschäftigungsart und Stundenlohn (`art_fehlt`, `lohn_fehlt`, ein erst später geltender Lohn zählt) nur für Admins; Hygienebelehrung
  fehlt nur bei `is_new`, erneuern nach 2 Jahren; Immatrikulation für neue Werkstudenten; Mindestlohn), Push-Erinnerungen in `reminders.js` alle 6 Stunden, je Frist einmal
  (`personal_push`, nur bei Zustellung gemerkt). Seiten: Admin ohne eigene Kachel: die Mitarbeiterliste (`renderEmployees`,
  `akteChip` in `admin.js`) zeigt mit Freigabe Stundenlohn, Führerschein (ja mit Klassen, nein, keine Angabe), Personalakte (vollständig oder jeder
  fehlende Punkt als eigenes Schild) und Anmeldung mit Benachrichtigungen (`.emp-with-akte`, Tabelle erst ab 1100 px; die Liste zeigt erst die Gruppe
  „Mitarbeiter (N)“, darunter „Admins (N)“, `.emp-group-title`, Gruppen ohne Treffer fallen weg; am Handy Suchfeld ganz breit und die Schilder der Akte
  unter ihrer Beschriftung, Test `test/mitarbeiter-liste-mobil-ui.test.js`); Überstunden und Programme
  stehen dann in der Akte (Bereiche „Programme“ und „Überstunden“ in `personal.js` über die bestehenden Routen `/api/admin/employees/:id/programs`
  und `/overtime`, die Akte liefert `programs` und `overtime`), das Fenster „Bearbeiten“ zeigt für Mitarbeiter keine Programme. Ohne Freigabe bleibt
  die Liste wie zuvor (Überstunden mit Uhr-Knopf, Programme, Anmeldung). Notfallkontakt gibt es nicht mehr (Migration 3 löscht Daten und Spalten).
  Suche und „Nur mit Hinweisen“, ein Tipp auf die Zeile (`.emp-row-akte`, Name als Link) öffnet die Akte
  `public/personal.html#<id>` + `js/personal.js` („‹ Mitarbeiter“ zurück, ohne `#<id>` zur Liste); `/admin.html#mitarbeiter[=hinweise]`
  springt in die Liste. Am Handy (unter 1100 px) hat die Akte eine Sprungleiste `#paJump` (Angaben, Programme, Lohn, Überstunden, Führerschein,
  Dokumente; bleibt unter der Kopfzeile stehen, ändert nicht `#<id>`), oben „Anrufen“ und „E-Mail schreiben“ (`#paContact`, nur mit Angabe),
  Telefon und E-Mail in voller Breite und Dokumente mit Knöpfen unter dem Namen (Test `test/personal-akte-mobil-ui.test.js`). Mitarbeiter: `public/unterlagen.html` +
  `js/unterlagen.js` (Kachel „Meine Unterlagen“, Punkte auch unter „Zu erledigen“ in `#personalTodo`), Dateiwahl als
  deutscher Knopf `.file-pick`. Admin-Startseite „N Personalakten offen“ aus `/api/admin/personal/count` öffnet die gefilterte Liste.
  Mitarbeiter anlegen verlangt „Neu im Team“ oder „Schon länger dabei“. **Ausgeschieden statt Löschen:**
  `POST /api/admin/employees/:id/leave` (Datum nicht in der Zukunft, meldet ab, Login 403; die Rentman-Zuordnung
  bleibt, Ehemalige gelten nur für kommende Einsätze als ohne App-Konto und zählen bei Ankündigungen nicht) und `/reactivate`;
  endgültig löschen erst danach und nur der Inhaber (samt Akte). Uhr und Push in Tests über `app.locals.personalNow`,
  `personalPush`, `personalReminders`. Tests `test/personal-*.test.js`. Railway-Volume-Sicherung einschalten (README).
- **Stundenerfassung** (`modules/stunden/`, Entwurf `docs/superpowers/specs/2026-12-17-stundenerfassung-design.md`, Plan
  `docs/superpowers/plans/2026-12-17-stundenerfassung.md`): Tabellen `st_entries`, `st_dismissed`, `st_months`, `st_month_rows`, `st_konto`,
  `st_push`, `st_log` (`st_meta` für die Version). **Schalter** `stunden_aktiv` (`settings`, `'1'`/`'0'`, Standard aus) und Vorab-Testkonten
  `stunden_test_users` (JSON-Liste von Konto-ids), beides nur der Inhaber (`PUT /api/admin/stunden/schalter`, `/testkonten`). Mitarbeiter
  sehen es nur, wenn Rolle `employee`, nicht ausgeschieden und Schalter an oder Testkonto (`/api/me` Feld `stunden`, sonst alle `/api/me/stunden*`
  404 und keine Push). Admin-Seite: Schalter an → Freigabe `personal`, aus → nur Inhaber. Admins erfassen keine Stunden. Seiten
  `stunden.html` (`js/stunden.js`, Kachel `#stundenTile`, unter „Zu erledigen“ „N Stunden eintragen“) und `stunden-admin.html`
  (`js/stunden-admin.js`, Kachel `#nav-stunden` in Team, Startpunkt „Stunden <Monat> freigeben“). **Regeln** (`rules.js`, `DEFAULT_REGELN`,
  überschreibbar über `settings` `stunden_regeln`): Minijob-Grenze in Cent nach Datum (60300 ab 2026, 63300 ab 2027) geteilt durch den
  Stundenlohn, auf 15 Minuten abgerundet; Werkstudent 4800 min. Modi: `fest` (Vollzeit/Teilzeit, nur erfassen), `aushilfe` (auszahlen = gearbeitet,
  kein Konto), `konto` (Minijob/Werkstudent), `fehlt` (keine Art oder Minijob ohne Lohn, sperrt die Freigabe). Gesetzliche Pause über 360 min
  30, über 540 min 45, je Eintrag immer abgezogen (Server in `parse`, Formulare zeigen „mit N min gesetzlicher Pause“; mehr Pause bleibt stehen). Markierungen nur für Admins: Tag über 600 min, Pause zu kurz (nur noch bei mehreren Einträgen am Tag), Ruhezeit unter 660 min, kürzer als vor Ort (Beginn bis Ende mit Pause
  gegen die Zeit vor Ort), fehlt (Einteilung 7 Tage nach Ende ohne Eintrag). Zeiten: Tag des Beginns, Berliner Zeit, gespeichert als ISO UTC.
  Einträge einer Person dürfen sich zeitlich nicht überschneiden (400 „Überschneidet sich mit einem anderen Eintrag.“, Mitarbeiter und
  Admin). **Eingesprungen:** Event-Einträge gehen auch ohne Einteilung, wenn das Event bestätigt, nicht abgesagt und in Rentman ist und der Tag
  zwischen erstem und letztem Event-Tag liegt (Ende um Mitternacht zählt zum Vortag; `pickableEvent` in `store.js`, sonst 400). Mitarbeiter
  wählen sie unter „Weitere Events (eingesprungen)“ (`events` in `GET /api/me/stunden`, `eventsFor`: schon begonnen, Ende in den letzten
  31 Tagen, ohne eigene offene Einteilung), Admins beim Nachtragen aus den Events des Monats (`events` der Personenansicht, `eventsInMonth`).
  Der Admin sieht solche Einträge mit der Markierung „nicht eingeteilt“ (`eingesprungen`). **Boden** bei Schalter an (nicht für Testkonten): „Noch eintragen“ und „fehlt“ erst für Einteilungen ab dem Ersten des Monats von
  `live_since` (`st_meta`), Erinnerungen erst ab dem Tag `live_since`. **Freigabe** je Monat nur in
  Reihenfolge und einmal (sonst 409, Grund als `blockReason` in der Monatsantwort); die Seite schickt die gesehenen Stunden mit (`seen`,
  geändert: 409 ohne Buchung). Sie bucht Mehr- und Fehlstunden in `overtime_balances` mit Vermerk in `overtime_history`, Rücknahme
  bucht zurück. Ein echt freigegebener Monat bleibt auch nach dem Ausschalten gesperrt. **Verlauf** (`st_log`, Migration 2 mit `by_id` und
  `detail`): Änderungen der Admins je Person und Monat in der aufgeklappten Zeile und als „Vermerke“ im PDF. **Probe** (Schalter aus) rechnet nur in `st_*` (`probe = 1`), ohne `overtime_balances` und ohne Push; live nach dem Einschalten.
  Handänderung am Überstundenkonto wird als `st_konto` `hand` gemerkt. Löschen eines Mitarbeiters ist 2 Jahre nach dem letzten Eintrag
  ab dem Startmonat (`live_since`) gesperrt (`keepUntil`; Probedaten davor zählen nicht, nie eingeschaltet: keine Sperre). Der Status nennt dem Inhaber die
  Zahl der Probe-Freigaben (`probeMonths`), die das Einschalten löscht. Erinnerung `reminders.js` um 10:00 am Tag nach dem Ende der Einteilung, bis 7 Tage danach. `GET /api/admin/stunden/summen`
  und `/pdf` (`pdf.js`). Tests: Uhr `app.locals.stundenNow` (ms), Push `app.locals.stundenPush(userId, title, body, url)`; Dateien
  `test/stunden-*.test.js`. Anleitung und Neuigkeiten (`lib/neuigkeiten.js`) kommen erst beim Einschalten, nicht vorher.
  **Abrechnung ohne Mitarbeiter** (Entwurf `docs/superpowers/specs/2026-12-18-stunden-rentman-import-design.md`): Einstellung
  `stunden_abrechnung` (nur Inhaber, `PUT /api/admin/stunden/abrechnung`, Status `abrechnung`). `live()` in `store.js` = Schalter an oder
  Abrechnung: echt statt Probe, Startmonat `live_since`, Startbuchung des Kontos, Admin-Seite für Freigabe Personal. Mitarbeiter
  (`visibleTo`) und Erinnerungen hängen weiter nur am Schalter. Gedacht für Dezember 2026: Mitarbeiter tragen noch in Rentman ein, der
  Schalter für alle kommt am 1. Januar (`live_since` bleibt). Für Mitarbeiter gilt der Tag des ersten Einschaltens (`st_meta` `staff_since`,
  `staffBefore`): Monate davor fordern nichts nach, erinnern nicht und sind für sie nur lesbar (409 „<Monat> rechnet die Verwaltung ab.“,
  Feld `office`); „fehlt“ für Admins zählt weiter ab dem Startmonat. Testkonten sehen bei Abrechnung ohne Schalter nichts, Push zur Freigabe
  geht nur an Personen, die die Stunden sehen. Die Aufbewahrung zählt ab dem Ersten des Startmonats. **Aus Rentman übernehmen** (`POST /api/admin/stunden/rentman`, nur bei
  `live()` und nicht freigegebenem Monat): liest über `modules/stunden/rentman.js` (nur `GET /timeregistration` und `/leavetypes`, Typ „G“
  ist Arbeit) und legt in `rentmanImport.js` Einträge an: Person über `users.rentman_crew_id`, gesetzliche Pause, Event aus der Einteilung
  mit größter Überschneidung, sonst aus dem Rentman-Kommentar (Wörter aus Event-, Kunden- oder Ortsname an dem Tag), sonst Sonstiges; der
  Kommentar steht in `label` (bei Events als zweite Zeile). Mehrfach ausführbar über `st_import` (Migration 4: Prüfsumme und Inhalt des
  App-Eintrags): erst lesen, dann in Rentman Gelöschtes entfernen, dann anpassen und anlegen (Überschneidungen ein zweites Mal versucht);
  in Rentman geändert wird angepasst, in der App Geändertes bleibt (auch der Kommentar beim Speichern eines Event-Eintrags). Ohne Art
  „Gearbeitet“ 502, ohne jede Arbeitszeit bei schon Übernommenem 409 (nichts geändert), Monate vor dem Startmonat 409. Verlauf „Aus Rentman übernommen“.
  Tests `test/stunden-abrechnung.test.js`, `test/stunden-rentman-import.test.js`, `test/stunden-rentman-ui.test.js`, Rentman in Tests über
  `app.locals.stundenRentman` (`fetchTimes`, `fetchWorkTypes`).
- **Anfragen** (`modules/anfragen/`): Die Adressfelder des Website-Formulars sind die Kundenadresse (ein neuer Kunde bekommt
  sie immer, `kunde.neu.adresse`), das freiwillige Freitextfeld „Veranstaltungsort“ ist der Ort; leer oder „gleich wie
  Adresse“ und Ähnliches heißt an der Kundenadresse (`eventLocation`, `sameAsAddress`, `parseLocationText` in `parse.js`,
  Vorschlag in `ortVorschlag` der Oberfläche, Einzelheiten in `docs/anfragen-einrichtung.md`).
  Bei Privatkunden wird der Auftraggeber automatisch Kontaktperson am Projekt (neuer Kunde: aus seinen Angaben; vorhandener
  Kunde: passende Person vorgewählt, sonst neu aus der Anfrage; `apVorschlag`, `body` in `web/anfragen.js`).
  Die Liste folgt dem Stil der Admin-Startseite ohne Fotokopf: `.page-head` mit „Diese Woche: N Anfragen“ (`#woche`) und großem Titel
  `#anfTitel` („N neue Anfragen“ aus `offen` der Liste, neu und in Arbeit, sonst „Alles erledigt“), Schnellaktion `#handBtn.anf-quick`
  mit goldenem Plus, Reiter Neu/Erledigt und Zeilen mit Statusleiste, Symbol im Kreis und Schild (`ROW_ST`, `stChip`: gold neu oder in Arbeit,
  grün in Rentman angelegt, grau abgelehnt). Test in `test/anfragen-ui.test.js`.
  **Rückrufe:** Das Netlify-Formular `rueckruf` (`ANFRAGEN_RUECKRUF_FORM_NAME`; Felder Name, Telefon, Grund, Notiz, Seite, Sprache;
  `grund`/`notiz`/`seite` in `normalize`) wird als Zeile mit `art = 'rueckruf'` gespeichert (Migration 3 baut die Tabelle neu:
  Spalte `art`, Status `zurueckgerufen`). Push „Rückruf erbeten“ (Name · Grund), Liste mit Telefon-Symbol und Schild „Rückruf“, Detail
  mit `#rmRueckruf` („Anrufen“, „Zurückgerufen“ über `POST /api/anfragen/:id/zurueckgerufen`, nur offene Rückrufe), darunter weiter
  „In Rentman anlegen“; zurückgerufen steht grün unter Erledigt, `/oeffnen` holt abgelehnte und zurückgerufene zurück. Test
  `test/anfragen-rueckruf.test.js`.
- **Inhaber** = Admin, dessen Benutzername in `PORTAL_ENTWICKLER` steht (`isDeveloper` in `lib/inhaber.js`, die Rolle bleibt
  `admin`): sieht alle Programme, verwaltet Admin-Konten, bekommt die Rechnungs-Meldungen des Eventabschlusses.
- **Rentman-Ablösung:** Der erste Nachbau im Portal (`modules/betrieb/`, Kachel „Projekte (Test)“, `/betrieb/`) ist entfernt
  (Test `test/ohne-projekte-test.test.js`). Rentman wird durch das eigenständige Programm **Eventplaner** abgelöst
  (klickbare Demo als eigenes Projekt `eventplaner-demo`, Design in `DESIGN.md` Teil C). Die Tabellen `bt_*` des alten Nachbaus und die
  Spalte `users.is_test` löscht `lib/altlasten.js` beim Start (Test `test/altlasten-betrieb.test.js`). Entwürfe und Pläne unter
  `docs/superpowers/` mit „betrieb“ im Namen sind nur noch Verlauf.
- Push-Benachrichtigungen über web-push (VAPID-Schlüssel in der Datenbank). Erzwingen lässt sich Push nicht (das Handy
  fragt jede Person selbst). Mitarbeiter sehen auf der Startseite `#pushHint`, bis Push an ist, ohne Wegtippen
  (`showPushHint`, `PUSH_HINT_TEXT` in `employee.js`): aus mit „Einschalten“, blockiert mit Weg über die Einstellungen des Handys,
  iPhone im Browser (kein `PushManager`) mit „Zum Home-Bildschirm“, sonst „Dieser Browser kann keine Benachrichtigungen“.
  **Glocke beim Laden** (`syncPushOnLoad` in `shared.js`, Mitarbeiter in `initPush`, Admin in `initOwnPush` schon beim Laden): Das iPhone
  verliert das Abo nach einem Update des Hintergrund-Skripts manchmal (WebKit-Fehler 273063, jede neue `STATIC_CACHE` ist so ein Update);
  bei erteilter Erlaubnis legt die App es still neu an. Scheitert nur das Speichern beim Server (5xx, kein Netz), bleibt die Glocke an.
  Selbst ausschalten und Abmelden setzen im Gerät den Merker `mf_push_aus` (localStorage), dann bleibt sie aus, bis jemand sie
  einschaltet (Test `test/push-nach-update-ui.test.js`).
  `GET /api/admin/employees` liefert `push` (Abo vorhanden); die Mitarbeiterliste zeigt unter der Anmeldung „Benachrichtigungen an/aus“
  und „Noch nie angemeldet“; die Admin-Startseite zeigt dazu bewusst keinen Hinweis (Test `test/push-pflicht.test.js`). „Neue Auslage“ an Admins:
  `modules/buchhaltung/auslagenPush.js` fragt alle 3 Minuten `/internal/auslagen-neu` der Buchhaltung ab
  (Benutzer `portal-system`); der Proxy sperrt `/internal` für alle Besucher.
  `modules/buchhaltung/postfachPush.js` fragt alle 5 Minuten `/internal/postfach` ab und sendet „Postfach-Abruf gestört“ an die Admins
  mit Freigabe Buchhaltung, einmal je Beginn der Störung (gemerkt in `settings` unter `buchhaltung_postfach_gemeldet`); der Grund aus
  der Buchhaltung kommt nie in Mitteilung oder Log. Die Admin-Startseite zeigt aus `/buchhaltung/api/postfach/count` (nur mit Freigabe
  Buchhaltung, nur wenn eingerichtet) „Postfach-Abruf gestört“, „Postfach-Schlüssel läuft am TT.MM.JJJJ ab“ bzw. „ist abgelaufen“
  und „N Mails ohne Anhang“, alle mit Ziel `/buchhaltung/#postfach`.

## Design

- **Hell und Dunkel:** Jede Person wählt in der Kopfzeile unter „Darstellung“ Dunkel (Standard), Hell oder
  Automatisch (wie am Gerät). Gespeichert im Konto (`users.theme`, `PUT /api/me/theme`) und im Cookie
  `mf_theme`. `public/js/theme.js` steht in jeder Seite im `<head>` vor dem Stylesheet und setzt
  `data-theme="light|dark"` am `<html>`, damit nichts aufblitzt. Den Schalter baut `public/js/theme-menu.js`
  (bringt sein Aussehen selbst mit) in **jede** Kopfzeile: Portal, Anfragen, Catering,
  Dokumentansicht, Kartengenerator und Buchhaltung (dort vom Buchhaltungs-Server im Portal-Betrieb eingefügt).
  Catering, Kartengenerator (`html.portal-light`) und Buchhaltung lesen dasselbe Cookie. PDFs bleiben unverändert.
- **Kopfzeile der Programme:** Logo, Titel, eigene Knöpfe, dann „Darstellung“ und ganz rechts immer
  `<a href="/zurueck" class="logout-btn portal-back">` mit Pfeil und „Start“ (Vorleseprogramme „Zur Startseite“, am Handy mit Text;
  Tests `test/kopfzeile-ui.test.js`, `test/zum-portal.test.js`). Einheitlich überall: Die Startseiten zeigen dort „Abmelden“, jede andere
  Seite „Start“ (Programme, Admin-Unterseiten, Personalakte, Unterlagen, Abschlussliste; in der Abschlussliste führt „Start“ Admins zur
  Admin-Startseite, Mitarbeiter zu ihrer Startseite, darunter für Admins `.ea-crumb` „‹ Eventabschlüsse“ zur Liste; Test
  `test/kopf-start-ui.test.js`). „Zum Portal“ gibt es nicht mehr. Rücksprünge innerhalb einer Seite heißen nach ihrem Ziel („‹ Mitarbeiter“,
  in der Buchhaltung „‹ Übersicht“), die Dokumentansicht behält „Zurück“.
- **Große Bildschirme:** ab 1100 px ist `main` 1180 px breit (ab 1700 px 1440 px), Admin-Start, Ankündigungen,
  Codes und die Mitarbeiter-Startseite stehen zweispaltig (Abschnitt am Ende von `public/css/style.css`).
- **Designsprache „Bar-Karte“** (angelehnt an www.munichflavour.de, Einzelheiten in `DESIGN.md` Teil B; für den
  Eventplaner gilt der dichtere Arbeitsmodus in Teil C): Schwarz-Weiß
  mit Gold `#f3bc66` als einzigem Akzent, viel Weißraum, große Überschriften in Versalien. Schriften liegen selbst
  gehostet in `public/fonts/` (Archivo für alles, Space Mono für Feldbeschriftungen, Daten und Metazeilen,
  Instrument Serif kursiv nur für die Begrüßung „Servus, <Vorname>.“). Startseiten haben oben `.page-head` mit
  `.page-hello`, `.page-title` und `.page-meta`. Die Mitarbeiter-Startseite hat mehr Leben ohne neue Farben: Fotokopf mit
  weißer Schrift (`--hero-ink`, `--hero-meta`, Verlauf aus `--hero-shade`), Band in umgekehrter Fläche (`.home-band` setzt die
  Variablen des anderen Modus) und die Karte „Als Nächstes“ in Gold (`--accent`, Schrift und Knopf `--on-accent`). Die Admin-Startseite nutzt Fotokopf (`.page-head.home-hero`) und
  Symbole der Schnellaktionen in goldenen Kreisen, aber kein Band: Events, Team und Controlling (zweite `.home-col`) stehen in der
  Fläche der gewählten Ansicht, im Dunkeln dunkel, im Hellen hell (Test `test/admin-start-farbe-ui.test.js`).
- Farben nur über Variablen in `public/css/style.css`, keine festen Farbwerte in Seiten. Dunkel: `--bg #0d0d0d`,
  `--surface #161615`, `--surface-2 #21201e`, Linien `--border-strong #7a766f`. Hell (`:root[data-theme="light"]`):
  `--bg #f2f1ee`, `--surface #fff`, `--surface-2 #e6e4df`. `--white` und `--black` bedeuten Vordergrund und
  Hintergrund und tauschen im hellen Modus (Hauptknöpfe sind also im Dunkeln weiß, im Hellen schwarz). Für Text auf
  farbigem Grund `--on-color`, auf Gold `--on-accent`. Gold ist im Hellen nie Schrift auf hellem Grund (auf schwarzem Knopf wie „Route öffnen“ ja): dort `--accent-text`
  (dunkles Gold) und Flächen `--accent-soft`. **Statusfarben** nur wo Handlungsbedarf besteht oder etwas erledigt ist
  (`--st-open` rot: fehlt oder überfällig, `--st-todo` gold: zu tun, `--st-done` grün: erledigt, `--st-none` grau: ohne Vorgang,
  je mit `-soft`, eigene Stufen für Hell): Leiste links (`.st-row-*`), Schild mit Symbol und Text (`statusChip(kind, text)` in
  `shared.js`, `.st-chip`), roter Zähler `.st-count`. Nie Farbe allein, nie als Schmuck (Symbole der Bereiche auf der Startseite bleiben
  schwarz-weiß). Offene Punkte der Admin-Startseite: gold, überfällig oder Fehler rot (`urgent`, `.att-urgent`). Das weiße Logo wird im hellen Modus per Filter schwarz.
- **Runterziehen zum Aktualisieren** (`public/js/pull-refresh.js`, nach `shared.js` in Mitarbeiter-, Admin-, Unterlagen-, Personal- und
  Abschlusslisten-Seite): nur in der installierten App (`display-mode: standalone` oder `navigator.standalone`), in Safari bleibt das
  eingebaute Ziehen. Ganz oben ziehen zeigt den goldenen Kreis `.ptr`, Loslassen ab der Schwelle lädt die ganze Seite neu. Gesperrt bei
  offenem Fenster (`.modal-overlay`, `[role="dialog"]`) und Fokus in einem Feld; geänderte Textfelder außerhalb von Fenstern fragen vorher
  nach (`data-pull-entwurf` am `<body>` schaltet das ab, die Abschlussliste sichert selbst). Test `test/pull-refresh-ui.test.js`.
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

- **Neu in der App:** Jede Änderung an der Mitarbeiteransicht, die Mitarbeiter bemerken sollen, bekommt einen Eintrag in
  `lib/neuigkeiten.js` (nächsthöhere id, Datum der Veröffentlichung, kurz und aus Sicht der Mitarbeiter). Den Text vor dem
  Veröffentlichen dem Inhaber im Chat zum Lesen zeigen, auch bei kleinen Änderungen, die sonst sofort veröffentlicht werden.

- Tests: `npm test` (node:test, `test/*.test.js`). `test/portal-helpers.js` startet das echte Portal mit
  eigener Datenbank. Neue Server-Funktionen bekommen einen Test, der vorher fehlschlägt.
- Oberflächen im Browser prüfen (Playwright ist installiert), am Handy (390 px) und am Desktop.
  Für Claude Code ist zusätzlich der Playwright-MCP-Server eingetragen (`.mcp.json`, Start über
  `scripts/playwright-mcp.js`, in der Cloud mit dem vorinstallierten Chromium).
- Neue Arbeit auf einem eigenen Branch, nie direkt auf `main`.
- Die Buchhaltung wird wie das Portal aus dem Branch `main` ihres Repositorys veröffentlicht.
