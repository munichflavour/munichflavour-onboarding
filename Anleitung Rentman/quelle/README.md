# Rentman-Anleitung neu bauen

Die Anleitung (HTML und PDF im Ordner darüber) wird aus `src.html` gebaut, im gleichen Stil wie die
Mitarbeiter-Anleitung. Bilder und Schriften werden eingebettet. Beim Serverstart legt `modules/anleitung.js` die PDF
als „Rentman App Anleitung.pdf“ unter Dokumente ab (beim ersten Mal an Stelle der alten Rentman-Anleitung).

Alle Befehle in diesem Ordner ausführen:

1. HTML bauen: `python3 build.py`, dann PDF: `node pdf.js`.
2. Seitenzahlen fürs Inhaltsverzeichnis: `python3 pages.py` ausgeben lassen, dann
   `python3 build.py '<ausgabe von pages.py>'` und `node pdf.js` noch einmal.
3. PDF ansehen. Keine Gedankenstriche im Text (`build.py` bricht sonst ab).

Die Bilder in `bilder/` sind Screenshots der Rentman App aus den früheren Rentman-Anleitungen. Namen, E-Mail-Adressen
und Adressen darin sind bereits durch Beispiele ersetzt (Max Muster, max.muster@beispiel.de). Neue Screenshots vor dem
Ablegen genauso unkenntlich machen: keine echten Namen, E-Mail-Adressen oder Adressen im Repository.
Nur echte Änderungen neu ablegen: Jede neue PDF erscheint bei allen Mitarbeitern als „Neu“.
