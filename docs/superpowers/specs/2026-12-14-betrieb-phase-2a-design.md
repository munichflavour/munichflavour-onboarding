# Rentman ablösen, Phase 2a: Projekte und Material

Stand: 14.12.2026. Entwurf zur Freigabe durch den Inhaber. Gehört zum Gesamtkonzept
`docs/superpowers/specs/2026-12-13-rentman-abloesung-design.md` (Abschnitte 5, 6.3, 6.4, 7 und 11) und baut auf
Phase 1 auf (`docs/superpowers/specs/2026-12-13-betrieb-phase-1-design.md`).

## 1. Worum es geht

Phase 2 des Gesamtkonzepts (Projekte, Materialplanung, Packliste, Lieferschein) ist nach dem Gespräch mit dem
Inhaber am 14.12.2026 in drei Schritte geteilt, jeder mit eigenem Entwurf und Testprotokoll:

- **2a Projekte und Material** (dieser Entwurf): Projekte mit Material aus Rentman einlesen, Testprojekte,
  Warnung vor Überbuchung.
- **2b Rezepte und Mengenregeln:** Die App rechnet die Mengen selbst (Zutaten nach Rezept in ml auf die
  Maximalmenge, auf halbe Flaschen aufgerundet; Anteil je Cocktail pro Event; Gläser nach Drinks; Barequipment
  nach Zahl der Barkeeper; ohne Regel trägt der Packer ein). Rezepte werden aus den Rentman-Sets vorbelegt.
  Rentman dient nur zum Vergleich, Abweichungen werden erklärt (Weg B, vom Inhaber gewählt).
- **2c Eventmappe am Handy:** Packen und Rücklauf am Handy durch die dafür Eingeteilten, Eventinfos für die
  Barkeeper mit Link zur Navigation, Fehlliste für den Admin, Unterschrift des Kunden zur Erhöhung der
  Abnahmemenge am Handy, Kleidungsgröße aus dem Konto, Fahrzeug aus einer Liste, PDF als Reserve.

Damit gilt für die ganze Phase 2: **Einen Lieferschein für Kunden gibt es nicht** (der Inhaber braucht ihn nicht;
der heutige „Lieferschein“ in Rentman ist ein Infoblatt fürs Team und geht in der Eventmappe auf). Die
Eventabschluss-Checkliste fällt aus der Mappe weg, sie läuft schon in der App.

2a ist die Grundlage für 2b und 2c: ohne Projekte mit Zeiten, Kunde, Ort und Material keine Mengen und keine
Mappe. Im Schattenbetrieb sieht das nur der Entwickler-Admin unter „Projekte (Test)“. In Rentman wird nur gelesen.

**Fertig, wenn:** Für mindestens 10 echte Events stimmen Projekt (Kunde, Ort, Zeitplan, Status) und Material in
der App mit Rentman überein, der Abgleich zeigt keine ungeklärte Abweichung, eine absichtlich gebaute Überbuchung
in einem Testprojekt wird erkannt, und der Inhaber hat das Testprotokoll (Abschnitt 7) abgehakt.

## 2. Ziele, Nicht-Ziele, was nicht passieren darf

**Ziele**
- Import der Projekte mit Status, Projektart, Kunde, Ansprechpartner, Ort, Ansprechpartner vor Ort und Zeitplan,
  dazu das Projektmaterial in Gruppen und Positionen (Sets mit Inhalt). Jede Nacht und auf Knopfdruck, im selben
  Lauf wie Lager und Kontakte.
- Ansicht Projekte (Liste und Detail), schreibgeschützt für importierte Projekte.
- Testprojekte: neu anlegen oder „Als Testprojekt kopieren“, frei ändern und löschen.
- Verfügbarkeit des Mietmaterials und Warnung vor Überbuchung.
- Abgleich, Stichprobe und Testprotokoll für Projekte und Material.

