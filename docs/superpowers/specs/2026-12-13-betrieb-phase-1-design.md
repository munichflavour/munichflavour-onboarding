# Rentman ablösen, Phase 1: Kunden, Orte und Lager

Stand: 13.12.2026. Entwurf zur Freigabe durch den Inhaber. Gehört zum Gesamtkonzept
`docs/superpowers/specs/2026-12-13-rentman-abloesung-design.md` (Abschnitte 5, 6.1, 6.2, 7 und 11).

## 1. Worum es geht

Die App bekommt eine eigene, laufend aktuelle Kopie der Kunden, Orte und Artikel aus Rentman. Sie ist die Grundlage
für alles Weitere: Projekte (Phase 2) brauchen Kunden, Orte und Material, Angebote und Rechnungen (Phase 4 und 5)
brauchen Preise, Steuersätze und Rechnungsadressen. Am Stichtag ist derselbe Import der Umzug.

Im Schattenbetrieb sieht das nur der Entwickler-Admin unter „Projekte (Test)“. In Rentman wird nur gelesen.

**Fertig, wenn** (aus dem Gesamtkonzept): Anzahlen und Stichproben stimmen mit Rentman überein. Genauer: Der
Abgleich (Abschnitt 6) zeigt für jede Liste keine ungeklärte Abweichung, und der Inhaber hat das Testprotokoll
der Phase abgehakt.

## 2. Ziele, Nicht-Ziele, was nicht passieren darf

**Ziele**
- Import von Kontakten (getrennt in Kunden und Orte), Ansprechpartnern, Artikelgruppen, Artikeln, Sets mit
  Inhalt, Steuerklassen und der Gesamtmenge des Mietmaterials. Jede Nacht und auf Knopfdruck.
- Schreibgeschützte Ansichten mit Suche: Kunden, Orte, Lager.
- Testdatensätze (Testkunde, Testort, Testartikel) frei anlegen, ändern und löschen.
- Importprotokoll und Abgleich mit Rentman.
- Liste „Mögliche Doppelte“ unter den Kunden, damit das Büro sie vor dem Stichtag in Rentman bereinigen kann.

**Nicht-Ziele in Phase 1**
- Projekte, Projektmaterial, Verfügbarkeit je Datum (Phase 2). Projekte werden in Phase 1 nur gelesen, um zu
  entscheiden, wer Kunde und wer Ort ist und welche Privatkunden übernommen werden; gespeichert wird davon nur
  das Ergebnis.
- Kunden zusammenführen in der App. Importierte Daten sind schreibgeschützt; Doppelte werden in Rentman
  bereinigt, der nächste Import übernimmt das.
- Lagerort, Bilder, Packhinweise pflegen (Rentman hat sie kaum gefüllt, Abschnitt 11 des Konzepts). Die Felder
  gibt es, sie bleiben leer, bis sie gebraucht werden.
- Gästezahl-abhängige Mengen in Sets (kommt mit den Angeboten, Phase 4).

**Darf nicht passieren**
- Mitarbeiter oder der Büro-Admin sehen etwas davon oder bekommen eine Nachricht (Regeln aus Abschnitt 5.1 des
  Konzepts: alles am versteckten Router, 404 für alle anderen, nichts in `public/`).
- Irgendein Schreibzugriff auf Rentman.
- Der Rentman-Schlüssel erscheint in Antworten, Protokollen oder im Browser.
- Ein Fehler im Import stört die heutigen Programme (Eventabschluss, Anfragen, Catering).
- Privatkunden ohne Projekt in den letzten 3 Jahren landen in der App.

## 3. Welche Wege es gab

Das Gesamtkonzept legt fest, dass die App eigene Tabellen bekommt und nachts importiert (Abschnitt 5.2). Offen
war nur, wie die Daten abgelegt werden:

