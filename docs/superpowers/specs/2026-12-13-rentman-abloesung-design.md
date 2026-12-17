# Rentman ablösen: Gesamtkonzept

Stand: 13.12.2026. Entwurf zur Freigabe durch den Inhaber.

## 1. Worum es geht

Munich Flavour (mobile Bar und Event-Catering) arbeitet heute mit Rentman für Mitarbeiterplanung,
Stundenerfassung, Projektplanung mit Materialplanung, Angebote, Rechnungen, Lieferscheine und Packlisten.
Rentman kann viel mehr, als ihr nutzt, und ist dadurch an mehreren Stellen zu kompliziert. Ziel ist ein Programm,
das genau auf eure Arbeit zugeschnitten ist: nur die Schritte, die eine mobile Bar und ein Catering brauchen, in
euren Begriffen, in der App „Munich Flavour“, die das Team schon täglich nutzt.

Es geht **nicht** darum, schnell Kosten zu sparen. Ihr lasst euch Zeit und testet jeden Teil ausführlich.

## 2. Ziele, Nicht-Ziele, Dinge, die auf keinen Fall passieren dürfen

**Ziele**
- Alle sieben Funktionen laufen in der eigenen App und sind einfacher als in Rentman.
- Alles wird im Hintergrund gebaut und mit echten Daten getestet, ohne dass Mitarbeiter etwas davon merken.
- An einem Stichtag wird Rentman auf einmal abgelöst. Rechnungen sind bis dahin nur Testrechnungen.
- Die bestehenden Programme (Anfragen, Catering-Kalkulator, Eventabschluss, Kartengenerator, Buchhaltung)
  arbeiten nach dem Stichtag mit den Daten der eigenen App statt mit Rentman.

**Nicht-Ziele (vorerst)**
- Funktionen, die ihr in Rentman nicht nutzt (zum Beispiel Fahrzeugplanung, Seriennummern, Wartung,
  Unteranmietung), sofern die Bestandsaufnahme nichts anderes zeigt.
- Kundenportal mit Online-Annahme von Angeboten. Kann später kommen.
- Ein Programm für andere Firmen. Es wird für Munich Flavour gebaut.

**Darf auf keinen Fall passieren**
- Mitarbeiter sehen halbfertige Bereiche, bekommen Push-Nachrichten oder E-Mails aus dem Schattenbetrieb.
- Kunden bekommen vor dem Stichtag etwas aus der neuen App (Angebot, Rechnung, Lieferschein).
- Eine Testrechnung sieht aus wie eine echte oder landet in der echten Buchhaltung.
- Die neue App schreibt vor dem Stichtag irgendetwas nach Rentman.
- Ein Ausfall des Rentman-Imports stört die heutigen Programme.

## 3. Rahmenbedingungen

**Recht und Steuern** (vor dem Stichtag mit dem Steuerberater abstimmen)
- **Rechnungen (GoBD):** lückenlose, eindeutige Rechnungsnummern; eine fertige Rechnung wird nie mehr geändert,
  Korrekturen nur über Storno bzw. Gutschrift; Aufbewahrung von Rechnung und Datei für die gesetzliche Frist;
  eine kurze Verfahrensdokumentation (wie Rechnungen entstehen und gespeichert werden).
- **E-Rechnung:** Rechnungen an Firmen müssen je nach Umsatz ab 2027 bzw. spätestens 2028 elektronisch sein
  (ZUGFeRD: PDF mit eingebettetem XML, Profil EN 16931; für öffentliche Auftraggeber XRechnung). Die neue App
  erzeugt beides und prüft es gegen einen offiziellen Validator.
- **Steuersätze je Position:** Getränke 19 %, Speisen je nach Leistung 7 % oder 19 %, Personal und Miete 19 %.
  Jeder Artikel hat einen Standard-Steuersatz, jede Position lässt ihn ändern. Die Zuordnung bestätigt der
  Steuerberater.
- **Arbeitszeit:** Für Minijobber und Aushilfen müssen Beginn, Ende und Dauer der Arbeit spätestens 7 Tage
  danach aufgezeichnet sein und mindestens 2 Jahre aufbewahrt werden (Mindestlohngesetz). Die Stundenerfassung
  erfüllt das.
- **Datenschutz:** Kunden- und Mitarbeiterdaten bleiben in der App-Datenbank auf Railway, mit Datensicherung.

