# Kartengenerator (Rentman -> PDF)

**Download-Pakete** (bei GitHub angemeldet sein; fertige Pakete im Ordner `downloads/` des Repositorys):
Mac: `downloads/Kartengenerator-Mac.zip`, Windows: `downloads/Kartengenerator-Windows.zip`.
Nach dem Entpacken liegen `installieren.command` (Mac) bzw. `installieren.bat` (Windows) direkt im entpackten Ordner.
Neu bauen nach Aenderungen am Programm: `python3 tools/cocktailkarte/zip_bauen.py`.

## Oberflaeche auf Windows (z. B. Mitarbeiter-PC im Lager)

Voraussetzung: Windows 10/11 (Surface mit Intel/AMD oder ARM) und beim ersten Start eine Internetverbindung.
**Python muss nicht vorher installiert sein**: Fehlt es, installiert der Starter es automatisch ueber `winget`.

**Installieren (auch fuer Updates):**
1. ZIP des Branches von GitHub laden. **Rechtsklick auf die ZIP-Datei > Eigenschaften > unten "Zulassen" anhaken > OK**
   (hebt die Windows-Sperre fuer Dateien aus dem Internet auf), dann **Alle extrahieren**.
3. `installieren.bat` doppelklicken. Der Installer kopiert das Programm nach
   `C:\Users\<Name>\Kartengenerator` und legt auf dem Desktop die Verknuepfung **Kartengenerator** an.
   Eigene Daten (Token, Stammliste, Einstellungen) bleiben bei Updates erhalten.
4. Beim ersten Start (der Installer bietet ihn an) wird Python bei Bedarf installiert, die Programmumgebung
   eingerichtet (1 bis 2 Minuten), der **Rentman API-Token** abgefragt und gefragt, ob Mitarbeitende Karten **bearbeiten**
   duerfen. Auf einem Mitarbeiter-PC mit **N** antworten (siehe Mitarbeiter-Modus).

**Benutzen:** Verknuepfung **Kartengenerator** doppelklicken. Der Browser oeffnet sich; das minimierte schwarze Fenster in
der Taskleiste gehoert zum Programm und muss offen bleiben (Fenster schliessen = Programm beenden). Bedienung wie
unten beschrieben. "PDF speichern" oeffnet den Windows-Dialog zur Ordnerwahl, "PDF downloaden" speichert im
Download-Ordner des Browsers. Am Handy (auch in der installierten Portal-App) oeffnet "PDF downloaden" stattdessen
das Teilen-Menue des Geraets ("In Dateien sichern" bzw. "Speichern", WhatsApp, Mail); dafuer wird das PDF schon mit
der Vorschau geladen (Test `test/karten-download-ui.test.js`).

**Mitarbeiter-Modus:** In der Datei `C:\Users\<Name>\Kartengenerator\.env` die Zeile `BEARBEITEN=aus` setzen (oder
beim ersten Start mit N antworten). Dann gibt es keinen Knopf "Bearbeiten", und die Stammliste (Allergene!) kann
nicht geaendert werden. Karten erzeugen, speichern und downloaden geht weiterhin. Entfernen der Zeile gibt das Bearbeiten
wieder frei. (Die Sperre schuetzt vor Versehen, nicht vor gezielter Umgehung durch Fachleute.)

**Sicherheit auf einem gemeinsam genutzten PC:** Der Rentman-Token steht in der Datei `.env` im Benutzerordner und gibt
Zugriff auf Projekt- und Kundendaten. Besser einen **eigenen Rentman-Benutzer mit eingeschraenkten Rechten** und dessen
Token verwenden, nicht den Token der Geschaeftsfuehrung.

**Probleme?** Eine Eingabeaufforderung oeffnen (Windows-Taste, "cmd", Enter), die Datei `start.bat` aus dem Ordner
`C:\Users\<Name>\Kartengenerator` in das Fenster ziehen und Enter druecken: Dann bleibt die Fehlermeldung sichtbar und
kann weitergegeben werden. Notfalls Python selbst von python.org installieren (dabei den Haken "Add python.exe to PATH"
setzen) und den Starter noch einmal ausfuehren.

## Oberflaeche auf dem Mac

**Einmalig installieren** (auch fuer Updates):
1. ZIP des Branches von GitHub laden und entpacken.
2. Falls macOS blockiert: im Terminal `xattr -dr com.apple.quarantine ` tippen, den entpackten Ordner ins Fenster
   ziehen, Enter.
3. `installieren.command` doppelklicken. Das kopiert das Programm nach `~/Kartengenerator` und
   legt auf dem Schreibtisch den Starter **Kartengenerator** an. Token und Einstellungen bleiben bei Updates erhalten.