**Nicht-Ziele in 2a**
- Mengen selbst rechnen, Rezepte, Anteile je Cocktail, Zahl der Barkeeper (2b).
- Packen, Rücklauf, Fehlliste, Eventinfos für Barkeeper, Unterschrift, Fahrzeuge, Kleidung, PDF (2c).
- Preise ändern, Rabatte, Summen, Angebote (Phase 4). Preise und Rabatte der importierten Positionen werden schon
  gespeichert, damit Phase 4 sie vergleichen kann, aber nicht angezeigt oder bearbeitet.
- Crew und Einsatzplanung (Phase 3).
- Statuswechsel automatisch aus Packen und Rücklauf (frühestens 2c).
- Projekte in Rentman bereinigen (das Büro bereinigt vor dem Stichtag selbst; die App zeigt nur auffällige
  Daten, siehe 4.1).

**Darf nicht passieren**
- Mitarbeiter oder der Büro-Admin sehen etwas davon oder bekommen eine Nachricht (versteckter Router, 404 für alle
  anderen, nichts in `public/`).
- Irgendein Schreibzugriff auf Rentman.
- Der Rentman-Schlüssel erscheint in Antworten, Protokollen oder im Browser.
- Ein Fehler oder ein langer Lauf des Imports stört die heutigen Programme (Eventabschluss, Anfragen, Catering).
- Testprojekte verfälschen die Übersicht der echten Überbuchungen.
- Ein halb gelesenes Projektmaterial ersetzt ein vollständiges (lieber den alten Stand behalten).

## 3. Welche Wege es gab

Weg B (eigene Rechnung, Rentman nur zum Vergleich) und die Aufteilung in 2a, 2b, 2c hat der Inhaber gewählt. Für 2a
selbst war offen, wie das Material gelesen wird:

| Weg | Vorteil | Nachteil |
|---|---|---|
| **A. Material je Projekt lesen** (gewählt) | Vollständig; ein Fehler betrifft nur ein Projekt; derselbe Weg wie der Eventabschluss heute | Viele Anfragen (rund 2 je Projekt im Zeitraum) |
| B. Alles Material in einer Liste lesen | Wenige Anfragen | Die Bestandsaufnahme brach bei 30000 Zeilen ab; die Zuordnung zum Projekt läuft nur über die Gruppe; ein Abbruch trifft alles |
| C. Nur zukünftige Projekte | Kleiner Import | Kein Abgleich mit vergangenen Events, kein Umzug der letzten 3 Jahre am Stichtag |

Gewählt ist A. Damit der nächtliche Lauf in das Zeitfenster passt, darf der Import das Material eines vergangenen
Projekts überspringen, wenn sich dessen Prüfwert seit dem letzten Lauf nicht geändert hat (siehe 6).

## 4. Was übernommen wird

### 4.1 Projekte

- **Zeitraum:** dieselbe Regel wie bei den Kunden: Projekte, deren Ende (bei fehlendem oder zu frühem Ende die
  Anlage) in den letzten 3 Jahren oder in der Zukunft liegt, jeder Status (`projektDatum` aus
  `import/einteilen.js`). Ältere Projekte bleiben im Rentman-Archiv. Fällt ein Projekt aus dem Zeitraum, löscht der
  nächste Import es samt Material aus der App; das Protokoll nennt nur die Anzahl.
- **Auffällige Daten:** Projekte mit Datum vor 2022 oder mehr als 2 Jahre in der Zukunft erscheinen im Abgleich
  unter „Auffällig“ (Hinweis für das Büro, in Rentman zu bereinigen). Übernommen werden sie nach der Regel oben.
- **Unterprojekte:** In Rentman hat jedes Projekt genau eins (2500 zu 2500). Die App kennt kein Unterprojekt; der
  Status kommt aus dem (einzigen) Unterprojekt. Hat ein Projekt doch mehrere, nimmt die App das erste nach
  Rentman-Reihenfolge und das Projekt erscheint im Abgleich unter „Auffällig“.