**Technik**
- Gebaut wird im Portal (`munichflavour/munichflavour-onboarding`): dort sind Mitarbeiter, Anmeldung, Rollen,
  Push-Nachrichten, Design „Bar-Karte“ und die Programme, die heute an Rentman hängen. Neues Modul
  `modules/betrieb/` (Arbeitsname, im Code; in der Oberfläche heißen die Bereiche „Projekte“, „Lager“, „Kunden“,
  „Einsatzplanung“, „Stunden“, „Angebote“, „Rechnungen“). Dieselbe SQLite-Datenbank, eigene Tabellen mit Vorsilbe
  `bt_`.
- Ein Merge nach `main` geht sofort live. Deshalb wird laufend veröffentlicht, aber versteckt (siehe 5.1).
- Die Rentman-API wird bis zum Stichtag **nur lesend** genutzt (wie heute in `modules/catering/rentman.js`).
  Der Token `RENTMAN_API` steht nie in Antworten oder Logs.
- Design, Hell und Dunkel, Handy (390 px) und Desktop wie im Rest der App (`DESIGN.md` Teil B).
- Jede neue Funktion bekommt einen Test, der vorher fehlschlägt; Oberflächen werden mit Playwright geprüft.

## 4. Welche Wege es gab

| Weg | Vorteil | Nachteil |
|---|---|---|
| **A. Bereich für Bereich live schalten** | Früh echte Praxis, kleine Schritte | Lange Zeit zwei Programme nebeneinander, Mitarbeiter merken jede Umstellung |
| **B. Getrennter Bauzweig, am Ende alles auf einmal zusammenführen** | Live-System bleibt unberührt | Monatelang kein echter Test, riesiges Zusammenführen am Ende bricht leicht die Teile, die Mitarbeiter täglich nutzen |
| **C. Unsichtbar bauen, Schattenbetrieb mit echten Daten, ein Stichtag** (gewählt) | Mitarbeiter merken nichts, jeder Teil wird mit euren echten Events getestet, der Umzug der Daten ist bis zum Stichtag schon oft gelaufen | Ein Import aus Rentman muss gebaut und gepflegt werden |

Der Inhaber hat sich für **C** entschieden, mit Rechnungen ebenfalls im Schattenbetrieb (nur Testrechnungen).

## 5. So funktioniert der Schattenbetrieb

### 5.1 Unsichtbar veröffentlichen

- Ein Schalter je Person: Tabelle `bt_access (user_id, since)`. Nur wer dort steht, sieht die neuen Bereiche.
  Am Anfang der Inhaber (Entwickler-Admin) und das Test-Mitarbeiterkonto (Abschnitt 10, Punkt 5); später auf
  Wunsch einzelne Vertraute.
- Alle neuen Seiten und `/api/betrieb/*`-Routen prüfen den Schalter serverseitig (404 für alle anderen, damit
  nicht einmal sichtbar ist, dass es sie gibt). Test: Mitarbeiter und Admin ohne Schalter bekommen 404.
- Auf der Admin-Startseite erscheint die Kachel „Projekte (Test)“ nur mit Schalter.
- Push-Nachrichten und E-Mails aus `modules/betrieb/` laufen über eine eigene Sendefunktion, die vor dem
  Stichtag nur an Personen mit Schalter zustellt. Test: ein Mitarbeiter ohne Schalter bekommt nie etwas.
- Ein globaler Zustand `bt_meta.modus`: `schatten` (Standard) oder `live` (ab dem Stichtag). Er steuert, ob
  Rentman oder die App führt (5.4).

### 5.2 Import aus Rentman

- `modules/betrieb/import/` liest jede Nacht und auf Knopfdruck alles Nötige aus Rentman (nur GET), zum Beispiel
  Kontakte, Kontaktpersonen, Artikel und Artikelgruppen, Sets, Bestände, Projekte, Unterprojekte, Status,
  Projektmaterial, Funktionen, Crew-Einteilungen, Zeiterfassung, Verfügbarkeiten, Angebote, Rechnungen,
  Steuerklassen. Welche Endpunkte es genau gibt und welche ihr füllt, klärt Phase 0.
- Jeder Datensatz trägt `rentman_id` und `herkunft = 'rentman'`. Neu in der App angelegte tragen
  `herkunft = 'app'`, im Schattenbetrieb zusätzlich `test = 1`.
- Der Import überschreibt nur Datensätze mit Herkunft Rentman. Was es in Rentman nicht mehr gibt, wird markiert,
  nicht gelöscht.
- Der Import ist auf Wiederholung ausgelegt (gleicher Stand ergibt keine Änderung) und schreibt ein Protokoll:
  Anzahl je Art, neue, geänderte, verschwundene Datensätze, Fehler. Fehler stören die heutigen Programme nicht.
- Derselbe Import ist am Stichtag der Umzug.

### 5.3 Testen mit echten Daten

