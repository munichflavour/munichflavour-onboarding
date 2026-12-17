# Einsätze in der App, Teil 1: Verfügbarkeitsanfragen, Einteilung, Event-Infos

Stand 16.12.2026. Entwurf für den Inhaber.

> **Entscheidung 17.12.2026 (Inhaber): Die Mitarbeiter-Seite ist wieder entfernt.** Rentman lässt über die Schnittstelle
> keine Einplanung zu (kein Schreiben von `/projectcrew`, kein Beantworten von Einladungen). Eine Zusage aus der App stand
> in Rentman nur als Verfügbarkeit, die Einladung selbst blieb unbeantwortet; so lässt sich nicht planen. Geblieben ist:
> die Admin-Übersicht „Verfügbarkeiten“ (liest Anfragen aus Rentman, schreibt nichts), „Rentman-Verbindung prüfen“ für
> den Inhaber (nur lesen) und für **alle** Mitarbeiter „Deine Events“ über 14 Tage mit Funktion und Hinweis.
> Weggefallen: Anfragen und Absagen in der App, Pushes zur Einteilung, Schreiben nach Rentman, das Programm
> „Einsätze in der App (Test)“. Die Tabellen `ei_*` bleiben mit ihren Daten stehen. Der Rest dieses Entwurfs ist Verlauf.

## 1. Warum

Die Mitarbeiter nutzen heute die Rentman-App für drei Dinge: Verfügbarkeitsanfragen beantworten, als Eingeteilte die
Infos zum Event sehen und ihre Arbeitszeit erfassen. Das soll alles in die Munich-Flavour-App, damit die Mitarbeiter nur
noch eine App brauchen. Die **Personalplanung bleibt in Rentman** (Entscheidung des Inhabers): Das Büro fragt dort
Verfügbarkeiten an und teilt dort ein.

Dieser Entwurf ist **Teil 1** (Anfragen, Einteilung, Event-Infos). **Teil 2** (Stundenerfassung, komplett in der App,
nichts mehr in Rentman) bekommt einen eigenen Entwurf.

Abgrenzung zum Eventplaner: Der Eventplaner löst Rentman später ganz ab. Dieser Teil wird so gebaut, dass alles, was
Mitarbeiter sehen, bleibt und nur die Quelle (heute Rentman) austauschbar ist. Die Mitarbeiter ziehen damit nur einmal
um; der spätere Stichtag betrifft nur noch das Büro.

## 2. So arbeitet das Büro heute (Inhaber)

Erst wird für ein Projekt die **Verfügbarkeit angefragt** (Einladung der Art „Verfügbarkeit“), dann schaut das Büro, wer
wann Zeit hat, und **teilt danach** die Leute zu den Jobs ein. Reservierungen oder Einladungen, die mit „Ja“ direkt
einteilen, werden nicht genutzt.

**Nachtrag 17.12.2026 (Inhaber):** Das Büro schickt statt Verfügbarkeitsanfragen meist **Planungsentwürfe** (Einladung der
Art `draft_planning`: Rentman plant bei „Ja“ unsichtbar auf die Funktion ein, das Büro wählt danach aus und plant fest).
Die App liest beide Arten gleich. Da Rentman Einteilungen über die Schnittstelle nicht schreiben lässt, trägt die App auch
beim Planungsentwurf nur verfügbar oder nicht verfügbar ein; Testpersonen plant das Büro nach der Zusage selbst ein.
Als eingeteilt zählt in der ganzen App nur noch, was für die Crew sichtbar ist (`visible` in `/projectcrew`): ein
unsichtbarer Planungsentwurf erscheint weder bei den Events noch in Abschlusslisten und löst keine Mitteilung aus.

## 3. Was die Rentman-Schnittstelle erlaubt (geprüft am 16.12.2026, Doku Version 1.23.0)