- **Felder:** Nummer, Name, Projektart (die 15 Rentman-Arten als Liste, nur übernommen), Status (die 11
  Rentman-Status als Liste, alle bleiben), Kunde und Ansprechpartner (Verweis auf `bt_kontakte` und
  `bt_ansprechpartner`), Ort und Ansprechpartner vor Ort (ebenso), Projektleitung aus Rentman nur als Name,
  Schlagworte, Rentman-Link.
- **Zeitplan:** Rentman kennt einen Planungszeitraum (gesamter Einsatz) und einen Nutzungszeitraum (das Event).
  Die App leitet daraus drei Abschnitte ab, wie sie die heutige Eventmappe zeigt: **Aufbau** = Beginn Planung bis
  Beginn Nutzung, **Service** = Nutzungszeitraum, **Abbau** = Ende Nutzung bis Ende Planung. Fehlt ein Abschnitt
  (gleiche Zeiten), entfällt er. Ob das mit der Mappe übereinstimmt, prüft das Testprotokoll an echten Events.
- **Gästezahl, Anlass, Hinweise fürs Team:** In der Eventmappe steht „Personenanzahl ca.“, „Event“ und ein freier
  Hinweis. Der Inhaber trägt sie in Rentman **im Projekt als Bemerkung** ein. Die App übernimmt diese Bemerkung als
  Text „Hinweise“ unverändert. Gästezahl und Anlass bekommen eigene Felder, die bei importierten Projekten leer
  bleiben (die Bemerkung ist freier Text) und bei Testprojekten von Hand gefüllt werden. Die Bestandsaufnahme zeigt
  in der Projektliste kein Bemerkungsfeld; welches Feld es in der Schnittstelle ist (eventuell nur beim Lesen eines
  einzelnen Projekts), klärt der Bauende beim ersten Lauf an einem bekannten Event (Abschnitt 11). Liefert die
  Schnittstelle die Bemerkung nicht, bleibt das Feld leer und das steht im Abgleich.
- **Verweise auf fehlende Kunden oder Orte:** Zeigt ein Projekt auf einen Kontakt, der nicht in der App ist (sollte
  nach der 3-Jahres-Regel nicht vorkommen), bleibt der Verweis leer und das Projekt erscheint unter „Auffällig“.

### 4.2 Material

- **Gruppen** des Projekts (Rentman: Materialgruppen) mit Name, Reihenfolge und Bemerkung.
- **Positionen** mit Artikel (Verweis auf `bt_artikel`), Name wie in Rentman, Menge, Reihenfolge, „optional“,
  Bemerkung für Kunden und intern, eigener Zeitraum falls abweichend. Preis, Rabatt und Faktor werden gespeichert,
  aber nicht angezeigt (Phase 4).
- **Sets:** Die Position des Sets und darunter die Positionen seines Inhalts, so wie Rentman sie im Projekt führt
  (mit Rentmans Mengen). Die App rechnet in 2a nichts selbst aus.
- **Abnahmemengen:** Positionen wie „Mindest-Abnahmemenge“ und „Maximal-Abnahmemenge“ sind in Rentman normale
  Positionen in der Gruppe der Drinks. 2a übernimmt sie wie jede andere Position. Dass die App sie als Mindest- und
  Höchstmenge erkennt und damit rechnet, kommt in 2b.

### 4.3 Verfügbarkeit und Überbuchung

