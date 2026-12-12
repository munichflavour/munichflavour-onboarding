# Eventabschluss digital: Entwurf

## Warum

Nach jedem Event füllen die Mitarbeiter bisher die Papier-Checkliste „Eventabschluss“ aus: Verbrauch, Zeiten,
Besonderheiten. Der Inhaber braucht diese Angaben, um die Rechnung zu schreiben. Auf Papier gehen Listen verloren,
kommen spät oder sind schwer lesbar. Ziel: Die Mitarbeiter füllen die Liste in der App aus, der Inhaber hat pro Event
eine saubere Zusammenfassung für die Rechnung.

## Ziele

1. Wer in Rentman für ein Event eingeteilt war, sieht nach dem Event auf seiner Startseite „Abschlussliste offen“.
2. Einer aus dem Team füllt sie aus und schickt sie ab. Danach ist sie für alle geschlossen und verschwindet.
3. Der Inhaber sieht im Admin-Bereich pro Event eine Zusammenfassung (Verbrauch, Zeiten mit Stunden, Besonderheiten)
   zum Ansehen, Kopieren und Drucken bzw. als PDF speichern.
4. Jeder Mitarbeiter sieht auf seiner Startseite, für welche Events er heute und in den nächsten 7 Tagen eingeplant ist.

## Nicht-Ziele

- Keine Rechnung automatisch erstellen, keine Preise, kein Schreiben nach Rentman (der Rentman-Zugang bleibt nur lesend).
- Keine Zeiterfassung oder Lohnabrechnung. Die Zeiten dienen nur der Rechnung.
- Keine Liste für Events vor dem Start dieser Funktion (sonst stünden sofort Dutzende alte Events offen).

## Anti-Ziele (wäre ein Fehlschlag, auch wenn es technisch läuft)

- Mitarbeiter sehen Events, für die sie nicht eingeteilt waren, oder Listen anderer Events.
- Zwei Mitarbeiter schicken gleichzeitig ab und einer verliert seine Eingaben ohne Hinweis.
- Das Formular ist am Handy mühsam (es wird nach dem Event, spät abends, am Handy ausgefüllt).
- Eine eingegangene Liste geht verloren oder lässt sich nachträglich von Mitarbeitern ändern.

## Ansätze

- **A) Crew-Planung aus Rentman (gewählt).** Die App liest die Einteilung aus Rentman, ordnet App-Konten Rentman-Personen
  zu und zeigt die Liste nur den Eingeteilten. Zeiten sind vorausgefüllt, die Wochenübersicht ergibt sich daraus.
  Der Inhaber hat das gewählt, weil das Team in Rentman eingeplant wird.
- B) Ohne Crew-Planung: Jeder wählt aus den letzten Events selbst. Verworfen: kein gezielter Hinweis, keine
  Wochenübersicht, Gefahr des falschen Events.

## Wie es funktioniert

### Daten aus Rentman

- Nur lesend über das vorhandene `modules/catering/rentman.js` (`get`, `getAll`, Token `RENTMAN_API`).
- Gebraucht werden: die Crew-Personen (Name, E-Mail), die Crew-Einteilung je Projekt (Person, Beginn, Ende) und
  Projektname und -nummer. Erwartete Endpunkte: `/crew`, `/projectcrew`, `/projectfunctions` (Verweis aufs Projekt),
  `/projects`. **Erster Bauschritt:** mit einer Diagnose-Abfrage (wie `diagnoseProject`) prüfen, welche Felder es wirklich
  gibt, bevor etwas darauf aufbaut.
- Ein Abgleich holt die Einteilungen alle 15 Minuten in eine eigene Tabelle (Projekte von gestern minus 60 Tage bis
  heute plus 14 Tage). Scheitert Rentman, bleiben die letzten Daten stehen, die App läuft weiter.

### Zuordnung App-Konto zu Rentman-Person

- Neue Spalte `users.rentman_crew_id`.
- Automatisch: gleiche E-Mail (ohne Groß-/Kleinschreibung), sonst genau gleicher voller Name. Nur wenn das eindeutig ist.
- Von Hand: In der Mitarbeiter-Verwaltung wählt der Admin pro Mitarbeiter die Rentman-Person aus einer Liste oder
  „Keine“. Die Hand-Zuordnung gewinnt immer.
- Ohne Zuordnung sieht der Mitarbeiter keine Events. Die Admin-Startseite nennt „N Mitarbeiter ohne Rentman-Zuordnung“,
  solange es welche gibt, die in den letzten 60 Tagen eingeteilt waren und kein Konto haben, bzw. Konten ohne Person.

### Wann ist eine Liste offen

