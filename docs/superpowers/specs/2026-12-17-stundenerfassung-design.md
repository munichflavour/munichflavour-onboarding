# Stundenerfassung in der App (Entwurf)

Stand 17.12.2026. Teil 2 aus `2026-12-16-einsatz-verfuegbarkeit-design.md`, vorgezeichnet in
`2026-12-13-rentman-abloesung-design.md` Abschnitt 6.6, hier mit den Entscheidungen des Inhabers vom 17.12.2026.

## 1. Worum es geht

Heute tragen alle Mitarbeiter ihre Stunden in der Rentman-App ein. Der Inhaber schreibt am Monatsende die Summe je
Person von Hand ins Lohnbuchhaltungsprogramm. Wer über seiner Monatsgrenze arbeitet, bekommt die Mehrstunden auf ein
Konto (das heutige Überstundenkonto der App, von Hand gepflegt); in schwächeren Monaten werden Stunden vom Konto
ausgezahlt.

Künftig läuft das in der App: Mitarbeiter tragen ihre Arbeitszeit selbst ein, der Admin sieht je Monat die Summen,
gibt den Monat frei, die App rechnet Auszahlung und Konto und liefert die Summen zum Übertragen. Rentman wird für
Stunden nicht mehr gebraucht; die App liest und schreibt dort keine Stunden.

Warum: Stunden nicht mehr doppelt pflegen, keine Abschreibfehler, Konto automatisch und nachvollziehbar, und die
Aufzeichnungspflicht nach Mindestlohngesetz (Beginn, Ende, Dauer spätestens nach 7 Tagen, 2 Jahre aufbewahren) ist
belegt.

## 2. Entscheidungen des Inhabers

1. **Arbeitszeit ist von der Abschlussliste entkoppelt.** Die Zeiten der Abschlussliste sind nur die Zeit vor Ort,
   nicht die ganze Arbeitszeit. Die Abschlussliste bleibt unverändert; ihre Zeiten erscheinen beim Admin nur zum
   Vergleich.
2. **Jeder Mitarbeiter trägt selbst ein:** Beginn, Ende, Pause, je Event oder als sonstige Arbeit.
3. **Ergebnis für die Lohnabrechnung ist eine Summe je Person und Monat** (die auszuzahlenden Stunden), kein
   Dateiformat eines bestimmten Programms.
4. **Konto:** Stunden über der Monatsgrenze gehen aufs Konto und werden mitgenommen; in Monaten unter der Grenze werden
   Stunden vom Konto ausgezahlt.
5. **Monatsgrenze automatisch:** Minijob = Minijob-Grenze geteilt durch Stundenlohn, Werkstudent 80 h.
   Minijobber und Werkstudenten werden weiter nach Stunden abgerechnet.
6. **Mehr als 10 Stunden:** kein Hinweis an Mitarbeiter, nur Markierung für den Admin.
7. **Vorbereiten, aber noch nicht für Mitarbeiter freigeben:** wird zusammengeführt, ist aber hinter einem Schalter
   ausgeschaltet, den nur der Inhaber sieht (Weg B).
8. **Vollzeit mit festem Gehalt (ab 2027, vor allem Lager, teils Events):** Stunden werden erfasst, aber nichts
   berechnet: keine Grenze, kein Konto, keine Auszahlung.

## 3. Ziele, Nicht-Ziele, darf nicht passieren

**Ziele**
- Mitarbeiter tragen ihre Stunden am Handy in wenigen Sekunden ein, bei Events mit Vorschlag aus der Planung.
- Der Admin sieht je Monat und Person die Summe, Auffälligkeiten und die Einzelheiten.
- Monat freigeben rechnet Auszahlung und Konto, bucht ins Überstundenkonto und sperrt die Einträge.
- „Summen kopieren“ und PDF je Monat.
- Der Inhaber kann alles vor dem Start mit einem Testkonto in der echten App ausprobieren.