| Bedarf | Rentman | Folge |
|---|---|---|
| Einladungen lesen | `GET /invitations` (Art, `accepted`, `responded_timestamp`, `start`, `end`, `function`, `projectcrew`, `crewmember`, `remark`, `expiration_date`), Recht `v1project_crew:read` | geht |
| Einladung beantworten | **nur lesen**, kein Schreibzugang | geht nicht direkt |
| Verfügbarkeit eintragen | `POST /crew/{id}/crewavailability` (`start`, `end`, `status` B = verfügbar, N = nicht verfügbar, `remark`), `PUT`/`DELETE /crewavailability/{id}`, Recht `v1crew:write` | geht |
| Einteilung lesen | `GET /projectcrew` (Funktion, Zeiten, `remark` für die Crew, `transport`, `visible`), heute schon im Abgleich | geht |
| Einteilung schreiben | nur lesen | nicht nötig, das Büro teilt in Rentman ein |

Ein „Ja“ auf eine Verfügbarkeits-Einladung bewirkt in Rentman, dass die Person für den Zeitraum als verfügbar gilt.
Genau das trägt die App ein. **Umweg:** Die App beantwortet die Einladung nicht, sondern schreibt die Verfügbarkeit in den
Personalplaner.

Folgen des Umwegs, vom Inhaber angenommen:
- Die Einladung bleibt in Rentman „nicht beantwortet“ und läuft erst zur Frist ab (sonst nach 30 Tagen), nicht wenn
  genug Leute zugesagt haben.
- Beim Senden in Rentman **keine Erinnerung** setzen, sonst erinnert Rentman weiter per E-Mail oder Rentman-App.
- Ob Rentman die Einladung zusätzlich per E-Mail schickt, hängt an Rentman. Wer die Rentman-App gelöscht hat, bekommt dort
  keine Mitteilung mehr; die E-Mail bleibt, bis geklärt ist, ob sie sich abschalten lässt (Prüfung in Schritt 0).

## 3a. Wege, die erwogen wurden

| Weg | Vorteil | Nachteil | Entscheidung |
|---|---|---|---|
| Jetzt bauen, Rentman als austauschbare Quelle | Mitarbeiter haben bald eine App; Eventplaner übernimmt später nur die Quelle | Umweg über Verfügbarkeit (Abschnitt 3) | **gewählt** (Inhaber: „Ok wir können das bauen“) |
| Warten, bis der Eventplaner fertig ist | kein Umweg | Rentman-App bleibt noch lange, Eventplaner wird größer und später fertig | verworfen |
| Nur Infos in der App, Anfragen weiter in der Rentman-App | kein Schreiben nach Rentman | Ziel „eine App“ nicht erreicht | verworfen |

## 4. Ziele, Nicht-Ziele, darf nicht passieren

**Ziele**
- Mitarbeiter bekommen Verfügbarkeitsanfragen per Push und beantworten sie in der App mit „Ich kann“ oder „Ich kann
  nicht“, auf Wunsch mit kurzer Notiz. Die Antwort steht danach im Rentman-Personalplaner.
- Mitarbeiter bekommen einen Push, wenn sie eingeteilt, umgeplant oder ausgetragen werden.
- „Deine Events“ zeigt alle Einsätze der nächsten 3 Monate (nicht nur 7 Tage) mit Funktion und Bemerkung für die Crew.
- Bei mehrtägigen Anfragen antwortet man je Tag (Inhaber: „Je Tag antworten“).
- Eingeteilte Mitarbeiter können einen Einsatz mit Grund absagen; ein Admin bestätigt oder lehnt ab, danach plant das
  Büro neu (Abschnitt 6a).
- Das Büro sieht in der App je Anfrage, wer kann, wer nicht und wer noch nicht geantwortet hat (auch Antworten, die
  jemand noch in Rentman gegeben hat).
- **Erst ein Test mit einer Person:** Alles Neue sieht nur, wer freigeschaltet ist. Alle anderen merken nichts.

**Nicht-Ziele (Teil 1)**
- Stundenerfassung (Teil 2).
- Einteilen oder Austragen in der App (macht das Büro in Rentman), Einladungen aus der App verschicken, Reservierungen bestätigen.
- Dateien aus Rentman-Projekten anzeigen (später, wenn gewünscht).
- Eigene Abwesenheiten der Mitarbeiter ohne Anfrage („Urlaub vom … bis …“).