| Weg | Vorteil | Nachteil |
|---|---|---|
| **A. Eigene Spalten je Feld** (gewählt) | Spätere Phasen und der Stichtag arbeiten mit klaren Feldern; nur benötigte Personendaten liegen in der App | Jedes neue Feld braucht eine Migration |
| B. Rentman-Antwort roh als JSON speichern, beim Anzeigen auslesen | Schneller Import, nichts geht verloren | Alle Personendaten, auch ungenutzte, lägen in der App; jede Phase müsste das Rentman-Format kennen |
| C. Nicht speichern, bei jedem Aufruf Rentman fragen | Kein Import | Am Stichtag gibt es nichts zum Umziehen; langsam; abhängig von Rentman |

Gewählt ist A, weil am Stichtag genau diese Tabellen die Daten tragen und weil es datensparsam ist. Zur Erkennung
von Änderungen speichert der Import je Datensatz nur einen Prüfwert (Hash) der übernommenen Felder.

## 4. Was übernommen wird

### 4.1 Kunden und Orte

Rentman führt beide in einer Liste. Die App entscheidet über die Projekte:

- Ein Kontakt, der bei einem Projekt als **Kunde** eingetragen ist, wird **Kunde**.
- Ein Kontakt, der nur als **Ort** eingetragen ist, wird **Ort**.
- Ist er beides (zum Beispiel ein Hotel, das selbst bucht und auch Veranstaltungsort ist), steht er in beiden
  Listen; es bleibt ein Datensatz.
- Eine **Firma ohne Projekt** wird Ort, wenn sie in Rentman im Ordner „Orte“ liegt (dort legen die Anfragen neue
  Orte an), sonst Kunde (oft angelegte, aber noch nicht gebuchte Interessenten).
- Ein **Privatkontakt** wird nur übernommen, wenn er bei einem Projekt der letzten 3 Jahre als Kunde oder Ort
  eingetragen ist (Entscheidung 2). Maßgeblich ist das Ende des Projekts; Projekte in der Zukunft zählen mit.
  Jeder Status zählt, auch Anfrage, Option und abgesagt: Auch daraus kann es noch Rückfragen oder Ansprüche geben,
  und 3 Jahre entsprechen der üblichen Verjährungsfrist (Vorschlag des Bauenden).
  Fällt ein Privatkontakt später aus dem Zeitraum, löscht der nächste Import ihn samt Ansprechpartnern aus der
  App (Rentman hat ihn weiter); das Protokoll nennt nur die Anzahl.
- Ansprechpartner von Firmen werden nur übernommen, wenn die Firma in den letzten 3 Jahren ein Projekt hatte
  (Vorschlag aus Abschnitt 11 des Konzepts). Fällt die Firma aus dem Zeitraum, löscht der nächste Import ihre
  Ansprechpartner wie bei Privatkontakten; die Firma selbst bleibt. Ansprechpartner von Privatkontakten kommen mit
  ihrem Kontakt.

Felder je Kunde oder Ort, soweit Rentman sie füllt: Art (Firma oder privat), Name bzw. Vor- und Nachname,
Anschrift, abweichende Rechnungsanschrift, E-Mail, Telefon, USt-IdNr., Zahlungsziel, Ordner aus Rentman (nur als
Hinweis). Die Leitweg-ID gibt es in Rentman nicht als festes Feld; sie bleibt in Phase 1 leer und wird in Phase 5
geklärt (öffentliche Auftraggeber sind selten).

Ansprechpartner: Name, Funktion, E-Mail, Telefon, Handy, zugehöriger Kontakt.

### 4.2 Lager

- **Gruppen:** die Ordner der Artikel aus Rentman, mit ihrer Rangfolge (Ordner in Ordnern bleiben verschachtelt).
- **Artikel:** Name, Gruppe, Art, Preis (netto, in Cent), Einheit, Steuerklasse, Bemerkung für Kunden (die
  externe Bemerkung aus Rentman, 54 % gefüllt), Rentman-Nummer.