**Nicht-Ziele**
- Stunden aus oder nach Rentman übertragen, Abschlusslisten-Zeiten übernehmen.
- Lohn in Euro abrechnen, Lohnprogramm anbinden, Zuschläge (Nacht, Sonntag).
- Stempeluhr (Kommen/Gehen live), Ortung.
- Urlaub und Krankheit.

**Darf nicht passieren**
- Mitarbeiter sehen vor dem Einschalten etwas oder bekommen Pushes.
- Ein Probelauf bucht ins echte Überstundenkonto.
- Ein freigegebener Monat ändert sich still; jede spätere Änderung steht mit Vermerk im Verlauf.
- Aufzeichnungen jünger als 2 Jahre gehen verloren (auch nicht durch endgültiges Löschen eines Kontos).
- Die App lehnt eine wahre Zeit ab (lange Tage werden gespeichert, nur markiert).
- Stundenlöhne oder Summen anderer sind für Mitarbeiter sichtbar.

## 4. Ansätze

- **A. Eigener Branch, nicht zusammenführen.** Live bleibt alles gleich, aber der Inhaber kann nichts selbst testen
  und der Branch veraltet. Verworfen.
- **B. Zusammenführen, hinter einem Schalter aus (gewählt).** Testen mit Testkonto in der echten App, kein Veralten,
  Mitarbeiter merken nichts.
- Ort im Code: eigenes Modul `modules/stunden/` im Portal (nutzt Personalakte und Überstundenkonto). Nicht in der
  Abschlussliste (Entscheidung 1), nicht in der Buchhaltung (Mitarbeiter haben dort keinen Zugang, und sie bleibt
  auf Munich Flavour zugeschnitten).

## 5. Schalter und Testphase

- Einstellung `stunden_aktiv` in `settings` (Standard aus). Nur der Inhaber sieht und schaltet sie, auf der
  Admin-Unterseite „Stunden“ ganz oben.
- **Vorab-Testkonten:** Der Inhaber wählt dort Mitarbeiterkonten, die schon vor dem Einschalten alles sehen
  (`stunden_test_users`, Liste von Konto-ids). Gedacht für ein Testkonto.
- Solange aus:
  - Alle anderen Mitarbeiter sehen nichts (keine Kachel, kein Punkt unter „Zu erledigen“, keine Pushes), ihre
    Stunden-Routen antworten 404.
  - Die Admin-Unterseite sieht nur der Inhaber.
  - „Monat freigeben“ heißt „Probe-Freigabe“: rechnet und sperrt wie echt, bucht aber nicht ins Überstundenkonto,
    sondern nur in die eigene Probebuchung (`probe = 1`) und schickt keine Push.
- Beim Einschalten werden Probe-Freigaben und Probebuchungen gelöscht (Bestätigungsfrage nennt die Anzahl); Einträge
  der Testkonten bleiben, sie gehören zu Testkonten.
- Ab dann zählt der Stand des Überstundenkontos als Anfangsstand; er gilt als am Tag des Einschaltens angespart
  (für die 12-Monats-Warnung). Erster freigebbarer Monat ist der Monat des Einschaltens; ältere Einträge (Testkonten)
  zählen nicht mehr. (Festlegung Claude)

## 6. Mitarbeiter

**Kachel „Meine Stunden“** auf der Startseite (bei den Kacheln Belege scannen und Überstunden), Seite
`public/stunden.html`.

```
MEINE STUNDEN                     ‹ Nov   Dezember 2026   Jan ›
Bisher 38:15 h        Konto 6:00 h

[+ Stunden eintragen]

Noch eintragen
  Sa 13.12. Weihnachtsfeier X   geplant 16:00 bis 02:00   [Eintragen]

Eingetragen
  Mo 15.12. Lager               10:00 bis 14:00            4:00 h
  Do 11.12. Hochzeit Y          15:30 bis 23:45  0:30 P    7:45 h
```

