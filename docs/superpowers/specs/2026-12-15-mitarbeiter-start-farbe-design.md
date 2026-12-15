# Mitarbeiter-Startseite mit mehr Leben (Design, kurz)

Stand 15.12.2026, vom Inhaber anhand einer Vorschau (Handy und Desktop, Hell und Dunkel) freigegeben.

## Warum
Die Mitarbeiter-Startseite wirkt eintönig: alles Schwarz, Weiß und Grau, Gold nur als dünne Linie. Sie soll sich nach
Munich Flavour anfühlen, ohne die Designsprache Bar-Karte zu verlassen. Die Website ist ebenfalls schwarz-weiß mit Gold;
lebendig wird sie durch Fotos, große Typografie und wechselnde Flächen (Schwarz, Creme).

## Ziele
- Foto im Kopf der Startseite (eigenes Foto der Bar, `assets/start-bar.jpg`), darauf Gruß, Status und Datum in Weiß.
  Handy: Foto über die volle Breite, Text unten. Ab 1100 px: Text links auf Schwarz, Foto rechts, weich verlaufend.
  Der Fotokopf bleibt in Hell und Dunkel dunkel.
- Das nächste eigene Event als goldene Karte „Als Nächstes“ oben in „Deine Events“: Tag (Heute, Morgen, sonst Wochentag
  und Datum), große Uhrzeit des eigenen Beginns, Name, Ort mit Anschrift, Team (die anderen), Kunde, Getränke, Ende, Knopf
  „Route öffnen“ (Google Maps, nur mit Anschrift) und wie bisher „Abschlussliste ausfüllen“ oder „ausgefüllt von …“.
  Die weiteren Events bleiben aufklappbare Zeilen.
- Ankündigungen und Kacheln liegen auf einem Band in umgekehrter Fläche: im Dunkeln Creme, im Hellen Schwarz
  (wie die Abschnitte der Website). Handy über die volle Breite, ab 1100 px als Fläche in der rechten Spalte.
- Kacheln im Band: Symbole in goldenen Kreisen, Überstunden-Zahl groß in Gold.

## Nicht-Ziele
- Keine weiteren bunten Farben. Rot, Gold (als Status) und Grün behalten ihre Bedeutung.
- Admin-Startseite und andere Seiten bleiben unverändert.
- Kein Wechsel mehrerer Fotos (später leicht nachrüstbar).

## Ansätze
1. Nur CSS über die bestehende Seite (Fotokopf, Band) plus Karte in `employee.js`: gewählt, kleinste Änderung.
2. Eigene neue Startseite: verworfen, zu viel Umbau für dieselbe Wirkung.
3. Fotos je Event aus Rentman: verworfen, Rentman liefert keine passenden Bilder.

## Festgelegt
- Farben weiter nur über Variablen in `public/css/style.css`; das Band setzt die Variablen der jeweils anderen Darstellung.
- Foto in `APP_SHELL` des Service Workers, damit es offline da ist; `STATIC_CACHE` erhöhen.
- Anleitung (Text, Screenshots, PDF) wird mit aktualisiert.
