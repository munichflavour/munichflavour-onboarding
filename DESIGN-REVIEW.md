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

Wird nach Phase 5 ergänzt.