- Eintragen: Tag, Beginn, Ende (Ende vor Beginn heißt über Mitternacht), Pause in Minuten, Art: Event (Auswahl der
  eigenen Einteilungen der letzten 31 Tage) oder Sonstiges (Lager, Packen, Fahrt, Werkstatt, Freitext). Bei einem
  Event sind Beginn und Ende mit der geplanten Schicht vorbelegt, die Pause mit dem gesetzlichen Mindestwert
  (ab 6 h 30 min, ab 9 h 45 min). Speichern zeigt die Dauer.
- Nachtrag 18.12.2026 (Wunsch des Inhabers): Die gesetzliche Pause wird je Eintrag immer abgezogen. Wer weniger
  einträgt, bekommt die Mindestpause (über 6 h 30 min, über 9 h 45 min), mehr Pause bleibt stehen. Die Markierung
  „Pause zu kurz“ betrifft damit nur noch Tage mit mehreren Einträgen.
- Nachtrag 18.12.2026 (Wunsch des Inhabers): Wer kurzfristig eingesprungen ist, wählt das Event unter „Weitere Events
  (eingesprungen)“: bestätigte, nicht abgesagte Events, die schon begonnen haben und deren Ende höchstens 31 Tage her ist.
  Ohne Vorbelegung der Zeiten, der Tag muss zwischen erstem und letztem Event-Tag liegen. Der Admin sieht den Eintrag mit
  der Markierung „nicht eingeteilt“ und kann solche Einträge auch selbst nachtragen.
- Ein Eintrag gehört zum Tag, an dem er beginnt. Höchstens 24 h je Eintrag, nicht in der Zukunft beginnend.
- „Noch eintragen“: eigene Einteilungen aus der Crew-Planung (`ea_assignments` über `rentman_crew_id`), die vorbei sind
  und für die es keinen Eintrag mit diesem Event gibt; „Nicht gearbeitet“ blendet einen aus.
- Bearbeiten und Löschen bis zur Freigabe des Monats; danach Schloss mit „Freigegeben“.
- Ältere Monate über die Monatsleiste.
- **Zu erledigen:** „N Stunden eintragen“ (Anzahl aus „Noch eintragen“), gold; ab 7 Tagen nach Ende rot.
  Zählt in `#homeStatus`.
- **Push** einmal je Einteilung am Tag nach dem Ende um 10 Uhr: „Stunden eintragen: <Event>“.
- Kein Hinweis bei langen Tagen, kurzer Pause oder Ruhezeit (Entscheidung 6).
- Neue Mitarbeiter im Monat: Grenze mit dem ersten im Monat gültigen Stundenlohn; Beschäftigungsart ist der
  aktuelle Stand der Personalakte. (Festlegung Claude)
- Konto: Die bestehende Kachel „Überstunden“ zeigt weiter den Stand und Verlauf; Buchungen aus der Freigabe erscheinen
  dort mit Vermerk „Dezember 2026: 12:00 h aufs Konto“.

## 7. Admin

**Unterseite „Stunden“** im Bereich Team (Kachel nach „Mitarbeiter“), sichtbar für Admins mit Freigabe Personal,
vor dem Einschalten nur für den Inhaber.

```
STUNDEN                                  ‹ Nov  Dezember 2026  Jan ›
[Schalter Stundenerfassung: aus]  Vorab sichtbar für: Testkonto   (nur Inhaber)

                    Art        gearbeitet  Grenze  auszahlen  Konto
Max Beispiel        Minijob      52:00     40:00    40:00    +12:00 → 18:00   ⚠ 2
Lisa Muster         Werkstudent  61:30     80:00    67:30    −6:00 →  0:00
Tom Ohnekonto       Aushilfe     12:00       -      12:00         -
Ben Neu             Minijob       8:00      ?          ?    Stundenlohn fehlt

[Summen kopieren]  [PDF]                              [Monat freigeben]
```