- **Importierte Daten sind schreibgeschützt** (der nächste Import würde Änderungen überschreiben). Jedes
  importierte Projekt lässt sich mit „Als Testprojekt kopieren“ duplizieren und dann frei bearbeiten.
- **Testprojekte** legt der Inhaber frei an, um Abläufe auszuprobieren (Anfrage, Projekt, Material, Einteilung,
  Angebot, Packliste, Lieferschein, Testrechnung).
- **Abgleichsberichte:** Für jedes importierte Projekt rechnet die App aus denselben Positionen Angebots- und
  Rechnungssumme selbst und vergleicht sie mit Rentman (netto, Steuer je Satz, brutto). Ebenso Packliste gegen
  Projektmaterial und Einteilung gegen Rentman-Crew. Abweichungen stehen in einer Liste „Unterschiede zu Rentman“
  mit Grund. Ziel vor dem Stichtag: keine ungeklärten Unterschiede bei den Projekten der letzten Monate.
- **Testprotokoll je Phase:** eine Checkliste der Abläufe, die der Inhaber mit echten Events durchgeht und abhakt
  (in der App unter „Projekte (Test)“, gespeichert mit Datum). Eine Phase gilt erst als fertig, wenn ihr Protokoll
  vollständig ist.

### 5.4 Was im Schattenbetrieb führt

| Bereich | bis zum Stichtag | ab dem Stichtag |
|---|---|---|
| Alle Daten | Rentman (App liest nur) | App |
| Anfragen | legt in Rentman an | legt in der App an |
| Eventabschluss, Catering, Kartengenerator | lesen aus Rentman | lesen aus der App |
| Ausgangsrechnungen in der Buchhaltung | PDF aus Rentman über Drive | direkt aus der App |

Für jedes dieser Programme wird die neue Quelle schon vorher gebaut und hinter `bt_meta.modus` versteckt. In der
Generalprobe (Phase 7) laufen beide Quellen nebeneinander und werden verglichen.

## 6. Die Bereiche

Die Einzelheiten jedes Bereichs werden in seiner Phase mit dem Inhaber festgelegt (was nervt in Rentman, was
wird wirklich gebraucht). Hier der Rahmen.

### 6.1 Kunden
Firmen und Privatkunden mit Rechnungsadresse, Ansprechpartnern, E-Mail, Telefon, USt-IdNr., Leitweg-ID für
öffentliche Auftraggeber, Zahlungsziel. Suche, doppelte Kunden zusammenführen.

### 6.2 Lager (Artikel und Material)
- Artikelgruppen wie heute in Rentman (zum Beispiel Bars, Gläser, Getränke, Cocktails, Equipment, Personal,
  Pauschalen, Catering).
- Arten: **Mietmaterial** (kommt zurück, hat einen Bestand, Verfügbarkeit je Datum), **Verbrauch** (Getränke,
  Zutaten: wird verbraucht, abgerechnet nach Menge, Anbindung an den Eventabschluss), **Leistung** (Personal,
  Transport, Pauschalen: kein Bestand).
- **Sets/Pakete:** zum Beispiel „Cocktailbar 4 Stunden“ enthält Bar-Modul, Gläser, Grundausstattung; Menge des
  Inhalts optional abhängig von der Gästezahl.
- Preis, Einheit, Standard-Steuersatz, Lagerort, Packhinweis.

### 6.3 Projekte und Materialplanung
- Projekt: Kunde, Anlass, Ort, Datum und Zeiten (Aufbau, Event, Abbau), Gästezahl, Status (Anfrage, Angebot,
  bestätigt, abgeschlossen, abgesagt), Notizen. Auch mehrtägig und mit Unterbereichen, falls Phase 0 zeigt, dass
  ihr Unterprojekte nutzt.
- Material als Gruppen und Positionen mit Menge, Preis, Rabatt, Steuersatz.
- **Verfügbarkeit:** Für Mietmaterial zeigt die App je Zeitraum (inklusive Vorlauf zum Packen und Rücklauf), ob
  genug da ist, und warnt bei Überbuchung.
- Aus einer Anfrage (Modul Anfragen) wird nach dem Stichtag direkt ein Projekt in der App.

### 6.4 Packliste und Lieferschein
- **Packliste** aus dem Material eines Projekts: nach Lagerort bzw. Gruppe sortiert, Sets aufgelöst, Menge,
  Packhinweis. Am Handy zum Abhaken beim Packen und beim Rückräumen (fehlt etwas, wird es vermerkt), dazu als PDF.
- **Lieferschein** für den Kunden: Projekt, Lieferadresse, Datum, gelieferte Positionen ohne Preise,
  Unterschriftsfeld, als PDF im Design von Munich Flavour.