**Benutzen:** Starter **Kartengenerator** auf dem Schreibtisch doppelklicken. Beim ersten Start wird nach dem
Rentman API-Token gefragt (gespeichert in `~/Kartengenerator/.env`, nie im Repo). Im Browser Projektnamen eingeben und
"Karten laden" klicken. Fuer jede passende Rentman-Gruppe wird die Karte **automatisch angelegt** und mit Vorschau
angezeigt. Dabei wird noch **nichts gespeichert**.

- **PDF speichern:** oeffnet einen Dialog zur Ordnerwahl (startet im zuletzt gewaehlten Ordner) und legt die PDF dort ab.
  Existiert der Dateiname schon, wird " (2)" angehaengt, nichts wird ueberschrieben. **Alle PDFs speichern** fragt den
  Ordner nur einmal. (Der Dialog ist ein macOS-Dialog; auf anderen Systemen wird der Standardordner `KARTEN_ORDNER`
  bzw. `~/Kartengenerator/Karten` benutzt.)
- **PDF downloaden:** laedt die PDF direkt in den Download-Ordner deines Browsers.
- **Bearbeiten** (optional): Eintraege an- und abwaehlen, Reihenfolge aendern (Pfeile), Texte aendern, Eintraege
  hinzufuegen oder entfernen; bei Essen auch Beschreibung, Allergene (Buchstaben laut Legende) und vegetarisch/vegan.
  Die Vorschau aktualisiert sich live, **Bearbeiten beenden** schliesst den Editor.
- Mit dem Haken **merken** landet ein Eintrag in deiner eigenen Stammliste und gilt ab dann fuer alle Projekte
  (geaenderte Texte werden automatisch zum Merken vorgeschlagen; uebernommen wird beim Speichern oder Downloaden).

**Eigene Stammliste:** Aenderungen aus der Oberflaeche stehen in `~/Kartengenerator/daten/getraenke.json` und
`speisen.json`. Sie haben Vorrang vor den mitgelieferten Listen in `stammdaten/` und werden bei Updates nie
ueberschrieben. Der Ordner laesst sich in `.env` mit `DATEN_ORDNER=...` aendern.

**Schneller Start:** Die Projektliste wird zwischengespeichert (`.cache/`) und im Hintergrund aktualisiert; die
Anzeige "Stand ..." mit dem Knopf **Aktualisieren** zeigt, wie aktuell sie ist. Der allererste Start dauert etwa 4 Sekunden.

Es werden nur **bestaetigte** Projekte angeboten (Rentman-Status Bestaetigt, Gepackt, Am Veranstaltungsort, Retour).
Bei Option, Anfrage, Konzept oder Annulliert meldet die Oberflaeche den Status, erzeugt aber keine Karte.

**Ablage:** Jede erzeugte Karte wird automatisch gespeichert, je Projekt in einem Unterordner
`<Datum> <Projektname> (<Nummer>)` unter `~/Kartengenerator/Karten`. Eine neu erzeugte Karte ersetzt die alte mit
gleichem Namen. Der Ordner laesst sich in `~/Kartengenerator/.env` aendern (z. B. auf einen Google-Drive-Ordner):

```
KARTEN_ORDNER=/Users/DEINNAME/Google Drive/Karten
```

Der Knopf **Im Finder zeigen** markiert die Datei im Finder. Von dort die PDF in Rentman im Projekt unter *Dateien*
hochladen. Die Rentman-API (Version 1.16.0) bietet keinen Datei-Upload, deshalb ist dieser Schritt von Hand.

Die Oberflaeche laeuft nur auf deinem Rechner (127.0.0.1:8765), beenden mit Ctrl+C im Terminalfenster.

## Kommandozeile

Erzeugt Getraenkekarten im Munich-Flavour-Layout aus dem Material eines Rentman-Projekts.

```bash
pip install pymupdf
export RENTMAN_API=<API-Token>            # nie ins Repo schreiben

python3 tools/cocktailkarte/cocktailkarte.py "Böttcher"                    # alle gebuchten Karten
python3 tools/cocktailkarte/cocktailkarte.py "Lammens" --karte smoothies   # nur Smoothie-Karte
```

Name oder Projektnummer, nur bestaetigte Projekte (`--auch-unbestaetigt` hebt das auf). Bei mehreren Treffern wird
das naechste anstehende Event genommen.

## Welche Karten entstehen? (gruppengesteuert)