- Zeile aufklappen: alle Einträge mit Tag, Art/Event, Beginn, Ende, Pause, Dauer, Zeit vor Ort laut Abschlussliste
  (wenn vorhanden) und Markierungen. Der Admin kann jeden Eintrag ändern oder für die Person nachtragen (bis zur
  Freigabe ohne Vermerk, danach Pflichtvermerk).
- **Markierungen** (nur Admin, rot, nie für Mitarbeiter): über 10 h Arbeit an einem Tag (Summe der Einträge), Pause zu
  kurz (Tag über 6 h mit unter 30 min, über 9 h mit unter 45 min), Ruhezeit unter 11 h zwischen Ende und nächstem
  Beginn, Arbeitszeit kürzer als die Zeit vor Ort laut Abschlussliste, Einteilung 7 Tage nach Ende ohne Eintrag
  („fehlt“). Zahl der Markierungen je Person in der Zeile.
- **Auszahlen** ist je Person vorbelegt (Regel unten) und vor der Freigabe änderbar zwischen 0 und gearbeitet plus
  Konto.
- **Monat freigeben** (Bestätigung nennt Personen und Markierungen): sperrt alle Einträge des Monats, speichert je
  Person gearbeitet, Grenze, auszahlen, Kontobewegung, bucht ins Überstundenkonto (neuer Stand und Verlauf
  „Dezember 2026: …“, Push wie heute „Überstunden aktualisiert“), Ergebnis bleibt sichtbar. Nur ein Monat, dessen
  Vormonat freigegeben ist oder der der erste Monat ist. Monat muss vorbei sein.
- **Freigabe zurücknehmen:** nur für den zuletzt freigegebenen Monat; bucht die Kontobewegung zurück (Verlauf
  „Freigabe Dezember 2026 zurückgenommen“), entsperrt die Einträge.
- Personen ohne Beschäftigungsart oder (Minijob) ohne Stundenlohn: Zeile mit Hinweis, Freigabe gesperrt, bis es in
  der Personalakte steht.
- **Summen kopieren:** Text „Name<TAB>Stunden“ je Person (auszahlen, Dezimal mit Komma, zwei Stellen) in die
  Zwischenablage.
- **PDF:** je Person alle Einträge des Monats mit Beginn, Ende, Pause, Dauer, Summe, Grenze, auszahlen, Konto;
  Kopf mit Monat und Stand (freigegeben am/von oder „nicht freigegeben“). Ohne Stundenlohn.
- Admin-Startseite: nach dem Einschalten „Stunden Dezember freigeben“, sobald der Monat vorbei ist und nicht
  freigegeben (gold), nur mit Freigabe Personal.

## 8. Rechenregeln

- Dauer eines Eintrags = Ende minus Beginn minus Pause, in Minuten; gearbeitet = Summe des Monats.
- **Monatsgrenze** nach Beschäftigungsart aus der Personalakte (Stand am Monatsersten):
  - Minijob: Minijob-Grenze des Monats geteilt durch den am Monatsersten gültigen Stundenlohn, abgerundet auf volle
    15 Minuten (2027: 633 € / 15 € = 42:12 → 42:00).
  - Werkstudent: 80 h.
  - Vollzeit: nur erfassen; Zeile zeigt gearbeitet, keine Grenze, kein Konto, kein „auszahlen“, nicht in
    „Summen kopieren“ (steht dort als „fest“ ohne Zahl), aber in der PDF.
  - Teilzeit: wie Vollzeit, nur erfassen. (Festlegung Claude, da es heute keine Teilzeit nach Stunden gibt)
  - Aushilfe: keine Grenze, kein Konto, auszahlen = gearbeitet.
- Werte (Minijob-Grenze mit Gültigkeit ab Datum, 80) stehen an einer zentralen Stelle als Einstellung mit
  Standardwerten (Minijob-Grenze 2026: 603 €, ab 2027: 633 €), nicht verstreut im Code.
