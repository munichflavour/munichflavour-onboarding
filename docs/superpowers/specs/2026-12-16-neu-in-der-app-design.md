# Neu in der App (Hinweise für Mitarbeiter)

## Wozu
Mitarbeiter sollen kurz sehen, was sich in der App geändert hat, damit sie neue Funktionen nutzen, ohne nachzufragen.

## Ziele, Nicht-Ziele
- Ziel: kurze Hinweise auf der Mitarbeiter-Startseite, einmal je Person, mit Weg zur neuen Stelle.
- Nicht-Ziel: Hinweise für Admins, Push-Mitteilungen, Bearbeiten der Texte in der App.
- Darf nicht passieren: Hinweise auf etwas, das noch nicht live ist; Neuerungen zwischen den betrieblichen Ankündigungen;
  Hinweise, die immer wiederkommen.

## Wege (entschieden: A)
- **A Texte im Code, gesehen im Konto** (gewählt): Einträge liegen im Repository und gehen mit der Funktion zusammen live;
  wer was weggetippt hat, steht im Konto (gilt auf allen Geräten).
- B Texte in der Datenbank mit Admin-Seite: mehr Pflege, kaum Nutzen, weil Claude die Texte ohnehin mit jeder Änderung schreibt.
- C Ankündigungen erweitern: vermischt App-Neuerungen mit betrieblichen Ankündigungen.

## Entscheidungen des Inhabers
- Texte im Code, „gesehen“ im Konto.
- Claude schreibt jeden Text und zeigt ihn dem Inhaber im Chat, bevor er live geht, auch bei kleinen Änderungen, die sonst
  ohne Rückfrage veröffentlicht werden.

## So sieht es aus (Vorschlag Claude)
- Startseite oben (nach dem Fotokopf, vor „Zu erledigen“) eine Karte „Neu in der App“ mit höchstens 3 ungesehenen
  Einträgen, neueste zuerst; je Eintrag Titel, ein Satz und optional „Ansehen“ (Ziel in der App). × blendet alle gezeigten
  Einträge für diese Person aus. Ohne ungesehene Einträge keine Karte. Zählt nicht zu „N Dinge warten auf dich“.
- Unten auf der Startseite der Link „Was ist neu“: Fenster mit allen Einträgen, neueste zuerst.
- Wer nach einem Eintrag angelegt wurde, sieht ihn nicht als neu (steht aber im Verlauf).
- Bisherige Mitarbeiter sehen beim Start die ersten Einträge.

## Bau (Rahmen für den Plan)
- Einträge in `lib/neuigkeiten.js`: `{ id, date, title, text, link? }`, `id` fortlaufend, nie wiederverwendet.
- Konto: Spalte `users.news_seen_id` (Zahl, leer = 0).
- `GET /api/me/neuigkeiten` (nur Mitarbeiter): `unseen` (id > news_seen_id und date >= Anlegetag), `all`.
  `POST /api/me/neuigkeiten/gesehen` `{ upTo }` setzt `news_seen_id` auf höchstens die größte vorhandene id.
- Startseite `employee.html`/`employee.js`, Farben nur über Variablen, hell und dunkel, 390 px und Desktop.
- Regel in CLAUDE.md: Jede Änderung an der Mitarbeiteransicht bekommt einen Eintrag, der Text geht vorher an den Inhaber.
- Anleitung: Kapitel Startseite um die Karte ergänzen, PDF neu bauen.

## Erste Einträge (vom Inhaber freigegeben, Reihenfolge in der Karte von oben)
1. **Abschlussliste nach jedem Event**: „Nach dem Event füllt einer aus dem Team die Abschlussliste aus: Arbeitszeiten,
   verbrauchte Getränke und Besonderheiten. Sie steht unter Zu erledigen, am Eventtag schon vor dem Ende. Wer sie zuerst
   abschickt, erledigt sie für alle.“ Ohne „Ansehen“.
2. **Meine Unterlagen**: „Deine Angaben, dein Lohn und deine Dokumente an einem Ort. Hygienebelehrung und Co. lädst du
   selbst mit dem Handy hoch.“ „Ansehen“ führt zu `/unterlagen.html`.
3. **Als Nächstes**: „Dein nächstes Event steht oben in Gold, mit Zeit, Ort, Team und Route.“ Ohne „Ansehen“.

Ein Eintrag hat einen Titel und ein bis drei kurze Sätze. Die Karte ordnet nach `id` absteigend; die Abschlussliste
bekommt deshalb die höchste der drei ersten ids.
