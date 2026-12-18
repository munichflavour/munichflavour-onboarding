# Anfragen aus dem Website-Formular einrichten

Anfragen vom Website-Formular (Netlify) kommen im Portal unter `/anfragen/` an. Admins sehen sie dort und legen daraus
ein Projekt in Rentman an. Neue Anfragen melden sich per Push bei allen Admins. Die Seite ist nur für Admins, denen
der Inhaber die Anfragen freigegeben hat.

Diese Anleitung beschreibt die einmalige Einrichtung. Das Portal ändert in Rentman nur das, was Admins ausdrücklich
anlegen. Es löscht dort nie etwas.

## 1. Geheimnis erzeugen

1. Im Passwortmanager ein zufälliges Geheimnis mit 40 Zeichen erzeugen (Buchstaben und Ziffern genügen).
2. Das Geheimnis nur im Passwortmanager, in Railway und in Netlify eintragen. Nicht in Chats, E-Mails oder Dateien.

## 2. In Railway setzen

Im Railway-Dienst „Portal“ unter **Variables**:

| Variable | Wert |
|---|---|
| `ANFRAGEN_WEBHOOK_SECRET` | das Geheimnis aus Schritt 1 (Pflicht) |
| `ANFRAGEN_FORM_NAME` | Name des Netlify-Formulars, nur nötig wenn er nicht `anfrage` heißt |
| `ANFRAGEN_RUECKRUF_FORM_NAME` | Name des Rückruf-Formulars, nur nötig wenn er nicht `rueckruf` heißt |

Rentman nutzt denselben Token wie der Catering-Kalkulator (Variable `RENTMAN_API` im Portal-Dienst). Der Rentman-Benutzer
dieses Tokens braucht jetzt **Lese- und Schreibrechte**, weil das Portal Projekte und Kontakte anlegt.

Ohne `ANFRAGEN_WEBHOOK_SECRET` weist das Portal alle Aufrufe von Netlify mit Fehler 503 ab. Das Portal läuft sonst normal weiter.
Nach dem Speichern startet Railway den Dienst neu.

## 3. In Netlify den Webhook anlegen

1. In Netlify die Website öffnen, dann **Forms > Submission notifications > Add notification**.
2. Als Art den ausgehenden Webhook wählen („Outgoing webhook“).
3. Als Formular das Anfrageformular auswählen.
4. Als URL eintragen: `https://<Portal-Adresse>/api/anfragen/eingang`
   (statt `<Portal-Adresse>` die Adresse des Portals, wie sie Mitarbeiter im Browser aufrufen).
5. Im Feld für das JWS-Geheimnis („JWS secret token“) dasselbe Geheimnis wie in Railway eintragen. Speichern.

Das Portal prüft die Signatur im Kopf `X-Webhook-Signature` (HS256). Andere Formulare auf der Website ignoriert es.

**Rückruf-Formular:** Für das kurze Formular „Rückruf“ (Netlify-Name `rueckruf`) die Schritte 1 bis 5 ein zweites Mal
durchgehen und dabei in Schritt 3 das Rückruf-Formular wählen. URL und Geheimnis sind dieselben wie beim Anfrageformular.
Steht in Netlify „Any form“ (alle Formulare) zur Wahl, genügt auch eine einzige Benachrichtigung dafür.

## 4. Kopie per E-Mail behalten (Outlook)

Netlify schickt die Anfrage weiterhin per E-Mail. Damit das Postfach aufgeräumt bleibt, in Outlook eine Regel anlegen:
Absender `formresponses@netlify.com`, Aktion „In Ordner verschieben“ nach **Anfragen (Kopie)**. Die Mails dienen nur als Sicherung.

## 5. Testen

1. Auf der Website eine Test-Anfrage über das Formular abschicken.
2. Im Portal als Admin `/anfragen/` öffnen (auch über die Kachel „Anfragen“ auf der Admin-Startseite). Die Anfrage steht
   in der Liste und alle Admins haben eine Push-Mitteilung bekommen.
3. Die Anfrage öffnen, Kontakt prüfen und ein Projekt in Rentman anlegen.
4. Danach die Test-Anfrage öffnen und unten „Testanfrage löschen“ wählen. Sie verschwindet aus „Neu“ und „Erledigt“ und
   zählt nicht mehr zu „Diese Woche“. Ein schon angelegtes Projekt bleibt in Rentman und wird dort von Hand gelöscht.
   (Die Zeile bleibt mit Löschvermerk in der Datenbank, damit eine erneute Zustellung vom Formular sie nicht wieder anlegt.)