- Ein Event ist ein **bestätigtes** Rentman-Projekt (Status „Bestätigt“, Name ohne Groß-/Kleinschreibung) mit mindestens
  einer eingeteilten Person. Einmal als bestätigt gesehen, bleibt es ein Event, auch wenn der Status danach weiterrückt
  (z. B. abgerechnet). Wird es abgesagt, bevor eine Liste eingegangen ist, verschwindet die offene Liste.
- **Eine Liste pro Projekt**, auch bei mehrtägigen Events. Die Zeitentabelle hat dann eine Zeile pro Person und Tag.
- Die Mitarbeiter füllen die Liste **noch vor Ort zum Abschluss** aus. Darum kann man sie schon ab Beginn des letzten
  Event-Tags ausfüllen (Beginn der spätesten Einteilung). Ab dem Ende der letzten Einteilung gilt sie als „offen“ und
  steht mit goldener Leiste ganz oben. Vorher steht sie in „Deine Events“ beim heutigen Event als Knopf
  „Abschlussliste ausfüllen“.
- Nur Events, deren Ende nach dem Start der Funktion liegt (Einstellung `eventabschluss_ab`, beim ersten Start auf
  heute gesetzt).
- Offen bleibt sie, bis jemand abschickt. Es gibt kein Ablaufdatum.

### Mitarbeiter-Startseite

```
Abschlussliste offen
  ▌ Firmenfeier Beispiel GmbH, Fr 12.12.     [Jetzt ausfüllen]

Deine Events
  Fr 12.12.  Firmenfeier Beispiel GmbH   17:00 bis 01:00
  Sa 13.12.  Hochzeit Muster             14:00 bis 23:00
```
- „Abschlussliste offen“ steht ganz oben nach den Pflicht-Ankündigungen, mit goldener Leiste.
- „Deine Events“: bestätigte Events von heute bis heute plus 7 Tage, nach Beginn sortiert, mit der eigenen eingeplanten Zeit. Leer: „Diese Woche
  bist du für kein Event eingeplant.“ Ohne Rentman-Zuordnung erscheint der Bereich nicht.

### Formular (eigene Seite, am Handy einspaltig)

Kopf: Eventname, Datum, Rentman-Nummer.

1. **Verbrauch von Getränken**
   - Cocktails, Smoothies, Aperitifs: je Anzahl in Stück.
   - Getränke-Catering in Flaschen: Bier, Radler, Spezi, Kola, Limo, Schorlen, Ice Tea, Balis, Wasser, Wein, Prosecco,
     Cremant.
   - Sonstiges: bis zu drei Zeilen mit Bezeichnung und Menge, weitere per „Zeile hinzufügen“ (höchstens 10).
   - Zahlenfelder mit Zifferntastatur, nur ganze Zahlen ab 0, leer zählt als 0. Die Kästchen vom Papier entfallen.
2. **Auftragszeit**
   - Eine Zeile je eingeteilter Person, vorausgefüllt mit Name und geplantem Beginn und Ende aus Rentman. Ankunft und
     Abfahrt sind änderbar (Uhrzeit). Liegt die Abfahrt vor der Ankunft, zählt sie für den nächsten Tag.
   - „Person hinzufügen“ für Aushilfen (Name frei), „Entfernen“ für jemanden, der nicht da war.
   - Stunden je Zeile werden angezeigt.
3. **Besonderheiten / Probleme**
   - Nein oder Ja (Pflicht). Bei Ja: Mehr Gäste als geplant, Verlängerte Barzeit, Mehrverbrauch als kalkuliert,
     Strom / Wasser / Kühlung problematisch, Lieferengpass / Nachlieferung, Beschwerde / Reklamation, Sonstiges.
   - Ein Textfeld „Was war los?“ (bei Ja Pflicht, höchstens 2000 Zeichen).

Unten der Knopf „Abschlussliste abschicken“ (ein Gold-Knopf). Vorher eine Rückfrage mit Zusammenfassung
„Abschicken? Danach kann nur noch der Admin etwas ändern.“

- Entwurf: Eingaben bleiben im Browser gespeichert (je Event), falls das Handy die Seite neu lädt.
- Hat ein anderer inzwischen abgeschickt, kommt „Schon ausgefüllt von Lisa um 01:20. Deine Eingaben wurden nicht
  gespeichert.“ und die Seite zeigt die eingegangene Liste zum Lesen. Der Server lässt nur die erste Abgabe zu.

### Admin