### 6.5 Einsatzplanung (Mitarbeiter)
- Je Projekt Funktionen (zum Beispiel Barchef, Barkeeper, Service, Fahrer) mit Anzahl und Zeiten.
- Der Inhaber teilt Personen ein; Hinweise bei Doppelbuchung und bei gemeldeter Abwesenheit.
- Nach dem Stichtag: Mitarbeiter sehen ihre Einsätze in der App (heute schon „Deine Events“), sagen zu oder ab,
  tragen Tage ein, an denen sie nicht können. Push bei neuer Einteilung und bei Änderungen.
- Im Schattenbetrieb testet das der Inhaber mit Testkonten, nie mit echten Mitarbeitern.

### 6.6 Stunden
- Beginn, Ende, Pausen je Einsatz. Quelle ist zuerst der Eventabschluss (Auftragszeiten dort), dazu eigene
  Einträge für Arbeit ohne Event (Lager, Packen, Werkstatt).
- Mitarbeiter sehen und ergänzen ihre Stunden; der Inhaber gibt frei. Danach nur noch mit Vermerk änderbar.
- Monatsübersicht je Person und Export für die Lohnabrechnung (PDF und CSV). Anbindung an die Überstunden, die
  es im Portal schon gibt.
- Erfüllt die Aufzeichnungspflicht (7 Tage, 2 Jahre Aufbewahrung).

### 6.7 Angebote
- Aus dem Projekt: Positionen, Pakete, optionale Positionen, Rabatt, Gültigkeit, Einleitungs- und Schlusstext.
- Fortlaufende Angebotsnummer, Versionen (Angebot 1, 2, ...), PDF im eigenen Design.
- Im Schattenbetrieb mit Wasserzeichen „Test“ und eigener Testnummer, kein Versand an Kunden.
- Nimmt der Kunde an, setzt der Inhaber das Projekt auf „bestätigt“.
- **Aufbau für den Kunden** (vorgemacht in der Demo, Kunden-Sicht): persönliche Anrede mit Namen statt „Damen und Herren“,
  Eckdaten oben (Wann, Wo mit Anschrift, Gäste, Preis brutto mit „gültig bis“), drei Schritte (Ansehen, Annehmen, Feiern),
  Ablauf als Tabelle je Tag (Aufbau ab, Ausschank, Abbau bis), Leistungen nach Bereich (Bar, Service und Personal, Getränke,
  Dazu gebucht) mit Bild, Pauschalen mit Haken-Liste, was enthalten ist, Personal nach Stunden („X Std. × Satz“, abgerechnet
  nach tatsächlichen Stunden), Getränke mit Mindest- und Höchstmenge und Getränkekarte, Preis mit Höchstbetrag, falls alle
  Drinks getrunken werden. Zum Schluss Ansprechpartner mit Foto und Gruß, Fußzeile mit Firmendaten.
- **Extras:** Unter „Das passt noch dazu“ stehen Zusatzleistungen. „Interessiert mich“ legt eine Frage an, das Büro schickt
  ein angepasstes Angebot. Kein Kauf mit einem Klick, damit Preis und Bestand geprüft bleiben.
- **Auftragsbedingungen** als bearbeitbare Textbausteine (Lieferung und Aufbau, Stornierung mit Staffel, Zahlung) zum
  Aufklappen im Angebot; mit der Annahme bestätigt der Kunde, sie gelesen zu haben. Die Storno-Staffel muss erlauben
  nachzuweisen, dass ein geringerer Schaden entstanden ist; die Texte vor dem Einsatz rechtlich prüfen lassen.
- **Für andere Firmen vorbereitet:** Firmendaten, Logo, Gültigkeit in Tagen, Zahlungsziel, Preis je Zusatzdrink,
  Auftragsbedingungen, Extras, Ansprechpartner und Gruß kommen aus den Einstellungen, nichts davon fest im Code.
- Als PDF speichern druckt nur das Angebot, ohne Knöpfe und Fragen.

### 6.8 Rechnungen
- Aus dem Projekt bzw. dem angenommenen Angebot; Verbrauch aus dem Eventabschluss lässt sich als Positionen
  übernehmen (heute zeigt der Eventabschluss nur eine Zusammenfassung zum Abtippen in Rentman).
- Abschlags- und Schlussrechnung, Storno und Gutschrift.
- Entwurf frei änderbar; „Rechnung abschließen“ vergibt die Nummer, erzeugt PDF und E-Rechnung und macht sie
  unveränderbar (gespeichert mit Prüfsumme).
