# Design-Review: Munich Flavour Apps

Stand: Dezember 2026, Branch `design/optik-update` (Portal und Buchhaltung).
Grundlage: 160 Screenshots in `design-review/vorher/` (Portal: 30 Seiten, Buchhaltung: 10 Seiten, je Desktop
1440 px und Mobil 390 px, Dunkel und Hell), Code-Auswertung der Stylesheets, Kontrastrechnung nach WCAG 2.1.
Vorlage für die Marke: `design-review/website/` (www.munichflavour.de).

Schweregrad: **Hoch** = schadet Lesbarkeit, Bedienung oder Marke deutlich. **Mittel** = sichtbar uneinheitlich
oder unruhig. **Niedrig** = Feinschliff.

## 1. Gesamteindruck

Die Apps sind funktional, ruhig und in Hell und Dunkel sauber umgesetzt. Was fehlt, ist Munich Flavour:
Systemschrift, Apple-Systemfarben und kleine, gleichförmige Überschriften lassen sie wie eine beliebige
Einstellungs-App wirken. Die Website lebt von riesiger Archivo-Schrift in Großbuchstaben, Space-Mono-Beschriftungen,
Schwarz-Weiß mit Gold und viel Luft. Davon kommt in den Apps nur das Logo an.

Was gut funktioniert und bleiben soll:
- Klare Gliederung der Startseiten (offene Punkte, Schnellaktionen, Programme, Neues).
- Klickflächen fast überall 48 px, Hell und Dunkel vollständig, Kopfzeile in allen Programmen gleich aufgebaut.
- Die Buchhaltung führt mit nummerierten Schritten und „Als Nächstes“ gut durch den Monat.

## 2. Wichtigste Probleme (priorisiert)

| # | Problem | Wo | Schwere | Vorschlag |
|---|---|---|---|---|
| P1 | Kein Markenbezug: Systemschrift, keine große Typografie, kein Gold | alle Seiten | Hoch | Archivo als Hausschrift, große Seitentitel in Versalien, Gold als einziger Akzent |
| P2 | Schwache Hierarchie: Seitentitel 17 bis 26 px, Abschnittstitel 13 px, alles wirkt gleich laut | Admin-Start, Mitarbeiter-Start, Catering, Finanzen | Hoch | Feste Schriftstufen, Seitentitel 32 bis 56 px, deutliche Abschnittstitel |
| P3 | Hinweistexte zu kontrastarm: `--text-tertiary` 3,0 bis 3,35 : 1 (nötig 4,5 : 1) | Datumszeilen, Metaangaben, Hilfetexte in Portal, Catering, Anfragen | Hoch | Tertiärtext auf mind. 5 : 1 anheben |
| P4 | Ränder von Eingabefeldern kaum sichtbar: 1,3 : 1 (nötig 3 : 1 für Bedienelemente) | alle Formulare, Login | Hoch | Feldrand mit `--line-strong` (3,3 bis 4,3 : 1) |
| P5 | Umriss-Knöpfe im hellen Modus zu blass: 2,1 : 1 | Abmelden, Zum Portal, sekundäre Knöpfe hell | Mittel | stärkere Linie, 2 px |
| P6 | Drei getrennte Token-Sätze mit Abweichungen (Portal, Buchhaltung, Kartengenerator mit eigener warmer Palette) | Kopien in `style.css` beider Repos, `tools/cocktailkarte/ui` | Mittel | Ein gemeinsamer Satz, in die Buchhaltung kopiert, Kartengenerator auf dieselben Tokens |
| P7 | Kopfzeile mobil überladen: Titel bricht in 2 bis 3 Zeilen, Reiter der Buchhaltung sitzen eingequetscht in der Kopfzeile | Mitarbeiter-Start mobil, Buchhaltung mobil | Mittel | Mobil nur Logo und Kurztitel, Reiter als eigene Zeile darunter |
| P8 | Orange überall: Jede offene Aufgabe hat orangen Rahmen, orangen Text und oranges Symbol, dazu orange Fortschrittsbalken | Admin-Start, Buchhaltung | Mittel | Ein Markenakzent (Gold) als Markierung, Text bleibt schwarz/weiß |
| P9 | Verschachtelte Kästen: Karte in Karte in Karte mit gleichem Grau | Catering-Bestellung, Abgleich, Finanzen | Mittel | Weniger Rahmen, Gliederung über Abstand und Linien |
| P10 | 15 Schriftgrößen und 15 bis 16 Radien ohne System, 200 feste Größenangaben, rund 50 Inline-Stile im Catering | Code | Mittel | Stufen-Tokens für Schrift, Abstand, Radius |
| P11 | Uneinheitliche Knöpfe: Portal `.btn .btn-primary`, Buchhaltung `button.primary`, Kartengenerator eigene Pillen | alle Apps | Mittel | Gleiches Aussehen für primär, sekundär, Akzent, Gefahr, klein |
| P12 | Reiter als graue Segment-Wanne, aktive Seite im Dunkeln schwarz auf grau schwer zu sehen | Admin-Reiter, Catering, Anfragen, Buchhaltung | Mittel | Reiter als Text mit dicker Unterstreichung (Markenstil) |
| P13 | „Neu“-Abzeichen wird abgeschnitten („N“) | Mitarbeiter-Start, Liste „Neu“, mobil | Niedrig | Abzeichen nicht schrumpfen lassen |
| P14 | Große leere Flächen auf dem Desktop neben kurzen Spalten (Schnellaktionen), die schwebende Reiterleiste verdeckt auf dem Desktop Inhalt | Admin-Start | Niedrig | Raster ausbalancieren, Reiterleiste am Desktop oben |
| P15 | Kleine Knöpfe 36 px hoch (`.btn-sm`) und 13 px Text | Catering „Menge ändern“, Listenaktionen | Niedrig | mind. 40 px, am Handy 44 px |
| P16 | Fett und halbfett wechseln ohne Regel (600 und 700), Großbuchstaben-Beschriftungen in 12 px mit Sperrung | Formular-Labels | Niedrig | Labels in Space Mono, feste Gewichte |