- **Vorschlag auszahlen:** gearbeitet über Grenze: Grenze, Rest aufs Konto. Gearbeitet unter Grenze: bis zur Grenze
  vom Konto auffüllen, soweit das Konto reicht. Ein Konto im Minus wird nie zum Auffüllen genutzt und durch den
  Vorschlag nicht weiter ins Minus gebracht (alte Minusstände bleiben, wie sie sind).
- In der Monatsliste stehen alle aktiven Konten mit Beschäftigungsart, auch ohne Einträge (gearbeitet 0:00), dazu
  im Monat Ausgeschiedene mit Einträgen. (Festlegung Claude)
- **Warnungen beim Freigeben (nicht sperrend):** mehr als 50 % der Grenze in einem Monat aufs Konto;
  Stunden auf dem Konto, die älter als 12 Monate sind (Abbau in der Reihenfolge des Ansparens). Text verweist auf
  Rücksprache mit dem Steuerberater.

## 9. Daten

Neue Tabellen mit Vorsilbe `st_` (eigene Migrationsliste wie `modules/personal/schema.js`):
- `st_entries`: id, user_id, day (JJJJ-MM-TT, Tag des Beginns), start_at, end_at (ISO mit Zeitzone Berlin
  aufgelöst), pause_min, kind (`event` | `sonstiges`), project_id (bei Event), label (bei Sonstiges), created_by,
  created_at, updated_at.
- `st_dismissed`: user_id, project_id (Einteilung „Nicht gearbeitet“).
- `st_months`: month (JJJJ-MM), probe, approved_at, approved_by.
- `st_month_rows`: month, user_id, probe, worked_min, limit_min, paid_min, account_delta_min, balance_after_min.
- `st_konto`: datierte Buchungen je Person (Anfangsstand beim Einschalten, Freigabe, Rücknahme, Änderung von Hand)
  in Minuten; der Stand in `overtime_balances` bleibt die Anzeige und wird bei jeder Buchung mitgeführt. Ändert ein
  Admin das Überstundenkonto nach dem Einschalten von Hand (bleibt erlaubt), entsteht eine Buchung über den
  Unterschied. Rücknahme einer Freigabe zieht die gespeicherte Bewegung ab. (Festlegung Claude)
- `st_log`: Verlauf jeder Änderung an Einträgen nach Freigabe und jeder Freigabe/Rücknahme (wer, wann, was, Vermerk).
- Endgültiges Löschen eines Kontos ist gesperrt, solange es Einträge jünger als 2 Jahre gibt (Meldung nennt das
  Datum).

## 10. Rechte und Sicherheit

- Stunden erfassen nur Konten mit Rolle Mitarbeiter; Admin-Konten nicht. (Festlegung Claude, keine Antwort des
  Inhabers; ließe sich später ergänzen)
- Mitarbeiter sehen und ändern nur eigene Einträge, nie Lohn, Grenze oder Summen anderer.
- Admin-Routen mit `adminMayUse(…, 'personal')`; Schalter und Testkonten nur `isDeveloper`.
- Prüfung der Eingaben am Server (Zeiten, Pause 0 bis Dauer, Art, eigenes Event), Uhr in Tests über
  `app.locals.stundenNow`, Push über `app.locals.stundenPush`.

## 11. Was dem Bauenden überlassen ist

Aufteilung der Dateien im Modul, genaue Texte innerhalb der Vorgaben, Gestaltung nach `DESIGN.md` Teil B
(Statusfarben nur für Handlungsbedarf), Aufbau der PDF mit pdfkit.

## 12. Doku und Anleitung

CLAUDE.md und README bekommen einen Abschnitt „Stundenerfassung“. Die Mitarbeiteranleitung und „Neu in der App“
werden erst beim Einschalten ergänzt (vorher sehen Mitarbeiter nichts); das steht als offener Punkt im Plan.
