# Projektseite neu ordnen (Teil von Phase 2a)

Stand 15.12.2026, vom Inhaber freigegeben („Passt, schreib den Entwurf und bau es“).

## Worum es geht

Der Inhaber hat die Projektseite in Rentman gezeigt (13 Reiter, davon viele leer oder ungenutzt). Die Projektseite unter
„Projekte (Test)“ soll das Nützliche daraus übernehmen, aber auf **einer** Seite und am Handy untereinander. Wichtigste
Punkte aus Rentman: der Projektfortschritt („was fehlt noch“) und die Frage, wer etwas angelegt oder geändert hat.

## Ziele

1. **Kopf:** Nummer, Name, Status als Schild, Projektart, Kennzeichen Test oder Rentman. Darunter eine Zeile
   „Angelegt von … am …“ (Testprojekte) oder „Aus Rentman übernommen“ (importierte Projekte).
2. **„Was fehlt noch“** ganz oben, nur die offenen Punkte, sonst „Alles da“:
   Kunde fehlt, Ort fehlt, Zeitplan unvollständig, kein Material, N Positionen ohne Menge (gold),
   N Artikel knapp (gold), N Artikel überbucht (rot). Personal, Angebot und Rechnung kommen in ihren Phasen dazu.
3. **Zeitplan und Eckdaten:** Aufbau, Service, Abbau; Gäste, Anlass, Projektleitung, Schlagworte, Hinweise.
4. **Kunde und Ort:** Name, Anschrift mit Link zu Google Maps, Ansprechpartner mit anklickbarer Telefonnummer und Mail.
5. **Material:** wie bisher nach Gruppen. Oberste Positionen sind die Leistungen, bei importierten Projekten mit
   Stückpreis zur Ansicht („je 7,00 €“, keine Summen, keine Rabatte; Summen und Angebote bleiben Phase 4).
   Der Inhalt eines Sets klappt als „Was eingepackt wird (N)“ auf. Eine Position mit Menge 0 trägt das Schild
   „Menge fehlt“, außer ihre Eltern-Position hat selbst schon Menge 0 (sonst stünde das Schild an jeder Zutat).
6. **Verlauf:** wer wann was geändert hat, in Klartext, zugeklappt am Ende der Seite. Erfasst werden alle Änderungen
   an Testprojekten in der App: angelegt, als Kopie angelegt, Angaben geändert (je Feld „alt → neu“, lange Texte nur
   „geändert“), Gruppe hinzugefügt, umbenannt, gelöscht, Artikel hinzugefügt, Menge geändert, Artikel entfernt.
   Der Name wird beim Speichern festgehalten (bleibt auch, wenn das Konto später umbenannt oder gelöscht wird).
7. **Zumietung vorsehen (für 2c):** Positionen bekommen die Felder `zugemietet` und `lieferant`, noch ohne Oberfläche.
   In 2c entstehen daraus Zumietung bei Überbuchung und eine Bestellliste je Lieferant (meist Party Rent).

## Nicht-Ziele

- Mengen rechnen, Rezepte, Anteile je Cocktail (2b), Packen, Zumietung mit Bestellliste (2c), Team (Phase 3),
  Angebot und Rechnung (Phase 4 und 5).
- Accountmanager, Farbe, externe Referenz, Lagerstandort, Zusatzkosten, Organisieren: entfallen (Entscheidung Inhaber).
- Fahrzeit ab Lager (bräuchte einen Kartendienst mit eigenem Schlüssel).
- Wer ein Projekt in Rentman angelegt hat (liefert die Schnittstelle nicht verlässlich).

## Darf nicht passieren

- Alles bleibt hinter dem versteckten Router (404 für alle außer dem Entwickler-Admin), nichts in `public/`.
- Der Verlauf enthält keine Preise.
- Importierte Projekte bleiben schreibgeschützt; der Import schreibt keinen Verlauf.

## Wege

- **A (gewählt):** Verlauf als eigene Tabelle, geschrieben in den Funktionen, die Testprojekte ändern; „Was fehlt noch“
  rechnet der Server aus Projekt und Belegung. Einfach, testbar, die Seite zeigt nur an.
- B: Verlauf aus Datenbank-Triggern. Verworfen: kennt die angemeldete Person nicht und schreibt keinen Klartext.
- C: „Was fehlt noch“ nur im Browser rechnen. Verworfen: Die Admin-Startseite oder die Projektliste sollen den Stand
  später ebenfalls zeigen können.

## Daten

`MIGRATIONS[3]` in `modules/betrieb/schema.js`:
- `bt_projekt_verlauf (id, projekt_id, wann, user_id, wer, text)`, Index auf `projekt_id`; wird mit dem Testprojekt gelöscht.
- `bt_projekt_material` zusätzlich `zugemietet INTEGER NOT NULL DEFAULT 0` und `lieferant TEXT` (Kopie übernimmt beides).

## Dem Bauenden überlassen

Reihenfolge und Wortlaut der Hinweise, Aussehen des Verlaufs, wie der Maps-Link gebaut wird
(`https://www.google.com/maps/search/?api=1&query=<Anschrift>`), Tests.