- **Im Schattenbetrieb nur Testrechnungen:** eigener Nummernkreis `TEST-JJJJ-NNNN`, großes Wasserzeichen
  „Testrechnung, nicht gültig“, kein Versand, keine Übergabe an die Buchhaltung. Testrechnungen lassen sich
  jederzeit löschen.
- **Ab dem Stichtag:** echter Nummernkreis, der die Nummern aus Rentman lückenlos fortsetzt (Format klärt
  Phase 0). Abgeschlossene Rechnungen gehen direkt als Ausgangsrechnung in die Buchhaltung (neue interne
  Schnittstelle der Buchhaltung, wie heute die Zähler), dazu als Datei in den Drive-Ordner wie bisher.
- Vor dem Stichtag: E-Rechnungen gegen einen offiziellen Validator geprüft, Musterrechnungen vom Steuerberater
  abgenommen, Verfahrensdokumentation geschrieben.
- **Für andere Firmen vorbereitet** (siehe CLAUDE.md, „Später auch für andere Firmen“): Firmenangaben auf der
  Rechnung (Name, Adresse, Bankverbindung, USt-IdNr., Steuernummer, Logo), Nummernformat, Steuersätze und
  Zahlungsziel kommen aus den Einstellungen. Kleinunternehmer ohne Umsatzsteuer als Option. Die Übergabe an unsere
  Buchhaltung ist nur eine von mehreren Ausgaben; zusätzlich ein Export für den Steuerberater im DATEV-Format, weil
  andere Firmen unsere Buchhaltung nicht haben. Die Verfahrensdokumentation wird als Vorlage geschrieben, die eine
  andere Firma mit ihren Angaben ausfüllt. Ob für den Verkauf ein GoBD-Testat eines Wirtschaftsprüfers sinnvoll ist
  (gesetzlich nicht Pflicht, kostet einige Tausend Euro), wird erst entschieden, wenn die Gespräche mit anderen
  Betrieben zeigen, dass sich der Verkauf lohnt.

## 7. Phasen

Keine Termine: Eine Phase beginnt erst, wenn die vorige ihr Testprotokoll erfüllt. Jede Phase startet mit einem
kurzen Gespräch mit dem Inhaber („was nervt in Rentman, was brauchen wir wirklich“) und einem eigenen Entwurf zur
Freigabe; erst dann wird gebaut. Jede Phase wird in kleinen Pull Requests veröffentlicht, alles versteckt.

| Phase | Inhalt | Fertig, wenn |
|---|---|---|
| **0. Bestandsaufnahme und Gerüst** | Nur lesender Bericht, was in Rentman wirklich gefüllt ist (Felder, Gruppen, Projektarten, Status, Funktionen, Nummernformate, Steuerklassen, Mengen), ohne Namen und Beträge im Bericht. Schalter `bt_access`, `bt_meta`, Rechtestufe `developer`, Kennzeichen Testkonto, Modul-Gerüst, Kachel „Projekte (Test)“, Sendefunktion mit Sperre | Bericht besprochen; Tests zeigen: ohne Schalter 404 und keine Nachrichten; das Test-Mitarbeiterkonto bekommt eine Probe-Nachricht, echte Mitarbeiter nicht |
| **1. Kunden und Lager** | Import und Ansicht von Kontakten, Artikeln, Gruppen, Sets, Beständen; Testdatensätze anlegen. **Stand 13.12.2026: abgeschlossen** (Entwurf `2026-12-13-betrieb-phase-1-design.md`), Testprotokoll vollständig geprüft | Anzahlen und Stichproben stimmen mit Rentman überein |
| **2. Projekte, Materialplanung, Packliste, Lieferschein** | Import der Projekte mit Material, Testprojekte, Verfügbarkeit, Packliste (Handy und PDF), Lieferschein (PDF). **Aufgeteilt in 2a, 2b, 2c** (Entwurf 2a vom 14.12.2026: `2026-12-14-betrieb-phase-2a-design.md`, Projekte, Material, Anzahl im Lager, Überbuchungen); Projektseite vom 15.12.2026: `2026-12-15-betrieb-projektseite-design.md`. **2b:** Mengen aus der Höchstmenge (Drinks je Cocktail = Höchstmenge mal Anteil, Warnung wenn die Anteile nicht 100 % ergeben; Zutaten als ml je Drink, umgerechnet über die Flaschengröße, erst je Zutat summieren, dann auf ganze Flaschen aufrunden). **2c:** Packliste mit „gepackt von“, Zumietung bei Überbuchung mit Bestellliste je Lieferant (meist Party Rent) | Für mindestens 10 echte Events stimmen Material und Packliste mit Rentman und der Wirklichkeit; Überbuchungen werden erkannt |
| **3. Einsatzplanung und Stunden** | Import der Crew-Planung und Zeiterfassung, Planung im Testbereich, Mitarbeitersicht mit dem Test-Mitarbeiterkonto (eingeteilt in Testprojekte, Stunden eintragen, Nachrichten empfangen), Stunden mit Freigabe und Export | Einteilung für einen ganzen Monat stimmt mit Rentman; Export von der Lohnabrechnung als brauchbar bestätigt |
| **4. Angebote** | Angebote aus Testprojekten, PDF, Versionen, Abgleichsbericht zu Rentman-Angeboten | Summen der Angebote der letzten Monate ohne ungeklärte Unterschiede; Inhaber findet das Angebot einfacher als in Rentman |
| **5. Rechnungen (Test)** | Testrechnungen, Abschlag, Storno, Gutschrift, E-Rechnung, Übernahme des Verbrauchs aus dem Eventabschluss, Abgleichsbericht zu Rentman-Rechnungen | Summen und Steuer stimmen; E-Rechnung validiert; Steuerberater hat Musterrechnungen abgenommen |
| **6. Anbindung der anderen Programme** | Anfragen, Eventabschluss, Catering, Kartengenerator und Buchhaltung bekommen die App als zweite Quelle, versteckt hinter `bt_meta.modus` | Für jedes Programm liefert die neue Quelle dasselbe wie Rentman |
| **7. Generalprobe** | Ganzer Umzug auf einer Kopie der Datenbank in einer Testumgebung (zweite Railway-Umgebung ohne Mitarbeiterzugang), Ablauf des Stichtags einmal komplett durchspielen, Anleitung für Mitarbeiter und Admin schreiben, Einweisung | Probe zweimal ohne Fehler; Anleitung fertig; Rückweg getestet |
| **8. Stichtag** | Anfang Januar 2028 (siehe Abschnitt 10): Rentman nicht mehr ändern, letzter Import, `bt_meta.modus = live`, Schalter für alle, echter Nummernkreis | Erste echte Woche ohne Rückfall |
| **9. Nachlauf** | Rentman einige Wochen nur zum Nachschauen, vollständiger Export aus Rentman als Archiv, dann kündigen; Import-Code entfernen | Archiv geprüft, Kündigung bestätigt |