- **Anzahl im Lager** (Wunsch des Inhabers, 14.12.2026): Für Material, das man nicht überbuchen darf (zum
  Beispiel die verschiedenen Bars, Stehtische, Gläser), steht in der App, wie viele es davon gibt. Zutaten wie
  Spirituosen, Sirup oder Eis sind Verbrauchsmaterial und bekommen keine Anzahl (Entscheidung 3 des Konzepts).
  - Die Anzahl pflegt der Entwickler-Admin in der Detailansicht eines Artikels im Lager („Anzahl im Lager“). Sie
    wird nur in der App gespeichert, der Import überschreibt sie nie, und sie gilt auch nach dem Stichtag weiter.
  - Solange in der App keine Anzahl eingetragen ist, gilt für Mietmaterial die Menge aus Rentman (Summe der
    Lagerbewegungen, Phase 1). Die Ansicht zeigt, woher die Zahl kommt („aus Rentman“ oder „in der App“).
  - Das Feld gibt es nur für Mietmaterial. Ist ein Artikel, den man zählen muss, in Rentman als Verkauf angelegt,
    stellt der Entwickler-Admin seine Art im Lager auf Mietmaterial um (dieselbe Einstellung je Artikel wie in
    Phase 1, um „Mietmaterial“ ergänzt). Umgekehrt lässt sich Mietmaterial, das nicht gezählt werden soll, auf
    Verbrauch stellen.
  - Eine Liste „Ohne Anzahl“ im Lager zeigt Mietmaterial ohne Anzahl (weder in der App noch aus Rentman), zuerst das,
    was in kommenden Projekten gebucht ist, damit man es nachträgt.
- **Was zählt:** nur Artikel mit einer Anzahl über 0. Bei Sets zählen die Inhalte, nicht der Set-Kopf, damit nichts
  doppelt zählt. Mietmaterial ohne Anzahl, das in einem kommenden Projekt gebucht ist, steht nicht als Überbuchung,
  sondern in der Liste „Ohne Anzahl“ und im Abgleich unter „Auffällig“.
- **Wann belegt:** auf die **genaue Uhrzeit** vom Beginn des Aufbaus bis zum Ende des Abbaus (Entscheidung des
  Inhabers: kein Vorlauf zum Packen, kein Rücklauf zum Spülen; endet Event A um 15 Uhr und beginnt Event B um 18 Uhr,
  können beide dasselbe Material nutzen). Hat eine Position einen eigenen Zeitraum, gilt der.
- **Welche Projekte belegen** (Entscheidung des Inhabers): belegt sind Bestätigt, Gepackt, Am Veranstaltungsort und
  Retour; Option zählt als „vorgemerkt“; Anfrage, Konzept, In Bearbeitung, Annulliert, Ausführung abgeschlossen und
  Abgerundet belegen nichts.
- **Optionale Positionen** (in Rentman als optional angeboten) zählen wie eine Option: vorgemerkt, nicht belegt
  (Entscheidung des Bauenden).
- **Überbuchung:** Für jeden Artikel wird die höchste gleichzeitige Belegung über alle belegenden Projekte
  ermittelt. Liegt sie über der Gesamtmenge, ist es eine Überbuchung (rot); erst durch Optionen darüber ist es
  „knapp“ (gold).
- **Testprojekte** zählen nie in der Übersicht der echten Überbuchungen. In der Ansicht eines Testprojekts rechnet
  die App aber das Testprojekt zusätzlich zu den echten Projekten, damit sich eine Überbuchung absichtlich bauen
  und prüfen lässt. Ist das Testprojekt eine Kopie, ersetzt es dabei sein Original (das Original zählt dann nicht
  mit), sonst wäre dasselbe Event doppelt gezählt (Entscheidung des Bauenden; das Testprojekt merkt sich, wovon es
  kopiert ist).

## 5. Was der Entwickler-Admin sieht

Alles unter `/betrieb/` (Kachel „Projekte (Test)“), neue Unterseiten am bestehenden versteckten Router, Design
„Bar-Karte“, Handy (390 px) und Desktop, Hell und Dunkel.