- **Art** (Abschnitt 6.2 des Konzepts): Miete in Rentman wird **Mietmaterial**. Verkauf wird **Verbrauch** oder
  **Leistung**; Rentman unterscheidet das nicht. Die App ordnet über die Gruppe zu: Gruppen wie Personal,
  Transport und Pauschalen sind Leistung, alles andere Verbrauch. Die Zuordnung je Gruppe stellt der
  Entwickler-Admin in der App ein (eigene Tabelle, der Import überschreibt sie nicht); Untergruppen erben sie,
  solange sie keine eigene haben. Ohne Zuordnung gilt Verbrauch. Einzelne Artikel lassen sich abweichend
  einstellen, auch Artikel ohne Gruppe (in Rentman 24 %). Die Liste „Art prüfen“ zeigt Verkaufsartikel, deren Art
  nur aus dieser Grundregel kommt, damit nichts unbemerkt falsch einsortiert ist.
- **Gesamtmenge** nur für Mietmaterial: die Summe der Lagerbewegungen des Artikels in Rentman (ein eigenes
  Bestandsfeld liefert die Schnittstelle nicht). Verbrauch und Leistung
  haben keinen Bestand (Entscheidung 3).
- **Sets:** Kopf wie ein Artikel, dazu der Inhalt (Artikel und feste Menge) in Rentman-Reihenfolge.
- **Steuerklassen:** 19 %, 7 %, „Kein Steuersatz“, mit Rentman-Verweis.

## 5. Was der Entwickler-Admin sieht

Alles unter `/betrieb/` (Kachel „Projekte (Test)“), neue Unterseiten am bestehenden versteckten Router.

```
Projekte (Test)
  Kunden      [Suche ........]  Filter: alle | Firmen | Privat | Test
              Name                 Art     Ort/PLZ         Ansprechp.  Herkunft
              Beispiel GmbH        Firma   80331 München   2           Rentman
              Testkunde Muster     privat  80469 München   0           Test
  Orte        wie Kunden, ohne Zahlungsdaten
  Lager       Gruppen links (aufklappbar), Artikel rechts: Name, Art, Preis, Einheit, Steuer, Menge
  Import      [Jetzt importieren]  letzter Lauf, Protokoll der letzten Läufe
  Abgleich    Tabelle je Liste, Stichprobe, Mögliche Doppelte, Testprotokoll
```

- Detailseite je Kunde oder Ort: alle Felder, Ansprechpartner, Hinweis „Kunde“, „Ort“ oder beides, Link
  „In Rentman öffnen“.
- Detailseite je Artikel oder Set: alle Felder, bei Sets der Inhalt mit Mengen.
- Importierte Datensätze zeigen keine Bearbeiten-Knöpfe. Testdatensätze tragen das Schild „Test“, lassen sich
  anlegen („Testkunde anlegen“, „Testort anlegen“, „Testartikel anlegen“), ändern und löschen.
- Am Handy (390 px) als Liste mit Linien, am Desktop zweispaltig, Designsprache „Bar-Karte“ wie die bestehende
  Seite `/betrieb/`.

## 6. Import, Protokoll und Abgleich

**Import** (`modules/betrieb/import/`)
- Liest nur mit GET, über dieselbe Verbindung wie die Bestandsaufnahme, seitenweise mit kurzen Pausen.
- Läuft jede Nacht und auf Knopfdruck; nie zwei Läufe gleichzeitig.
- Schreibt alles eines Laufs in einer Transaktion. Bricht Rentman ab, bleibt der alte Stand vollständig erhalten
  und das Protokoll nennt den Fehler mit einer eigenen Meldung (nie Adresse, Schlüssel oder Antworttext).
- Überschreibt nur Datensätze mit Herkunft Rentman. Was es in Rentman nicht mehr gibt, bekommt ein
  „verschwunden am“ und bleibt sichtbar markiert (Ausnahme: Privatkontakte außerhalb der 3 Jahre, siehe 4.1).
- Gleicher Rentman-Stand ergibt keine Änderung (Prüfwert je Datensatz).