**Rückweg:** Bis zur ersten echten Rechnung aus der App lässt sich zurückschalten (`modus = schatten`), weil Rentman
bis dahin unverändert bleibt. Was in der Zwischenzeit in der App angelegt wurde, listet die App zum Nachtragen in
Rentman auf.

## 8. Was der Inhaber entschieden hat

- Rentman wird an einem Stichtag abgelöst, nicht Bereich für Bereich.
- Vorher wird alles unsichtbar gebaut und mit echten Daten im Schattenbetrieb getestet.
- Rechnungen werden ebenfalls im Schattenbetrieb gebaut, bis zum Stichtag nur Testrechnungen.
- Zeit lassen und gründlich testen geht vor Tempo.

## 9. Was dem Bauenden überlassen ist (vorgeschlagen, änderbar)

- Name und Aufbau des Moduls (`modules/betrieb/`, Tabellen `bt_*`), Aufteilung in Dateien je Bereich.
- Wie der Import technisch läuft (Seitengröße, Pausen bei Rentman-Grenzen, Zeitplan nachts).
- PDF-Erzeugung (Bibliothek), sofern das Ergebnis dem Design entspricht und PDF/A-3 für ZUGFeRD kann.
- Wahl des Validators für E-Rechnungen, sofern es ein offizieller ist (zum Beispiel der KoSIT-Validator).
- Eine zweite Railway-Umgebung für die Generalprobe; bis dahin reicht der versteckte Betrieb im Live-System.

Vom Bauenden entschieden (Vorschlag, der Inhaber kann widersprechen):

- **Übergang über den Stichtag:** Der Import übernimmt Rentman-Angebote und -Rechnungen als unveränderbare
  Datensätze (Nummer, Datum, Kunde, Summen je Steuersatz, Status, Verweis auf die PDF in Drive). So kann eine
  Schlussrechnung aus der App auf eine Abschlagsrechnung aus Rentman verweisen, ein Storno oder eine Gutschrift auf
  eine Rentman-Rechnung entstehen, und ein in Rentman geschriebenes Angebot nach dem Stichtag angenommen werden.
  Die rechtlich aufzubewahrenden Rentman-Rechnungen liegen weiter als PDF im Drive-Ordner der Buchhaltung, dazu der
  vollständige Rentman-Export als Archiv (Phase 9).