```
Projekte (Test)
  Projekte     [Suche ........]  Filter: kommend | vergangen | Test | alle   Status: alle v
               Datum        Nr.    Name                     Ort              Status       Warnung
               10.12.2026   1348   Weihnachtsfeier Beispiel  80335 München    Bestätigt    1 überbucht
               ...
  Projekt      Kopf: Name, Nr., Status, Art, Schild Test/Rentman, [Als Testprojekt kopieren] [In Rentman öffnen]
               Kunde (+ Ansprechpartner), Ort (+ Ansprechpartner vor Ort), Zeitplan Aufbau/Service/Abbau,
               Gästezahl, Anlass, Hinweise
               Material nach Gruppen, Sets aufklappbar, je Mietartikel ein Hinweis bei Überbuchung
  Überbuchungen  nächste 12 Monate: Artikel, Zeitraum, belegt / vorhanden, betroffene Projekte
```

- Die Liste zeigt am Handy Datum, Name und Status untereinander, am Desktop als Tabelle. Suche über Nummer, Name,
  Kunde und Ort.
- Importierte Projekte haben keine Bearbeiten-Knöpfe.
- **Testprojekte** tragen das Schild „Test“. Anlegen mit Name, Kunde, Ort, Zeitplan, Status, Art, Gästezahl,
  Anlass, Hinweisen; Material: Gruppe anlegen, Artikel aus dem Lager suchen und mit Menge hinzufügen (ein Set bringt
  seinen Inhalt aus `bt_set_inhalt` mit), Menge ändern, entfernen. „Als Testprojekt kopieren“ übernimmt alles eines
  importierten Projekts. Löschen entfernt das Testprojekt samt Material.
- Kunde, Ort und Artikel eines Testprojekts dürfen importierte oder Testdatensätze sein.

## 6. Import, Protokoll und Abgleich

- Neuer Teil `projekte` im bestehenden `runImport` nach `lager` und `kontakte` (braucht deren Ergebnis für die
  Verweise). Gleiche Regeln wie Phase 1: nur GET, erst alles holen, dann in einer Transaktion schreiben, Abbruch
  mit fester Meldung, `LEER`-Schutz bei leeren Listen trotz vorhandener Daten, nur `herkunft = 'rentman'`
  anfassen, Prüfwert je Datensatz, Protokoll ohne Namen.
- **Material:** je Projekt im Zeitraum gelesen. Liefert Rentman das Material eines Projekts nicht vollständig
  (Fehler mitten im Lesen), bricht der ganze Lauf ab und der alte Stand bleibt (lieber alt als halb).
  Vergangene Projekte (Ende vor heute minus 14 Tage), deren Prüfwert und Rentman-Änderungsdatum sich nicht
  geändert haben, darf der nächtliche Lauf überspringen. Zukünftige und laufende Projekte werden jedes Mal
  vollständig gelesen. Weil eine Änderung nur am Material das Änderungsdatum des Projekts vielleicht nicht
  verändert, liest der Lauf in der Nacht auf Sonntag alles vollständig, ebenso der Knopf „Alles neu lesen“ (für
  Stichprobe und Stichtag). Entscheidung des Bauenden.
- **Dauer:** Der Lauf darf die heutigen Programme nicht ausbremsen (Pausen zwischen Anfragen wie in Phase 1). Der
  Knopf „Jetzt importieren“ zeigt den Fortschritt. Der erste Lauf liest alles und darf länger dauern.
- **Protokoll** je Lauf zusätzlich: Projekte neu, geändert, unverändert, gelöscht (aus dem Zeitraum gefallen),
  Material gelesen und übersprungen.
- **Abgleich:** Anzahl Projekte im Zeitraum in Rentman und in der App; Anzahl Materialpositionen gesamt; Liste
  „Auffällig“ (Datum, mehrere Unterprojekte, fehlende Verweise). Die Stichprobe nimmt 10 zufällige Projekte und
  vergleicht Kopf und alle Positionen frisch mit Rentman.

## 7. Testprotokoll 2a