## 3. Kritik je Bereich (Kurzfassung)

| Bereich | Erster Eindruck | Wichtigster Fund |
|---|---|---|
| Login, Einladung, Passwort | aufgeräumt, aber anonym | Bester Ort für den Markenauftritt (große Schrift), Feldränder unsichtbar (P4) |
| Admin-Start | gut gegliedert, aber orange überladen | P8, P14; Programme-Liste und Schnellaktionen gleich gewichtet |
| Admin-Reiter (Dokumente, Mitarbeiter, Ankündigungen, Codes) | ordentlich, Listen gleichförmig | P2, P12 |
| Mitarbeiter-Start | viel Inhalt, klar, mobil gut bedienbar | Pflicht-Ankündigung zu wenig hervorgehoben im Dunkeln, P7, P13 |
| Dokumentansicht | funktional | kein Befund außer P1 |
| Catering | sehr dicht, viele graue Kästen, winzige Beschriftungen | P9, P10, P15; feste Knopfleiste überdeckt Inhalt |
| Anfragen | luftig und klar | Gut, nur P1, P12 |
| Kartengenerator | eigener Stil, andere Grautöne und Knöpfe | P6, P11 |
| Buchhaltung Start, Abgleich, Prüfen | gute Führung, aber orange und kastenlastig | P7, P8, P9 |
| Finanzen | Zahlen gut lesbar, Diagramme in Systemfarben (Blau, Orange, Grün, Violett) | Diagrammfarben ohne Bezug zur Marke; Kennzahlen könnten viel größer sein |
| Scanner | schlicht | P7 mobil |

## 4. Barrierefreiheit (WCAG 2.1 AA, Auszug)

| Element | Vorder- / Hintergrund | Verhältnis | Nötig | Ergebnis |
|---|---|---|---|---|
| Nebentext dunkel | weiß 55 % auf `#161616` | 6,1 | 4,5 | erfüllt |
| Hinweistext dunkel | weiß 35 % auf `#161616` / `#000` | 3,2 / 3,0 | 4,5 | **nicht erfüllt** |
| Hinweistext hell | schwarz 45 % auf `#fff` / `#f4f4f5` | 3,4 / 3,3 | 4,5 | **nicht erfüllt** |
| Feldrand dunkel / hell | 10 % bzw. 12 % | 1,3 | 3,0 | **nicht erfüllt** |
| Umriss-Knopf hell | schwarz 30 % auf weiß | 2,1 | 3,0 | **nicht erfüllt** |
| Umriss-Knopf Buchhaltung dunkel | weiß 22 % | 2,0 | 3,0 | **nicht erfüllt** |
| Grün hell `#1e8a3c` auf weiß | | 4,4 | 4,5 | knapp nicht erfüllt |
| Orange, Rot, Warnhinweise | | 4,8 bis 10 | 4,5 | erfüllt |

- Klickflächen: fast überall 48 px (gut). Ausnahmen: `.btn-sm` 36 px, Textlinks in Listen.
- Fokus: Felder zeigen Fokus über die Randfarbe, Knöpfe haben keinen eigenen sichtbaren Fokusring.
- Schriftgrößen 10 und 11 px kommen vor (Badges, Diagrammachsen), mind. 12 px empfohlen.

## 5. Design-System-Audit