**Darf nicht passieren**
- Mitarbeiter ohne Freischaltung sehen etwas Neues oder bekommen neue Pushes.
- Die App überschreibt oder löscht in Rentman etwas, das sie nicht selbst angelegt hat.
- Eine Antwort geht verloren, ohne dass jemand es merkt (Fehler beim Übertragen bleiben sichtbar und werden wiederholt).
- Der Rentman-Schlüssel oder Namen stehen in Logs.

## 5. Ablauf

1. **Büro** fragt in Rentman wie gewohnt die Verfügbarkeit für ein Projekt an, ohne Erinnerung.
2. **App** liest alle 5 Minuten die Einladungen der Art „Verfügbarkeit“, die noch nicht abgelaufen sind. Ist die Person
   mit einem App-Konto verbunden (`users.rentman_crew_id`) und freigeschaltet, bekommt sie einmal einen Push
   „Hast du Zeit? <Projekt>, <Tag> <Datum>, <von> bis <bis> Uhr“ (Link auf die Startseite).
3. **Mitarbeiter** sieht unter „Zu erledigen“ eine Karte je offener Anfrage: Projekt, Datum und Zeit, Ort (wenn bekannt),
   Funktion (wenn gesetzt), Frist, Nachricht des Büros (`remark`). Knöpfe „Ich kann“ und „Ich kann nicht“, Feld „Notiz
   (freiwillig)“. Nach der Antwort bleibt die Karte bis zur Frist sichtbar, zeigt die Antwort und „Ändern“.
   **Mehrtägig:** Dauert die Anfrage länger als 24 Stunden, zeigt die Karte je Kalendertag (Zeit Europe/Berlin) eine
   Zeile mit Tag, Zeit von bis und den beiden Knöpfen; dazu „Ich kann alle Tage“ als Abkürzung. Ein Stück, das nach
   Mitternacht bis 6 Uhr endet, gehört zum Vortag (Nachtschicht ist kein eigener Tag). Bis 24 Stunden gibt es eine
   Antwort für alles. Erledigt ist die Karte erst, wenn jeder Tag beantwortet ist.
4. **App** schreibt die Antwort sofort als Verfügbarkeit in Rentman, je beantwortetem Tag ein eigener Eintrag: Zeitraum der Einladung an diesem Tag, Status B oder N, Bemerkung
   „Über die Munich-Flavour-App“ plus Notiz. Eine geänderte Antwort ändert denselben Eintrag (`PUT`). Klappt das
   Schreiben nicht, merkt die App es sich, versucht es alle 5 Minuten erneut, und das Büro sieht „nicht übertragen“.
5. **Büro** teilt in Rentman ein.
6. **App** gleicht wie heute alle 15 Minuten die Einteilung ab, für die Einteilung aber **3 Monate im Voraus** statt
   14 Tage (Inhaber); Kunde, Ort und Getränke werden weiter nur für die nächsten 14 Tage gelesen. Für freigeschaltete Personen und bestätigte, noch nicht
   begonnene Events: Push „Du bist eingeteilt: <Projekt>, <Tag> <Datum>, <Funktion>, <von> bis <bis> Uhr“, bei
   geänderter Zeit „Zeit geändert“, bei Austragen „Du bist nicht mehr eingeteilt“. Je Änderung genau ein Push.
7. **Mitarbeiter** sieht den Einsatz unter „Deine Events“ mit allem wie heute (Ort, Team, Kunde, Getränke) plus Funktion
   und Bemerkung für die Crew.

## 6. Test mit einer Person, dann für alle

- Neuer Schalter je Mitarbeiter in der Mitarbeiterbearbeitung: **„Einsätze in der App (Test)“**. Gespeichert wie die
  freigegebenen Programme (`user_programs`, Schlüssel `einsatz`), aber ohne Kachel.
- Der Schalter gibt es nur für Mitarbeiterkonten (Inhaber: Test mit einem Mitarbeiter). Admins, die selbst auf Events
  arbeiten, nutzen bis auf Weiteres die Rentman-App.