- **Bezahlt und offen:** Die Buchhaltung gleicht Zahlungseingänge heute schon mit Ausgangsrechnungen ab und
  liefert den Status an den Bereich Rechnungen (Einzelheiten in Abschnitt 10, Punkt 4).
- **Personal ohne App-Konto:** Eigene Personaltabelle `bt_personal` (auch für freie Kräfte ohne Konto), mit
  optionaler Verknüpfung zu `users`. Sie ersetzt am Stichtag `ea_crew` und `users.rentman_crew_id`.
- **Personal im Angebot:** Funktionen in der Einsatzplanung können einen Preis tragen und als Position ins
  Angebot und in die Rechnung übernommen werden; wer das nicht will, schreibt Personal als normale Position.
- **Schnittstelle in der Buchhaltung** gehört zu diesem Projekt (eigene Pull Requests im Buchhaltungs-Repository).
  Sie nimmt nur Rechnungen ohne Testkennzeichen an; im Schattenbetrieb gibt es zusätzlich eine Prüfadresse, die
  eine Testrechnung nur prüft und nichts speichert.

## 10. Antworten des Inhabers (13.12.2026)

1. **Umsatz 2026 unter 800.000 €:** Rechnungen an Firmen müssen erst ab 1.1.2028 elektronisch sein. Der Stichtag
   liegt deshalb in den ersten Januartagen 2028, damit ab dem 1.1.2028 alle Rechnungen aus der App kommen. Klappt
   das nicht, prüft Phase 0, ob Rentman für die Lücke E-Rechnungen erzeugen kann; sonst wird der Stichtag vor den
   Jahreswechsel gelegt. Bis Ende 2027 ist für die Testphasen also genug Zeit.
2. **Zwei Admin-Konten mit verschiedenen Rechten:**
   - **Entwickler-Admin** (der Inhaber, der die App entwickelt): darf alles, auch alle neuen Bereiche, schon im
     Schattenbetrieb. Nur dieses Konto steht in `bt_access` und sieht dazu die Werkzeuge der Entwicklung (Import,
     Abgleichsberichte, Testprotokolle, `bt_meta.modus` umschalten).
   - **Admin** (Büro): hat bis zum Stichtag genau die heutigen Funktionen und sieht nichts Neues. Ab dem Stichtag
     arbeitet er mit den neuen Bereichen (Projekte, Lager, Kunden, Einsatzplanung, Stunden, Angebote, Rechnungen),
     aber nicht mit den Werkzeugen der Entwicklung. Umgesetzt als neue Rolle bzw. Rechtestufe `developer` zusätzlich
     zu `admin` (nicht über Namen fest im Code); Test: ein normaler Admin bekommt 404 auf Entwicklerseiten.
   - Ob der Admin vor dem Stichtag als Tester mitmachen soll (Schalter für ihn), entscheidet der Inhaber in Phase 7.
3. **Rentman ist mit 4 Wochen Frist kündbar:** In Phase 9 erst den vollständigen Export ziehen und prüfen, dann
   kündigen. Bis zum Ende der Frist bleibt der Zugang zum Nachschauen.
4. **Zahlungserinnerungen und offene Rechnungen werden in Rentman genutzt:** Beides gehört in Phase 5 fest dazu.
   Der Bereich Rechnungen zeigt je Rechnung „offen, bezahlt, überfällig“; „bezahlt“ kommt automatisch aus dem
   Abgleich der Buchhaltung, lässt sich aber auch von Hand setzen (zum Beispiel bei Barzahlung). Zahlungserinnerung
   (und auf Wunsch weitere Mahnstufen) als PDF im eigenen Design, mit Datum im Verlauf der Rechnung. Im
   Schattenbetrieb nur als Test.
5. **Test-Mitarbeiterkonto:** Es gibt ein Testkonto mit der Rolle Mitarbeiter, mit dem der Inhaber die
   Mitarbeitersicht ausprobiert. Es wird von Anfang an einbezogen:
   - Es steht in `bt_access` und sieht im Schattenbetrieb die neuen Teile der Mitarbeitersicht (eigene Einsätze,
     Stunden eintragen, Packliste am Handy), genau so, wie echte Mitarbeiter sie ab dem Stichtag sehen. Admin-Teile
     sieht es nie (Test: 404).
   - Die gesperrte Sendefunktion stellt ihm Push-Nachrichten zu. So lassen sich Einteilungen, Erinnerungen und
     Änderungen echt am Handy prüfen, ohne dass ein echter Mitarbeiter etwas bekommt.
   - Es wird nur in Testprojekte eingeteilt, nie in importierte Rentman-Projekte; in Rentman muss es nicht angelegt
     werden.
   - Es trägt ein festes Kennzeichen „Testkonto“ (Spalte `users.is_test`, gesetzt vom Entwickler-Admin, nicht über
     den Namen erkannt). Auch nach dem Stichtag zählt es nirgends mit: nicht in der Einsatzplanung echter Events,
     nicht im Stunden-Export für die Lohnabrechnung, nicht in Auswertungen und nicht im Hinweis „ohne App-Konto“.
   - Jede Phase mit Mitarbeitersicht (vor allem 2, 3 und 6) hat im Testprotokoll einen Durchgang mit diesem Konto.
   - Screenshots für die Anleitung `Anleitung Mitarbeiter/` werden mit diesem Konto und Testdaten gemacht, damit
     keine echten Namen darin stehen.

