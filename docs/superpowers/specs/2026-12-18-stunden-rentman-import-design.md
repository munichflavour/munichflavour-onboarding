# Stunden aus Rentman übernehmen und Abrechnung nur für Admins

Stand: 18.12.2026, vom Inhaber im Chat bestätigt.

## Warum

Die Mitarbeiter tragen ihre Stunden bis Ende Dezember 2026 noch in Rentman ein. Die App bekommen sie erst am 1. Januar
(Anleitung und Neuigkeiten kommen dann). Der Inhaber will den Dezember aber schon über die Stundenerfassung der App abrechnen:
gesetzliche Pause abgezogen, Grenze, Auszahlen, Stundenkonto, PDF.

Heute geht das nicht:
- Mit Schalter aus rechnet die App nur zur Probe (nur Testkonten, keine Buchung ins Überstundenkonto).
- Einschalten macht die Stundenerfassung sofort für alle Mitarbeiter sichtbar, mit Erinnerungen.
- Wer erst im Januar einschaltet, kann den Dezember nicht freigeben (`approvalBlock`: erst ab dem Monat von `live_since`).

## Ziele

1. **Abrechnung nur für Admins** (Schalter des Inhabers, Einstellung `stunden_abrechnung`): Die App rechnet echt
   (wie Schalter an: keine Probe, Startbuchung des Kontos, `live_since` beim ersten Mal), aber Mitarbeiter sehen nichts,
   es gibt keine Erinnerungen und keine Push. Die Admin-Seite sehen wie bei Schalter an die Admins mit Freigabe Personal.
   Später (1. Januar) schaltet der Inhaber die Stundenerfassung wie geplant für alle ein; `live_since` bleibt dabei stehen.
2. **„Aus Rentman übernehmen“** auf der Monatsansicht der Stunden-Seite: holt alle Rentman-Zeiteinträge (Art „Gearbeitet“)
   des Monats und legt sie als Einträge der Stundenerfassung an.
   - Person: über die schon vorhandene Zuordnung `users.rentman_crew_id`. Ohne App-Konto: übersprungen, mit Namen im Ergebnis.
   - Zeiten wie in Rentman, Pause wie überall in der App: eingetragene Pause, mindestens die gesetzliche.
   - Event: zuerst die Einteilung der Person in Rentman, die sich zeitlich am meisten überschneidet. Sonst der
     **Kommentar aus Rentman** (die Mitarbeiter schreiben dort meist, wo sie waren, etwa den Kunden): passt er zu einem Event
     an diesem Tag (Name des Events, des Kunden oder des Orts), wird es dieses Event. Sonst „Sonstiges“ mit dem Kommentar als
     Beschreibung (leer: „Aus Rentman“).
   - Der Kommentar bleibt am Eintrag sichtbar (Admin-Ansicht), auch bei Event-Einträgen.
   - Mehrmals drücken ist sicher: schon übernommene Einträge werden nicht doppelt angelegt. In Rentman geänderte werden
     angepasst, in Rentman gelöschte entfernt, solange in der App niemand den Eintrag geändert hat. In der App geänderte oder
     gelöschte Einträge bleiben, wie sie sind.
   - Überschneidet sich ein Rentman-Eintrag mit einem anderen Eintrag der Person, wird er übersprungen und im Ergebnis genannt.
   - Nur bei Abrechnung oder Schalter an, nur für nicht freigegebene Monate (sonst 409).
   - Jede Änderung steht im Verlauf („Aus Rentman übernommen“ usw.).
   - Ergebnis nach dem Übernehmen: neu, angepasst, entfernt, unverändert, übersprungen (mit Grund), ohne App-Konto,
     Urlaub/Krank/Korrektur nicht übernommen.

## Nicht-Ziele

- Nichts nach Rentman schreiben. Der Zugang liest nur `/timeregistration`.
- Kein automatischer Abgleich im Hintergrund, nur auf Knopfdruck.
- Urlaub, Krankheit und Korrekturen aus Rentman nicht übernehmen (nur zählen).

## Vorgehen (gewählt)

- Einstellung `stunden_abrechnung` neben `stunden_aktiv`. `live()` = Schalter an oder Abrechnung. Alles, was heute an
  „echt statt Probe“ hängt (Probe, Freigabe-Reihenfolge, Startmonat, `dueMonth`, Handbuchungen, Sichtbarkeit der Admin-Seite,
  Boden für „fehlt“), fragt `live()`. Nur was die Mitarbeiter betrifft (`visibleTo`, Erinnerungen), fragt weiter den Schalter.
- Eigener lesender Rentman-Zugang `modules/stunden/rentman.js` mit fester Pfadliste (nur `GET /timeregistration`), wie in
  `modules/einsatz/rentman.js`. In Tests ersetzbar über `app.locals.stundenRentman`.
- Neue Tabelle `st_import` (Rentman-Id, Eintrag, Person, Monat, Prüfsumme aus Rentman, Stand des Eintrags beim Übernehmen).

Verworfen: Schalter jetzt für alle einschalten (Mitarbeiter sähen es mitten im Monat ohne Anleitung); Dezember von Hand
abrechnen (kein Konto, keine Markierungen).

## Später auch für andere Firmen

Der Import hängt an Rentman, liegt aber hinter einer eigenen Zwischenschicht und ist eine Option (Knopf), kein Muss.