- Nur mit Schalter: Anfrage-Karten, die drei neuen Pushes, die längere Event-Liste mit Funktion und Bemerkung.
- Ohne Schalter bleibt alles wie heute. Die Admin-Übersicht (Abschnitt 7) zeigt Antworten aller Personen, weil sie die
  Rentman-Antworten mitliest; sie stört niemanden.
- Später **„Für alle einschalten“** als eigener Schritt mit Rückfrage beim Inhaber: dann Eintrag in „Neu in der App“,
  Anleitung (neues Kapitel) und Hinweis an das Büro, keine Erinnerungen mehr zu setzen. Während des Tests keine
  Anleitung und kein Neuigkeiten-Eintrag (sonst sähen ihn alle).

## 6a. Einsatz absagen (Wunsch des Inhabers)

Rentman lässt die Einteilung über die Schnittstelle nicht ändern. Das Austragen und Neueinplanen macht deshalb das Büro in
Rentman; die App sammelt die Absage, holt die Bestätigung ein und erinnert, bis Rentman passt.

1. **Mitarbeiter** (nur mit Test-Schalter) tippt in „Deine Events“ bei einem Einsatz auf „Einsatz absagen“. Pflichtfeld
   „Grund“ (mindestens ein paar Wörter), dann „Absage senden“. Geht nur **bis 48 Stunden vor Beginn** des Einsatzes
   (Inhaber). Danach steht statt des Knopfs „Kurzfristig? Bitte ruf im Büro an.“ mit der Büronummer (als Einstellung
   `BUERO_TELEFON`, nie im Code; ohne Einstellung ohne Nummer).
2. Bis zur Entscheidung steht am Einsatz „Absage angefragt, du bist weiter eingeteilt“. Die Person muss also kommen,
   solange nicht bestätigt ist. Zurückziehen ist möglich, solange niemand entschieden hat.
3. **Admins** bekommen eine Push-Nachricht „<Name> möchte <Projekt> am <Datum> absagen“ und auf der Admin-Startseite unter
   „Braucht deine Aufmerksamkeit“ gold „N Absagen zu entscheiden“ (rot, wenn der Einsatz in weniger als 72 Stunden beginnt).
   Die Entscheidung steht in der Übersicht „Verfügbarkeiten“ unter „Absagen“: Grund, Einsatz, und wer laut Anfrage an
   dem Tag „Ich kann“ gesagt hat und noch nicht eingeteilt ist (Vorschläge zum Neueinplanen). Knöpfe „Absage bestätigen“
   und „Ablehnen“, jeweils mit freiwilliger Nachricht an den Mitarbeiter.
4. **Abgelehnt:** Push an den Mitarbeiter „Absage abgelehnt: <Nachricht>“, er bleibt eingeteilt.
5. **Bestätigt:** Push an den Mitarbeiter „Absage bestätigt“. Die App trägt für den Zeitraum „nicht verfügbar“ im
   Personalplaner ein (wie in Abschnitt 5). Der Einsatz verschwindet bei ihm aus „Deine Events“ und aus der
   Abschlussliste-Erinnerung. Auf der Admin-Startseite steht rot „N Absagen in Rentman austragen und neu einplanen“, bis der
   Abgleich zeigt, dass die Person in Rentman nicht mehr eingeteilt ist. Die Push-Nachricht „Du bist nicht mehr
   eingeteilt“ fällt in diesem Fall weg (er weiß es schon).
6. Teilt das Büro jemand Neues ein, bekommt diese Person wie üblich „Du bist eingeteilt“.

Jede Absage mit Grund, Entscheidung, wer entschieden hat und wann bleibt gespeichert (Tabelle `ei_cancellations`:
project_id, crew_id, user_id, Zeitraum der Einteilung, reason, state angefragt/zurückgezogen/bestätigt/abgelehnt,
decided_by, decided_at, admin_note, rentman_cleared_at). Gründe sieht nur, wer Admin ist.

## 7. Admin-Übersicht „Verfügbarkeiten“