1. Import auf Knopfdruck läuft, auch der erste vollständige Lauf.
2. Zweiter Lauf ändert nichts.
3. Anzahlen erklärt, Liste „Auffällig“ durchgesehen.
4. Stichprobe ohne Unterschied.
5. Zehn echte Events von Hand mit Rentman und der Eventmappe verglichen: Kunde, Ort, Zeitplan, Status, Material.
6. Anzahl für alle Bars und anderes knappes Material eingetragen, Liste „Ohne Anzahl“ leer oder erklärt; eine
   Überbuchung absichtlich in einem Testprojekt gebaut und erkannt; eine bekannte echte Engstelle geprüft.
7. Testprojekt neu angelegt, ein echtes Projekt als Testprojekt kopiert, beide geändert und gelöscht.
8. Mit dem Büro-Admin und dem Test-Mitarbeiterkonto geprüft: nichts zu sehen.

## 8. Tabellen (Vorschlag des Bauenden)

Neuer Eintrag `MIGRATIONS[2]` in `modules/betrieb/schema.js`, mit den gemeinsamen Spalten aus Phase 1
(`rentman_id`, `herkunft`, `test`, `verschwunden_am`, `pruefwert`, `importiert_am`):

- `bt_status` und `bt_projektarten` (Listen aus Rentman)
- `bt_anzahl` (Anzahl im Lager je Artikel, nur in der App gepflegt, vom Import unberührt); die Art-Einstellung je
  Artikel aus Phase 1 (`bt_art_regeln`) kann zusätzlich „Mietmaterial“
- `bt_projekte` (Kopf, Zeiten als ISO-Zeit, Verweise auf Kontakte, Ansprechpartner, Status, Art)
- `bt_projekt_gruppen` und `bt_projekt_material` (Positionen mit `eltern_id` für Set-Inhalte)

Abhängige Zeilen löscht der Code selbst (Fremdschlüssel sind in der App ausgeschaltet).

## 9. In welchen Schritten gebaut wird

Jeder Schritt mit Tests, die zuerst fehlschlagen; alles versteckt, veröffentlicht als ein Pull Request am Ende
von 2a nach Rückfrage beim Inhaber:

1. Tabellen, Import von Status, Projektarten und Projekten mit Zeitraum-Regel und Zeitplan.
2. Import des Materials je Projekt mit Überspringen unveränderter vergangener Projekte.
3. Ansicht Projekte (Liste, Detail, Material) schreibgeschützt.
4. Testprojekte: anlegen, kopieren, ändern, löschen, Material bearbeiten.
5. Anzahl im Lager pflegen, Liste „Ohne Anzahl“, Verfügbarkeit, Überbuchungen, Abgleich, Stichprobe,
   Testprotokoll.

## 10. Antworten des Inhabers (14.12.2026)

1. Gästezahl, Anlass und Hinweise fürs Team stehen in Rentman im Projekt als Bemerkung (4.1).
2. Belegt sind Bestätigt, Gepackt, Am Veranstaltungsort und Retour; Option ist vorgemerkt; der Rest belegt nichts
   (4.3).
3. Belegt wird auf die genaue Uhrzeit, nicht der ganze Tag (4.3).
4. Für Material wie die Bars wird in der App hinterlegt, wie viele es gibt; Zutaten wie Spirituosen sind Verbrauch
   ohne Anzahl (4.3).

## 11. Was dem Bauenden überlassen ist

- Welche Rentman-Felder genau welchem App-Feld entsprechen (Grundlage: Bericht der Bestandsaufnahme und die
  öffentliche Dokumentation; Tests mit erfundenen Daten; der erste versteckte Lauf mit Abgleich zeigt, ob es
  stimmt). Vor allem, ob die Menge einer Set-Position aus `quantity` oder `quantity_total` kommt, und welches Feld
  die Bemerkung des Projekts trägt.
- Seitengröße, Pausen, Uhrzeit innerhalb des nächtlichen Fensters, Fortschrittsanzeige.
- Aufteilung in Dateien unter `modules/betrieb/import/`, `modules/betrieb/` und `modules/betrieb/web/`.
- Wie die höchste gleichzeitige Belegung berechnet wird, solange das Ergebnis stimmt.