## 11. Ergebnis der Bestandsaufnahme (Phase 0, 13.12.2026)

Der Bericht (nur Füllgrade und Arten, keine Namen und Beträge) wurde mit dem Inhaber besprochen. Damit ist Phase 0
abgeschlossen. Was er zeigt und was daraus folgt:

| Bereich | Befund | Folge |
|---|---|---|
| Kontakte | 2732 (1992 Firmen, 740 privat). Telefon und E-Mail stehen fast nie am Kontakt (2 %). | Erreichbarkeit kommt aus den Ansprechpartnern. |
| Ansprechpartner | 2018; E-Mail 38 %, Telefon 85 %, Handy 7 %. | Werden mit ihrem Kontakt übernommen. |
| Orte | Projekte verweisen beim Ort fast immer (98 %) auf einen Kontakt. Orte und Kunden liegen in Rentman in derselben Liste. | In der App zwei Listen: **Kunden** und **Orte** (Entscheidung 1). |
| Artikel | 724 (457 Artikel, 267 Sets), 491 Verkauf, 233 Miete; 1368 Set-Inhalte. Lagerort 0 %, Bild 7 %, Einheit 8 %, Ordner 76 %, externe Bemerkung 54 %. Shop ungenutzt. | Lagerort und Bilder werden nicht übernommen, sondern bei Bedarf neu gepflegt. |
| Bestand | 203 Lagerbewegungen, keine Seriennummern. | Kein Zählen von Verbrauchsmaterial, nur Gesamtmenge für Mietmaterial (Entscheidung 3). |
| Steuerklassen | 19 %, 7 %, „Kein Steuersatz“. | Werden übernommen. |
| Projekte | 2500 Projekte und 2500 Unterprojekte; einzelne Daten aus 1979. | Vor dem Umzug in Rentman bereinigen (Phase 2). |
| Projektarten | 15 Arten, überwiegend Bar-Arten. | Die Bar-Art wird später eher Merkmal oder Material als Projektart (Phase 2). |
| Status | 11. | Abbildung in Phase 2. |
| Funktionen | 3347 Einträge mit uneinheitlichen Namen. | In Phase 3 auf wenige feste Funktionen zurückführen. |
| Projektmaterial | Lesen stoppte bei 30000 Zeilen (nur die ältesten). | Phase 2 liest vollständig (nach Projekt oder Zeitraum). |
| Crew, Angebote, Rechnungen | 38 Personen, 3321 Angebote, 1289 Rechnungen (Versanddatum nur bei 16 %). Fahrzeuge 9, Einsätze 35. | Angebote und Rechnungen in Phase 4 und 5. |

**Entscheidungen des Inhabers (13.12.2026):**

1. Kunden und Orte sind in der App getrennte Listen.
2. Privatkunden werden nur übernommen, wenn sie in den letzten 3 Jahren ein Projekt hatten. Alle anderen bleiben im
   Rentman-Archiv (Datensparsamkeit).
3. Verbrauchsmaterial bekommt keinen Bestand. Mietmaterial bekommt eine Gesamtmenge für die Verfügbarkeit.

Vom Bauenden vorgeschlagen (Einzelheiten im Entwurf zu Phase 1): Firmen werden vollständig übernommen, weil sie
kaum Personendaten tragen und alte Firmenkunden oft wieder buchen; ihre Ansprechpartner nur, wenn die Firma in den
letzten 3 Jahren ein Projekt hatte.

**E-Mail-Adressen der Kunden** (Antwort des Inhabers): Sie kommen meistens aus dem Anfrageformular oder per E-Mail.
Das Anfrageformular schreibt sie über die Anfragen schon in Rentman an den Kontakt; Adressen aus E-Mails stehen oft nur
im Postfach. Folge für Phase 4 und 5: Angebote und Rechnungen haben je Projekt eine Empfängeradresse, vorbelegt aus
Anfrage, Kunde oder Ansprechpartner, und ohne Adresse wird nichts verschickt, sondern nach ihr gefragt.