- Unterseite im Admin-Bereich unter Events (neben Eventabschlüsse), nur für Admins.
- Je Projekt mit offenen oder kürzlich abgelaufenen Anfragen eine Zeile: Projekt, Zeitraum, Frist, Zähler „N können,
  N nicht, N offen“. Aufgeklappt je Person: Antwort (aus der App oder aus Rentman; bei mehrtägigen Anfragen je Tag, Zähler je Tag), Notiz, wann, und bei App-Antworten
  „in Rentman eingetragen“ oder rot „nicht übertragen“ mit „Erneut versuchen“.
- Personen ohne App-Konto stehen mit Hinweis „ohne App-Konto, antwortet in Rentman“.
- Auf der Admin-Startseite unter „Braucht deine Aufmerksamkeit“ nur bei Übertragungsfehlern: „N Antworten nicht an
  Rentman übertragen“ (rot).

## 8. Daten

Eigene Tabellen im Modul (Vorschlag, Name im Code `einsatz`):
- `ei_invitations`: Rentman-Einladung (id, crew_id, project_id über Funktion, function_id, start, end, expiration,
  remark, rentman_accepted, rentman_responded_at, seen_at, gone). Gelesen werden nur Einladungen der Art „availability“.
- `ei_answers`: Antwort aus der App, eine Zeile je Einladung und Tag (invitation_id, user_id, day, slot_start, slot_end, answer yes/no, note, answered_at, availability_id aus Rentman,
  sync_state ok/pending/error, last_error ohne Schlüssel, tries).
- `ei_notified`: welche Push schon raus ist (Einladung neu; Einteilung neu/geändert/entfernt mit Fingerabdruck aus
  Projekt, Person, Beginn, Ende), damit nie doppelt gepusht wird und nach einem Neustart nichts nachkommt.
- Funktion und Bemerkung der Einteilung: zusätzliche Spalten in `ea_assignments` (`function_name`, `crew_remark`), im
  vorhandenen Abgleich gefüllt. `remark_planner` (nur für Planer) wird nie gelesen oder gespeichert.

Rentman-Zugang: Schreibaufrufe nur über einen eigenen kleinen Zugang mit fester Liste erlaubter Pfade
(`POST /crew/{id}/crewavailability`, `PUT /crewavailability/{id}`, `DELETE /crewavailability/{id}` nur für Einträge, deren
id in `ei_answers` steht). **Löschen (Entscheidung des Bauenden):** Verschwindet eine Einladung in Rentman vor ihrem
Beginn (zurückgezogen, Projekt abgesagt oder gelöscht), löscht die App ihren eigenen Eintrag, damit kein altes
„verfügbar“ oder „nicht verfügbar“ im Personalplaner stehen bleibt. Vergangene Einträge bleiben. Ein „Antwort
zurücknehmen“ gibt es nicht, nur Umstellen zwischen „Ich kann“ und „Ich kann nicht“ (`PUT`). Kein automatisches Wiederholen eines POST nach unsicherer Antwort (Gefahr doppelter Einträge):
dann erst lesen, ob der Eintrag schon da ist.

## 9. Schritt 0: Prüfung mit dem echten Schlüssel (vor allem anderen)

Eine Prüfseite nur für den Inhaber (`GET /api/admin/einsatz/diagnose`): Anzahl der Einladungen je Art, Feldnamen, wie
viele zu App-Konten passen, ohne Namen. Dazu ein Probe-Schreiben auf ein vom Inhaber gewähltes Konto: Verfügbarkeit in
der Vergangenheit anlegen, lesen, wieder löschen; Ergebnis „Schreiben erlaubt“ oder die Fehlermeldung von Rentman.
Erst wenn das klappt, wird der Rest gebaut. Dabei klären: ob Einladungen ohne E-Mail verschickt werden können.

## 10. Was der Bauende entscheidet

Texte im Detail, Aussehen der Karten (Stil der Startseite: goldene Leiste für offene Anfragen), genaue Pfade der API,
Aufteilung in Dateien. Tests mit erfundenen Daten und Rentman-Attrappe wie in `test/anfragen-ui.test.js`.