Fuer **jede passende Rentman-Materialgruppe** eines Projekts entsteht eine Karte. Die senkrechte Beschriftung ist der
**Gruppenname aus Rentman** (Ueberschrift in Agrandir Black), z. B. "Drinks", "Hot Drinks", "Aperitif", "Smoothies".
Kuerzer steht nur `Cocktails & Longdrinks` und `Cocktails` -> COCKTAILS, wie auf den bisherigen Karten
(Liste `LABEL_NAMEN` in `cocktailkarte.py`). Zu lange Beschriftungen werden automatisch verkleinert.

| Gruppenname enthaelt | Karte | Texte |
|---|---|---|
| cocktail, longdrink, aperitif, drinks, smoothie, matcha, shake, shot, slush, limonade, heissgetraenk | Getraenkekarte. Mit alkoholfreien Drinks zwei Abteilungen (MOCKTAILS bei Cocktail-Gruppen, sonst ALKOHOLFREI) | `stammdaten/getraenke.json` + eigene Liste, sonst Rentman |
| kaffee, coffee | Kaffeekarte (Zusatzzeile = Bemerkung, z. B. Einfach/Doppelt). Fehlt die Gruppe, aber Kaffee-Equipment ist gebucht (Siebtraeger, Kaffeebar ...), gilt die Standardliste | `stammdaten/kaffee.json` |
| catering | Essenkarte (Bloecke: Canapes, Brotzeit Spezialitaeten, Speisen im Weckglas = Salate, Dessert im Weckglas) | `stammdaten/speisen.json` inkl. Allergene und vegetarisch/vegan |

Andere Gruppen (Auftragspauschale, Bars, Mietequipment, Getraenke mit Weinen/Bier ...) ergeben keine Karte.
Neue Gruppennamen erkennt man an den Mustern `GRUPPE_*` in `cocktailkarte.py`.

**Allergene** stehen nicht in Rentman, sondern in `stammdaten/speisen.json`. Die Angaben stammen aus den bisherigen
Karten und sind nicht neu geprueft. Speisen ohne Eintrag werden ohne Allergene gesetzt und gemeldet.

## Aufbau

- `assets/neu/`: Vorlagen (`template.pdf`, `template_essen.pdf`: Rahmen, Titel, Logo, Footer, QR, Allergen-Legende) und
  die Auszuege der Ueberschriftschrift (`label*.ttf`). Neu erzeugen mit `make_template_neu.py <fertige_karte_neu.pdf>`.
- `stammdaten/getraenke.json`: Kartentexte (Name, Zutaten, alkoholfrei). Drinks, die hier fehlen, werden mit dem
  Rentman-Text gesetzt und auf stderr gemeldet.
- Reihenfolge der Drinks = Reihenfolge in Rentman.

## Design

Alle Karten entstehen im neuen Design (Cocktails, Smoothies, Drinks, Hot Drinks, Matcha, Aperitif, Kaffee und Essen).
Das fruehere Design ist entfernt. Dateinamen: `COCKTAILS_Name.pdf`, `KAFFEE-KARTE_Name.pdf`, `ESSEN_Name.pdf`.

- Essen: zwei Spalten (Salate / Brotzeit), Dessert zentriert darunter, Allergen-Legende fest in der Vorlage,
  keine (V)/(VG)-Hinweise (wie in der Vorlage ESSEN_NEU).
- Die Ueberschriftschrift Agrandir Black ist lizenzpflichtig und liegt nur als Auszug in `assets/neu/` (A-Z, Ä Ö Ü É,
  a-z, Ziffern, gaengige Satz- und Sonderzeichen). Enthaelt eine Ueberschrift ein anderes Zeichen (z. B. Doppelpunkt),
  steht sie in Montserrat Bold, und die Oberflaeche zeigt einen Hinweis.
- Code: `neu.py` (Layout inkl. Essenkarte), `make_template_neu.py` (baut die Vorlagen aus den fertigen Canva-PDFs).

## Hot Drinks und Tee auf der Kaffeekarte

Hot Drinks und Tee bekommen keine eigene Karte, sondern stehen als Abschnitt HOT DRINKS bzw. TEA auf der Kaffeekarte,
und zwar nur, wenn sie im Projekt gebucht sind:
- Gruppen `Hot Drinks`, `Heissgetraenke` und `Tee` in Rentman werden komplett uebernommen.
- Unabhaengig von der Gruppe wird `Hot Chocolate` (auch Kakao, Trinkschokolade) und `Tee` (auch `10l Tee`) erkannt.
  `Teeloeffel` und Eistee (`Ice Tea`) zaehlen nicht.
- Die Standardliste (wenn nur Kaffee-Equipment gebucht ist) enthaelt nur noch die Kaffeespezialitaeten; Hot Chocolate
  und Tee kommen nur bei Buchung dazu. Muster stehen in `cocktailkarte.py` (`GRUPPE_HEISS`, `TEE_MATERIAL`, `HEISS_MATERIAL`).
