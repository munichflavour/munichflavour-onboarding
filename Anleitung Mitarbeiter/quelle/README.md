# Anleitung für Mitarbeiter neu bauen

Die Anleitung (HTML und PDF im Ordner darüber) wird aus `src.html` gebaut. Bilder und Schriften werden
eingebettet. Beim Serverstart legt `modules/anleitung.js` die PDF unter Dokumente › Anleitungen ab. Ist sie
geändert, wird sie ersetzt und bei den Mitarbeitern als „Neu“ markiert.

Alle Befehle in diesem Ordner ausführen:

1. Screenshots mit Demodaten (startet Portal, Buchhaltung und Kartengenerator selbst):
   `DR_NUR=mobil:dunkel DR_SEITEN='^portal-(a-|einladung|neues-passwort|mitarbeiter-ordner)' node cap.js bilder`
   Die Buchhaltung wird unter `BUCHHALTUNG_DIR` gesucht, der Kartengenerator braucht `KARTEN_PYTHON`.
2. Handy-Hinweise zum Installieren: `node mock.js` (nutzt `bilder/portal-a-viewport-mobil-dunkel.png`).
   Das Belegfoto `beleg-foto.jpg` liegt bei, neu erzeugen mit `node foto.js`.
3. HTML bauen: `python3 build.py`, dann PDF: `node pdf.js`.
4. Seitenzahlen fürs Inhaltsverzeichnis: `python3 pages.py` ausgeben lassen, dann
   `python3 build.py '<ausgabe von pages.py>'` und `node pdf.js` noch einmal.
5. PDF ansehen. Keine Gedankenstriche im Text (`build.py` bricht sonst ab).

Neue Seiten für den Bau stehen in `cap.js` (Seiten mit `portal-a-`), Bildausschnitte in `build.py` (`IM`).
Nur echte Änderungen neu ablegen: Jede neue PDF erscheint bei allen Mitarbeitern als „Neu“.