- Push an alle Admins bei Eingang: „Abschlussliste eingegangen: Firmenfeier Beispiel GmbH“, führt zur Zusammenfassung.
- Admin-Startseite: „N Abschlusslisten offen“ für Events, deren Ende mehr als 2 Tage zurückliegt, führt zur Liste.
- Neue Unterseite „Eventabschlüsse“ (über „Verwalten“ auf der Startseite, mit „‹ Start“):
  - Oben „Offen“ (Event, Datum, eingeteilte Personen), darunter „Eingegangen“, neueste zuerst, mit Suche nach Eventname.
  - Zusammenfassung je Event:
    ```
    Firmenfeier Beispiel GmbH · Fr 12.12.2026 · Rentman-Projekt 1234
    Ausgefüllt von Max am 13.12. um 01:20

    Verbrauch        Cocktails 160 Stück, Aperitifs 40 Stück
                     Bier 24 Flaschen, Wasser 30 Flaschen, Prosecco 6 Flaschen
                     Sonstiges: Eiswürfel 10 Säcke
    Zeiten           Max 16:30 bis 01:15 (8:45 h), Lisa 16:30 bis 00:30 (8:00 h), zusammen 16:45 h
    Besonderheiten   Verlängerte Barzeit, Mehr Gäste als geplant
                     „Barzeit um 1 Stunde verlängert, Kunde informiert“
    ```
    Nullwerte werden weggelassen. Knöpfe „Zusammenfassung kopieren“ (als Text) und „Drucken oder als PDF“
    (Druckansicht im Browser).
  - Der Admin kann eine eingegangene Liste bearbeiten (gleiches Formular) oder wieder öffnen; beides steht im Verlauf
    („geändert von Admin am …“).
  - Der Admin kann ein offenes Event „ohne Liste schließen“ (z. B. abgesagt), mit Grund.

### Rechte

- Mitarbeiter: nur Events, für die die eigene Rentman-Person eingeteilt ist. Gilt für Anzeige, Formular und Abgabe,
  geprüft auf dem Server.
- Admins: alles.

### Daten (Portal-Datenbank)

- `rentman_crew` (Rentman-Person: id, Name, E-Mail), `event_assignments` (Projekt, Person, Beginn, Ende),
  `events` (Projekt-id, Nummer, Name, Ende), `event_reports` (Projekt-id eindeutig, Status offen/eingegangen/ohne Liste,
  Angaben als JSON, ausgefüllt von, Zeitpunkt, Verlauf). Genaue Spalten legt der Bauplan fest.

### Anleitung

Die Mitarbeiter-Anleitung (PDF) bekommt ein Kapitel „Nach dem Event: Abschlussliste“ und einen Absatz zu „Deine Events“.

## Entscheidungen des Bauenden (vom Inhaber prüfbar)

- **Zeitzone:** Alles in deutscher Zeit (Europe/Berlin): Anzeige, „heute plus 7 Tage“, Ende des Events, „mehr als 2 Tage“.
- **Stichtag:** `eventabschluss_ab` ist das Datum des ersten Starts; zählt ein Event, dessen Ende an diesem Tag oder später
  liegt. Nur in der Datenbank, keine Einstellung in der Oberfläche.
- **Sonstiges:** Bezeichnung frei, Menge frei als Text („10 Säcke“). Die Getränkeliste steht fest im Code.
- **Abgabe ist ein Schnappschuss:** Beim Abschicken werden Eventname, Nummer, Datum und die Zeitentabelle in der Liste
  gespeichert. Spätere Änderungen in Rentman ändern eine eingegangene Liste nicht.
- **Rentman ändert sich danach:** Zugriff hat, wer aktuell in Rentman eingeteilt ist. Wer entfernt wird, sieht das Event
  nicht mehr. Rückt das Ende in die Zukunft, ist eine noch offene Liste wieder zu. Verschwindet ein Projekt aus Rentman,
  verschwindet die offene Liste; eingegangene Listen bleiben immer. Alte Einteilungen außerhalb des Abgleich-Zeitraums
  bleiben stehen (nur für eingegangene Listen nötig, die ohnehin Schnappschüsse sind).
- **Einteilung:** Nur Plätze mit einer Person zählen, leere Funktionen werden ignoriert. Haben einzelne Einteilungen keine
  eigenen Zeiten, gelten die Zeiten der Funktion bzw. des Projekts.
- **Wieder öffnen (Admin):** Die bisherigen Angaben bleiben als Vorlage, die Eingeteilten sehen die Liste wieder offen und
  schicken sie erneut ab. Der Verlauf ist eine eigene Tabelle (wer, wann, was: abgeschickt, geändert, geöffnet, ohne Liste
  geschlossen) und hebt die vorherige Fassung auf. Bearbeiten durch den Admin überschreibt ohne Sperre.
- **Hinweis Zuordnung:** Die Admin-Startseite nennt „N Personen aus Rentman ohne App-Konto“ (eingeteilt in den letzten 60
  oder nächsten 14 Tagen, ohne zugeordnetes Konto) und führt zur Mitarbeiter-Verwaltung, wo die Zuordnung gesetzt wird.
  Konten ohne Rentman-Person werden dort pro Mitarbeiter angezeigt, aber nicht gezählt.

## Was dem Bauenden überlassen ist