Kommt nichts an: Im Railway-Log nach Meldungen mit `[anfragen]` suchen. Fehler 401 bedeutet, die Geheimnisse in Netlify
und Railway sind verschieden. Fehler 503 bedeutet, `ANFRAGEN_WEBHOOK_SECRET` fehlt.

## Nach dem Einrichten prüfen

Diese Punkte lassen sich erst mit echten Daten bestätigen:

- [ ] Die echte Anfrage kommt an: Formularname, Feldnamen und Inhalte stimmen mit dem überein, was das Portal erwartet
      (sonst `ANFRAGEN_FORM_NAME` anpassen oder die Zuordnung der Felder korrigieren).
- [ ] Der Link zum angelegten Projekt in Rentman öffnet das richtige Projekt (Format des Links).
- [ ] Ein Test-Projekt in Rentman anlegen, prüfen und danach in Rentman von Hand löschen. Das Portal löscht dort nie.

## Adresse und Veranstaltungsort im Formular

- Die Felder **Straße und Hausnummer**, **PLZ** und **Ort** sind die **Kundenadresse**. Ein neuer Kunde bekommt sie in
  Rentman als Besuchs-, Post- und Rechnungsadresse.
- Das freiwillige Freitextfeld **Veranstaltungsort** (Bezeichnung im Formular genau „Veranstaltungsort“) sagt, wo
  gefeiert wird. Ist es leer oder steht dort etwas wie „gleich wie Adresse“, „selbe Adresse“, „siehe oben“ oder
  „bei uns“, ist die Veranstaltung an der Kundenadresse (Vorschlag „Wie Kunde“; `sameAsAddress` in
  `modules/anfragen/parse.js`).
- Sonst wird der Text zum Vorschlag für den Ort: Steht eine PLZ darin („Schloss Beispiel, Am Park 3, 82000 Musterdorf“),
  werden Name, Straße, Hausnummer, PLZ und Stadt herausgelesen (`parseLocationText`) und Rentman wird nach der Adresse
  durchsucht; ohne PLZ nach genau diesem Namen. Gibt es den Ort schon, ist „Vorhandener Ort“ vorgewählt, sonst
  „Neuer Ort“ mit den gelesenen Angaben. Die Notiz fürs Projekt nennt den Veranstaltungsort beim Event und die
  Kundenadresse darunter unter „Kunde“.

## Kontaktperson am Projekt

- **Firmen** brauchen einen Ansprechpartner: vorhandene Person in Rentman wählen oder aus der Anfrage neu anlegen.
- **Privatkunden:** Der Auftraggeber wird automatisch Kontaktperson am Projekt. Ein neuer Privatkunde bekommt sich selbst
  (Vorname, Nachname, E-Mail, Telefon aus der Anfrage) als Kontaktperson. Bei einem vorhandenen Privatkunden ist eine
  Kontaktperson mit gleichem Namen oder gleicher E-Mail vorgewählt, sonst „Neue Kontaktperson aus der Anfrage anlegen“
  (`apVorschlag`, `body` in `modules/anfragen/web/anfragen.js`). Wird eine hängende Privat-Anfrage fortgesetzt, die noch
  keine Kontaktperson hat, wird sie dabei nachgetragen.

## Rückrufe

- Das kurze Formular „Rückruf“ der Website (Felder Name, Telefon, Grund, Notiz, Seite, Sprache) landet in derselben Liste
  unter „Neu“, mit Telefon-Symbol und Schild „Rückruf“ (Spalte `art` = `rueckruf`). Admins mit Freigabe Anfragen bekommen
  den Push „Rückruf erbeten“ mit Name und Grund.
- Im Detail stehen oben „Anrufen“ und „Zurückgerufen“. „Zurückgerufen“ (`POST /api/anfragen/:id/zurueckgerufen`, nur für
  offene Rückrufe) schiebt ihn mit Name und Zeit unter „Erledigt“, „Wieder öffnen“ holt ihn zurück. In Rentman passiert dabei
  nichts. Wird aus dem Gespräch ein Auftrag, darunter wie gewohnt in Rentman anlegen (Datum und Vorlage von Hand).
- Testrückrufe wie Testanfragen unten mit „Testanfrage löschen“ entfernen.