| Bereich | Definiert | Feste Werte gefunden |
|---|---|---|
| Farben | 30 Tokens (Portal), 25 (Buchhaltung), 9 (Kartengenerator) | rund 145 Hex-Literale insgesamt, teils Token-Definitionen, teils fest |
| Schriftgrößen | keine Tokens | 316 feste Angaben, je App 15 verschiedene Größen |
| Abstände | keine Tokens | 2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24, 28, 32 px gemischt |
| Radien | 2 Tokens | 15 bis 16 verschiedene Werte je App |
| Knöpfe | Portal: btn, primary, secondary, danger, sm, full; Buchhaltung: button, primary, secondary | gleiche Rolle, verschiedene Namen und Maße |

Prioritäten: gemeinsame Tokens für Farbe, Schrift, Abstand, Radius; ein Knopf-Satz; Reiter, Karten, Listen
und Tabellen je einmal definieren.

## 6. Umsetzung und Abschluss

Umgesetzt ist das freigegebene Zielbild „Bar-Karte“ (DESIGN.md Teil B) in Portal, Catering, Anfragen,
Kartengenerator und Buchhaltung. Logik, Datenbank und API sind unverändert. Nur zwei Skripte haben eine kleine
Änderung für die Optik: die Begrüßung „Servus, <Vorname>.“ (Admin- und Mitarbeiter-Startseite) und in den
Finanzen zwei Diagrammfarben, die jetzt aus Variablen kommen.

### Vorher und Nachher

- Bilder: `design-review/vorher/` und `design-review/nachher/` (120 Ansichten Portal, 40 Buchhaltung im
  Buchhaltungs-Repository), jeweils Desktop 1440 px und Handy 390 px, dunkel und hell.
- Nebeneinander: `design-review/vergleich.html` im Browser öffnen (gleiche Seite im Buchhaltungs-Repository).
- Neu erzeugen: `node design-review/screenshots.js design-review/nachher`.

### Was sich geändert hat (je Problem aus Abschnitt 2)

| # | Ergebnis |
|---|---|
| P1 | Erledigt. Archivo, Space Mono und Instrument Serif liegen selbst gehostet in `public/fonts/` (Buchhaltung lädt sie vom Portal). Seitentitel groß in Versalien, Gold als einziger Akzent. |
| P2 | Erledigt. Feste Schriftstufen 12/14/16/20/25/32 px, Seitentitel bis 56 px, Abschnittstitel 25 px mit Linie darunter. Startseiten mit Begrüßung und großem Titel. |
| P3 | Erledigt. Tertiärtext jetzt 5,1 bis 6,7 : 1. |
| P4 | Erledigt. Feldränder mit starker Linie, 3,7 bis 4,3 : 1. |
| P5 | Erledigt. Umriss-Knöpfe mit 2 px starker Linie. |
| P6 | Erledigt. Ein Satz Variablen in Portal, Buchhaltung und Kartengenerator mit denselben Werten. |
| P7 | Erledigt. Kopfzeile am Handy kompakt, Buchhaltungs-Reiter als eigene Zeile darunter. Nebenbei behoben: Die Schrittliste der Buchhaltung war am Handy 929 px breit. |
| P8 | Erledigt. Offene Punkte nur noch mit goldener Leiste links, Text bleibt schwarz bzw. weiß. |
| P9 | Weitgehend erledigt. Listen mit Linien statt Kästen; in Catering und Abgleich gibt es noch einzelne Karten mit Inhalt. |
| P10 | Erledigt für Farben, Schrift, Abstand und Radius (Variablen `--fs-*`, `--sp-*`, `--radius`). Einzelne feste Werte bleiben in Inline-Stilen des Caterings. |
| P11 | Erledigt. Knöpfe überall gleich: Versalien, 700, 48 px hoch; primär, sekundär, Gold, Gefahr. |
| P12 | Erledigt. Im Admin gibt es keine Reiter mehr: Die Startseite führt im Block „Verwalten“ zu Dokumente, Mitarbeiter, Ankündigungen und Codes, jede Unterseite hat oben „‹ Start“ (auf Wunsch des Inhabers). Catering, Anfragen und Buchhaltung: Reiter als Text mit 3 px Unterstrich. |
| P13 | Erledigt. „Neu“ als Pille, die nicht mehr schrumpft. |
| P14 | Erledigt. Keine schwebende Leiste mehr, Startseite mit Kopfbereich über beide Spalten. |
| P15 | Erledigt. Kleine Knöpfe mind. 40 px. |
| P16 | Erledigt. Feldbeschriftungen in Space Mono, Gewichte 400/700/800/900 mit fester Rolle. |

### Barrierefreiheit nachher (WCAG 2.1 AA)

Kontraste mit den neuen Werten (Dunkel / Hell):