- Aufteilung in Dateien (Vorschlag: `modules/eventabschluss/` mit Rentman-Abgleich, Routen, Webseiten).
- Aussehen im Rahmen der „Bar-Karte“ (`DESIGN.md` Teil B), hell und dunkel.
- Texte im Detail, solange kurz und aus Sicht der Mitarbeiter.

## Nachtrag: Verbrauch aus dem Rentman-Material (Wunsch des Inhabers vom 12.12.2026)

Die Liste zeigt beim Verbrauch nur, was beim Event laut Rentman-Material gebucht ist.

- **Quelle:** Für jedes anstehende oder laufende Event liest der Abgleich `/projects/{id}/projectequipment` und
  `/projectequipmentgroup` (nur lesen). Eine Materialgruppe gilt als gebucht, wenn sie oben eine Zeile mit Menge über 0
  hat (wie im Kartengenerator). Der Zusatz „-optional-“ im Gruppennamen fällt weg.
- **Gruppenarten** (Erkennung wie im Kartengenerator):
  - **Getränke** (Name beginnt mit „Getränke“): jede Flasche zählt, weil nach Verbrauch abgerechnet wird. Ein Feld
    je Artikel der Gruppe (Bier, Spezi usw.), dazu immer „Diverse Getränke“ in Flaschen mit kurzer Angabe, was es war.
  - **Cocktails und Longdrinks, Smoothies, Shakes, Matcha, Aperitif und alle anderen Drinkgruppen:** ein Feld je Gruppe
    „Anzahl insgesamt“ in Stück, keine einzelnen Sorten.
  - **Kaffee, Hot Drinks, Tee:** wird pauschal abgerechnet, kein Zählfeld, nur ein Hinweis. Der Rest der Liste
    (Zeiten, Besonderheiten) bleibt Pflicht.
  - **Catering (Essen) und alles andere** (Technik, Mobiliar): erscheint nicht.
- **Rückfall:** Ist das Material noch nicht gelesen oder wird keine bekannte Gruppe erkannt, zeigt die Liste wie bisher
  alle Standardfelder plus „Diverse Getränke“. So kann nie etwas nicht eintragbar sein. „Sonstiges“ bleibt immer.
- **Gespeichert** wird jede Zahl mit Bezeichnung und Einheit, damit die Zusammenfassung stimmt, auch wenn sich das
  Material in Rentman später ändert. Pauschal abgerechnete Gruppen stehen in der Zusammenfassung als eigene Zeile.
- **Abfrage-Last:** Material wird je Event höchstens alle 2 Stunden gelesen, ab 24 Stunden vor Beginn bei jedem Abgleich,
  ab Beginn am letzten Tag (Liste ausfüllbar) nicht mehr, nur für Events ohne abgeschickte Liste, höchstens 20 je Lauf.
  Zahlen zu Feldern, die das Formular gezeigt hat, bleiben gültig, auch wenn sich das Material geändert hat.
- **Prüfen:** „Rentman-Daten prüfen“ zeigt zusätzlich je anstehendem Event die gefundenen Gruppen und ihre Art.

## Nachtrag: Feinschliff nach dem ersten Test

- „Diverse Getränke“ entfällt im Formular. Was es sonst noch gab, steht unter „Sonstige Getränke“ (Getränk und Menge,
  frei). Alte Listen mit „Diverse Getränke“ zeigen den Wert weiter in der Zusammenfassung; beim Bearbeiten wird er zu
  einer Zeile unter „Sonstige Getränke“.
- Auftragszeit: Namen aus der Crew-Planung, Ankunft und Abfahrt leer, denn geplant ist nicht gearbeitet. Abschicken
  geht erst, wenn bei jeder Person beide Zeiten stehen.
- Rentman-Personen ausblenden (Admin, Eventabschlüsse, „Aus Rentman ohne App-Konto“): für Platzhalter wie „Aushilfe“
  und Personen, die keine Liste ausfüllen. Kein Hinweis mehr auf der Admin-Startseite, kein vorgeschlagener Name in
  der Auftragszeit. Rückgängig mit „Wieder zeigen“. Der Abgleich ändert die Einstellung nicht.

## Nachtrag: keine Zuordnung von Hand

- Auf Wunsch des Inhabers ist das Feld „Rentman-Person“ beim Mitarbeiter entfernt (samt `GET /api/admin/rentman-crew`
  und `PUT /api/admin/employees/:id/rentman`). Die App ordnet nur noch über den eindeutig gleichen Namen zu.
- Frühere Zuordnungen von Hand (auch „Keine“) werden beim nächsten Start einmalig aufgelöst; der nächste Abgleich
  ordnet über den Namen neu zu. Wer in Rentman anders heißt, wird über den Namen angeglichen oder ausgeblendet.