**Protokoll** je Lauf: Beginn, Dauer, Ergebnis, je Liste neu, geändert, unverändert, verschwunden, nicht
übernommen (mit Grund, zum Beispiel „privat, ohne Projekt in 3 Jahren“). Keine Namen.

**Abgleich**
- Je Liste: Anzahl in Rentman, Anzahl in der App, Differenz mit Grund. Ziel: jede Differenz ist erklärt.
- Stichprobe: Auf Knopfdruck holt die App 10 zufällige Datensätze je Liste frisch aus Rentman und vergleicht
  Feld für Feld mit der App. Unterschiede stehen dort mit Feldnamen; dazu der Link „In Rentman öffnen“ zum
  Nachschauen von Hand.
- Mögliche Doppelte: Kunden mit gleichem Namen, gleicher E-Mail oder gleicher USt-IdNr.
- Testprotokoll (Abschnitt 5.3 des Konzepts) mit diesen Punkten: Import auf Knopfdruck läuft; zweiter Lauf
  ändert nichts; Anzahlen erklärt; Stichproben ohne Unterschied; zehn bekannte Kunden und zehn bekannte Artikel
  von Hand mit Rentman verglichen; Testkunde und Testartikel angelegt, geändert, gelöscht; mit dem Büro-Admin
  und dem Test-Mitarbeiterkonto geprüft, dass nichts zu sehen ist.

## 7. Tabellen (Vorschlag des Bauenden)

Neue Einträge in `MIGRATIONS` (`modules/betrieb/schema.js`), alle mit `rentman_id` (eindeutig, leer bei
Testdaten), `herkunft` (`rentman` oder `app`), `test`, `verschwunden_am`, `pruefwert`, `importiert_am`:

- `bt_kontakte` (Kunden und Orte, mit `ist_kunde`, `ist_ort`)
- `bt_ansprechpartner`
- `bt_ordner` (alle Ordner aus Rentman; die der Artikel sind die Gruppen), `bt_art_regeln` (Art je Gruppe oder je Artikel, nur in der App gepflegt, vom Import unberührt)
- `bt_artikel` (Artikel und Sets), `bt_set_inhalt`
- `bt_steuerklassen`
- `bt_import_laeufe` (Protokoll)

Beträge in Cent. Datensätze des Testkontos oder mit `test = 1` zählen in keinem Abgleich mit.

## 8. In welchen Schritten gebaut wird

Jeder Schritt ein eigener Pull Request, alles versteckt, jeweils mit Tests (zuerst fehlschlagend):

1. Tabellen und Import von Steuerklassen, Gruppen, Artikeln und Sets; Protokoll; Knopf „Jetzt importieren“.
2. Ansicht Lager mit Suche, Zuordnung der Gruppen zu Verbrauch oder Leistung, Testartikel.
3. Import von Kontakten und Ansprechpartnern mit Einteilung in Kunden und Orte und der 3-Jahres-Regel.
4. Ansichten Kunden und Orte, Testkunde und Testort, Mögliche Doppelte.
5. Abgleich mit Stichprobe, nächtlicher Lauf, Testprotokoll.

## 9. Was dem Bauenden überlassen ist

- Welche Rentman-Felder genau welchem App-Feld entsprechen. Grundlage sind die Feldnamen mit Füllgrad aus dem
  Bericht der Bestandsaufnahme vom 13.12.2026 und die öffentliche Dokumentation der Rentman-Schnittstelle; Tests
  arbeiten mit erfundenen Daten. Ob die Zuordnung stimmt, zeigt erst der erste versteckte Lauf im Live-System mit
  dem Abgleich (Abschnitt 6); Abweichungen werden in einem eigenen Pull Request korrigiert. Echte Daten gibt es
  außerhalb des Live-Systems nicht.
- Uhrzeit des nächtlichen Laufs, Seitengröße und Pausen.
- Ob Projekte für die Einteilung über alle 2500 gelesen oder nach Zeitraum gefiltert werden, solange das Ergebnis
  dasselbe ist.
- Aufteilung in Dateien unter `modules/betrieb/import/` und `modules/betrieb/web/`.