| Element | Dunkel | Hell | Nötig | Ergebnis |
|---|---|---|---|---|
| Text auf Grund | 19,4 | 17,2 | 4,5 | erfüllt |
| Nebentext auf Karte | 11,1 | 7,6 | 4,5 | erfüllt |
| Hinweistext auf Karte / Grund / Fläche 2 | 6,2 / 6,7 / 5,6 | 6,5 / 5,7 / 5,1 | 4,5 | erfüllt |
| Feldrand und Umriss-Knopf auf Karte / Grund | 4,0 / 4,3 | 4,2 / 3,7 | 3,0 | erfüllt |
| Gold als Schrift (hell: `--accent-text`) | 10,5 | 5,9 | 4,5 | erfüllt |
| Schwarz auf Gold-Knopf | 11,3 | 11,3 | 4,5 | erfüllt |
| Fehlertext / Erfolg auf Karte | 6,5 / 9,6 | 5,7 / 5,4 | 4,5 | erfüllt |
| Goldene Leiste an offenen Punkten | 10,5 | 1,7 | (3,0) | hell nur Schmuck, siehe offene Punkte |

Automatische Prüfung mit axe-core (Regeln WCAG 2.0/2.1 A und AA) über alle 160 Ansichten: 130 ohne Befund,
**kein Kontrastfehler**. Die übrigen Befunde betreffen das HTML, nicht die Optik, und bestanden schon vorher
(siehe offene Punkte). Aufruf: `DR_AXE=<datei.jsonl> DR_AXE_JS=<pfad>/axe.min.js node design-review/screenshots.js <ordner>`
(axe-core nur dafür installieren, nicht in die App).

- Fokus: Alle Knöpfe, Links, Reiter und Kästchen haben jetzt einen sichtbaren Fokusring (`:focus-visible`).
- Klickflächen: Knöpfe 48 px, kleine Knöpfe 40 px.

### Tests

- Portal: 379 Tests, 378 bestanden, 1 übersprungen (wie vorher). Angepasst: 9 Oberflächentests lesen den Text
  jetzt aus dem HTML statt der Anzeige, weil das CSS Überschriften und Knöpfe in Versalien zeigt. Ein Test fand
  eine echte Abweichung (Mitarbeiterzeile am PC zu hoch), die ist im CSS behoben.
- Buchhaltung: 796 Tests, 795 bestanden, 1 übersprungen (wie vorher). Angepasst: zwei Oberflächentests erlauben
  die drei Schriftdateien vom Portal.

### Noch offen

1. **Beschriftungen für Vorleseprogramme** (axe, bestand schon vorher): Eingabefelder im Admin (Mitarbeiter
   bearbeiten, Ankündigung, Codes) und im Catering sind nicht per `for` mit ihrer sichtbaren Beschriftung
   verbunden; Mengen-Auswahl im Catering und Lösch-Knöpfe mit Symbol bei Ankündigungen haben keinen Namen;
   die Finanz-Diagramme sind anklickbar und enthalten anklickbare Balken; die PDF-Ansicht ist nicht per Tastatur
   scrollbar. Das sind kleine Änderungen am HTML, aber außerhalb des reinen Design-Auftrags.
2. **Goldene Leiste im hellen Modus** hat nur 1,7 : 1. Sie ist zusätzlich zu Titel, Symbol und Text da, deshalb
   vertretbar. Alternative: im Hellen die dunklere Goldfarbe `--accent-text` für die Leiste.
3. **Glocke in den Screenshots leer:** Im Screenshot-Lauf wird der Service Worker nie bereit, deshalb fehlt das
   Symbol. Auf echten Geräten erscheint es; vorher war es im Screenshot genauso.
4. **Ohne großen Seitentitel:** Anfragen, Kartengenerator und Scanner der Buchhaltung haben ihren Titel nur in
   der Kopfzeile; dafür wäre neues Markup nötig.
5. **Buchhaltung:** Löschknöpfe bei den Regeln in den Einstellungen sind normale Umriss-Knöpfe statt rot;
   Kartentitel in den Finanzen bleiben normal geschrieben (ein Test verlangt das); die drei Grautöne der
   gestapelten Kostensäulen unterscheiden sich untereinander unter 3 : 1 (getrennt durch Lücke, Legende und
   Tabellenansicht).
6. **Reiter der Buchhaltung am Handy** sind waagerecht scrollbar, „Einstellungen“ ist angeschnitten sichtbar.
   Ein Hinweis auf weitere Reiter (z. B. Verlauf am Rand) wäre eine kleine Verbesserung.
7. **Schriftgröße 11 px** gibt es noch bei einzelnen Beschriftungen in Space Mono (Tabellenköpfe, Feldnamen).
