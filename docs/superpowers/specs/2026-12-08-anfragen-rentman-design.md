# Anfragen aus dem Website-Formular als Rentman-Projekt anlegen

Stand: 9.12.2026. Ergebnis eines Gesprächs mit dem Inhaber. Was ausdrücklich so entschieden wurde, steht ohne
Zusatz. Was Claude festgelegt hat und der Inhaber noch prüfen kann, ist mit **(Claude)** markiert.

## Warum

Kundenanfragen von munichflavour.de werden heute von Hand in Rentman abgetippt: Kunde anlegen, Projekt aus
Vorlage anlegen, Datum, Kontakt und Details eintragen. Das soll das Portal übernehmen. Ein Admin prüft die
Anfrage, wählt die Vorlage und legt das Projekt mit einem Klick an.

## Ziele

- Jede Formular-Anfrage landet automatisch und vollständig im Portal.
- Admins sehen neue Anfragen auf der Admin-Startseite und bekommen eine Push-Nachricht.
- Ein Admin öffnet die Anfrage, korrigiert bei Bedarf die Daten, wählt die Rentman-Vorlage und klickt
  „Projekt in Rentman anlegen“. Das Portal legt Kunde (falls neu) und Projekt an und zeigt danach den Link zum Projekt.

## Nicht-Ziele

- Kein Angebot, keine Artikel, keine Preise im Projekt.
- Nur eine Vorlage pro Projekt. Mehrere angekreuzte Bars bedeuten: Der Kunde ist unsicher, das wird im Gespräch
  geklärt.
- Keine Notiz und keine Aufgabe in Rentman. Die Projektnotiz (sie steht später auf Angebot und Lieferschein)
  tragen die Admins weiterhin selbst ein. Die Rentman-API kann Projektnotizen nicht schreiben (siehe Tests).
- Kein Zugriff des Portals auf das Microsoft-365-Postfach. Die E-Mails sortiert eine Outlook-Regel (siehe unten).
- Kein automatischer Abgleich zwischen E-Mails und Portal (kann später ergänzt werden, siehe „Später“).
- Mitarbeiter haben keinen Zugriff. Keine Freigabe über `user_programs`.

## Was auf keinen Fall passieren darf

- Das Portal löscht in Rentman nichts. Es gibt im Code keine DELETE-Anfrage an Rentman.
- Ein Projekt entsteht nie ohne Klick eines Admins (Spam und Testanfragen kommen sonst direkt nach Rentman).
- Ein Projekt wird nicht doppelt angelegt (Doppelklick, zwei Admins gleichzeitig, erneutes Absenden).
- Ein vorhandener Rentman-Kunde wird nicht stillschweigend doppelt angelegt.
- Fremde können keine Anfragen ins Portal einschleusen (nur von Netlify unterschriebene Meldungen zählen).
- Der Rentman-Schlüssel erscheint nie in Antworten, Logs oder im Frontend.

## Ausgangslage

- Website: munichflavour.de auf Netlify, Formular über Netlify Forms. Netlify schickt jede Anfrage als E-Mail
  (Absender `formresponses@netlify.com`) an `anfragen@munichflavour.de`. Das bleibt so.
- Felder einer Anfrage (aus einer echten E-Mail vom 8.12.2026, die Feldnamen im Formular selbst können anders
  heißen): Subject, Name (Name oder Firma, ein Feld), Email, Telefon, Datum („19.12.2026“ oder
  „29.1.2027 – 31.1.2027“), Uhrzeit (Freitext, z. B. „ca. 17 - 22 Uhr“), Gäste, Anlass, Veranstaltungsadresse
  (Freitext, z. B. „München“), Bar (Mehrfachauswahl: Schwarze Bar, Holzbar Urban, Holzbar Rustikal, Wohnbar, ...),
  Getränke (Mehrfachauswahl: Cocktails, Kaffee, Getränke), Branding (ja/nein), Nachricht, Aufmerksam durch, Sprache.
  Leere Felder kommen als „–“. Seit 9.12.2026 (Testanfrage vom 9.12., 19:06) kommt die Adresse in Pflichtfeldern:
  „Straße und Hausnummer“ (ein Feld, z. B. „Hauptstr. 11b“), „PLZ“ („85586“), „Ort“ („Poing“); die Bezeichnungen
  stammen aus der E-Mail, die technischen Feldnamen im Payload sind am echten Webhook zu prüfen. Das Portal trennt
  die Hausnummer am Ende ab (z. B. „11b“, „6 - 8“, „6/8“; nicht sicher trennbar heißt: alles ins Straßenfeld),
  korrigierbar vor dem Anlegen. Ältere Anfragen haben nur „Veranstaltungsadresse“ als Freitext; auch das muss gehen.
  Neu im Formular ist die Bar „Chrombar“, für die es in Rentman (noch) keine Vorlage gibt: kein Vorschlag, bis eine
  passende Vorlage existiert oder der Inhaber eine nennt.
- Rentman: Die Public API kann Projekte aus Vorlagen anlegen (`POST /projects/:createFromTemplate` mit `template`
  und `start_date`), Kunden setzen (`POST /projects/{id}/:setClient` mit `client`, `contact_person`, `copy_data`),
  Kontakte und Ansprechpartner anlegen (`POST /contacts`, `POST /contacts/{id}/contactpersons`), den Projektnamen
  ändern (`PUT /projects/{id}`). Projektnotizen (Reiter „Notizen“) gibt es in der API nicht.
  Vorlagen liest `GET /projecttemplates` (heute: Ape, BetonBar, Brotzeit Bar, HolzBar groß, HolzBar klein,
  HolzBar urban, Kaffee, Ohne Bar, Schwarze Bar, WohnBar). Grenzen: 10 Anfragen pro Sekunde, 50.000 pro Tag.
  OpenAPI-Beschreibung: https://api.rentman.net/ (Redoc, Version 1.21.0).
- Rentman-Schlüssel: Es gibt pro Rentman-Benutzer nur einen gültigen Schlüssel (ein neuer macht den alten
  ungültig). Der vorhandene Schlüssel (`RENTMAN_API`, Schreibweise egal) wird auch von Catering-Kalkulator und
  Kartengenerator genutzt. Lesen und Schreiben sind geprüft.
- Projektnamen in Rentman: meist der Kunde („Kalb Media GmbH“), teils mit Zusatz („Niessing Schmuck - Betonbar“).
- Portal: Express, SQLite (better-sqlite3), Module nach dem Muster `modules/catering` (`mount(app, db, {...})`).
  `csrfProtection` in `server.js` lehnt jedes POST ohne passenden Origin ab, und `express.json` parst den Body
  vorher. Push an Admins: `sendPushToAdmins(title, body, url)`. Die Admin-Startseite zeigt „offene Punkte“
  (Vorbild: „N Auslagen offen“).

## Ansätze

Wie die Anfrage ins Portal kommt:

- **A) Netlify meldet jede Anfrage per Webhook ans Portal (gewählt).** Sofort, saubere Felder, kein Zugang zum
  Netlify-Konto nötig. Fällt eine Meldung aus, fehlt die Anfrage im Portal. Abgedeckt durch die E-Mail als Kopie,
  den Wochenzähler und „Anfrage von Hand anlegen“.
- B) Portal fragt die Netlify-API regelmäßig ab. Verworfen: Netlify-Schlüssel gelten für das ganze Konto
  (Website ändern oder löschen), zu viel Macht für diesen Zweck.
- C) Portal liest die E-Mails im Postfach. Verworfen für den Start: braucht einen Microsoft-365-Zugang und muss
  E-Mail-Text auslesen, der bei Formularänderungen bricht. Bleibt Option für einen späteren automatischen Abgleich.

Wo die Freigabe passiert:

- **Im Portal (gewählt):** Kundenprüfung, Push, Übersicht, Vorlagenwahl an einem Ort.
- In Rentman unter „Projektanfragen“: weniger Bauaufwand, aber ohne Kundenprüfung, Push und Übersicht. Verworfen.

E-Mails:

- **Bleiben als Sicherheitsnetz (gewählt).** Eine Outlook-Regel verschiebt alle E-Mails von
  `formresponses@netlify.com` in den Ordner „Anfragen (Kopie)“. Das richtet der Inhaber selbst ein, Claude liefert
  die Schritte. Das Portal verschiebt keine E-Mails.

## Entscheidungen zum Ablauf

1. **Eingang.** Netlify schickt bei jeder Formular-Anfrage eine Meldung (Outgoing Webhook mit JWS-Signatur) an
   eine öffentliche Portal-Adresse **(Claude: `POST /api/anfragen/eingang`)**. Das Portal prüft die Signatur mit
   einem gemeinsamen Geheimnis aus der Umgebungsvariable **(Claude: `ANFRAGEN_WEBHOOK_SECRET`)** und speichert die
   Anfrage. Ohne gültige Signatur: Ablehnung, nichts gespeichert. Ohne gesetztes Geheimnis ist der Eingang
   abgeschaltet. Dieselbe Netlify-Anfrage zweimal (gleiche Netlify-ID) wird nur einmal gespeichert.
   Die Route muss vor `csrfProtection` und vor `express.json` liegen (eigener Raw-Body für die Signaturprüfung).
   **(Claude: Nur das Anfrageformular wird übernommen. Meldungen anderer Netlify-Formulare werden anhand des
   Formularnamens ignoriert. Im Postfach kamen bisher nur Meldungen dieses einen Formulars an.)**
2. **Benachrichtigung.** Push an alle Admins: „Neue Anfrage“ mit Anlass, Datum, Gästen und Name. Die
   Admin-Startseite zeigt bei den offenen Punkten „N neue Anfragen“, Klick führt zum Bereich Anfragen.
3. **Bereich „Anfragen“ (nur Admins).** Erreichbar über die Admin-Programme bzw. die Startseite. Liste mit Reitern
   Neu und Erledigt (erledigt = angelegt oder abgelehnt), je Eintrag Anlass, Datum, Gäste, Name, Eingangszeit.
   Oben der Zähler „Diese Woche: N Anfragen“ **(Claude: Kalenderwoche Montag bis Sonntag, Eingangszeit in
   Europe/Berlin)** für den Vergleich mit dem Outlook-Ordner.
4. **Detailansicht.** Alle Felder der Anfrage, die für Rentman relevanten als bearbeitbare Felder: Kunde (Name),
   Art (Firma oder Privatperson), Ansprechpartner (Vorname, Nachname, nur bei Firma), E-Mail, Telefon,
   Startdatum, Projektname. Der Projektname wird vorgeschlagen: Kunde, und wenn ein Anlass gewählt ist, dazu der
   Anlass **(Claude: Schreibweise „Kunde - Anlass“ wie bei bestehenden Projekten, z. B. „Garrett Leight B.V. -
   Messe“; ohne Anlass oder bei „–“ nur der Kunde)**. Der Vorschlag ist änderbar. Die Originaldaten der Anfrage
   bleiben unverändert gespeichert.

   **Aufbau (mit dem Inhaber abgestimmt).** Die Ansicht muss alles zeigen, was der Kunde angegeben hat, gut
   gegliedert, damit das Projekt in Rentman danach fertig gebaut werden kann:

   ```
   Messe · 29.01.2027 bis 31.01.2027 (3 Tage)
   Eingang 08.12.2026, 16:54 · Neu
   VERANSTALTUNG   Datum, Uhrzeit, Gäste, Anlass, Adresse
   WÜNSCHE         Bar (bei mehreren: „mehrere Bars, im Gespräch klären“), Getränke, Branding
   NACHRICHT DES KUNDEN   vollständig
   KUNDE           Name, Firma/Privat, E-Mail, Telefon, Sprache, Aufmerksam durch
   IN RENTMAN ANLEGEN   Projektname, Kunde (vorhanden/neu), Vorlage, Ort, Knopf
   ```

   - Jedes Feld der Netlify-Meldung wird angezeigt. Felder, die das Portal nicht kennt (z. B. später neu ins
     Formular aufgenommene), erscheinen in einem Abschnitt „Weitere Angaben“ mit ihrem Feldnamen.
   - Leere Angaben erscheinen als „–“.
   - Am Handy alles untereinander; am Desktop die Anfrage links, „In Rentman anlegen“ rechts.
   - Nach dem Anlegen eine Liste „In Rentman noch erledigen“: Notiz ausfüllen; bei mehrtägigen Anfragen
     „Zeitraum bis TT.MM.JJJJ anpassen“; „Ort setzen“, wenn „Keiner“ gewählt war.
5. **Vorlage.** Auswahlfeld mit allen Vorlagen aus Rentman (live gelesen, kurz zwischengespeichert). Der Admin
   muss eine Vorlage wählen, sonst kein Anlegen. Vorschlag nur, wenn genau eine Bar angekreuzt ist
   **(Claude: Zuordnung Schwarze Bar zu „Schwarze Bar“, Wohnbar zu „WohnBar“, Holzbar Urban zu „HolzBar urban“;
   keine Bar, aber Kaffee angekreuzt zu „Kaffee“)**. Holzbar Rustikal hängt von der Gästezahl ab: ab 100 Gästen
   „HolzBar groß“ (mindestens 2 Barkeeper), darunter „HolzBar klein“ (1 Barkeeper); ohne Gästezahl kein Vorschlag. Bei mehreren Bars kein Vorschlag, die Bars stehen als Hinweis daneben. Die Zuordnung steht an einer
   Stelle im Code, damit sie leicht änderbar ist. Für eine Bar ohne feste Zuordnung gilt: Gibt es eine Vorlage mit
   demselben Namen (Groß-/Kleinschreibung und Leerzeichen egal, z. B. „Chrombar“), wird diese vorgeschlagen.
6. **Kunde.** Vor dem Anlegen sucht das Portal in Rentman nach vorhandenen Kontakten (gleiche E-Mail, sonst
   gleicher Name) und zeigt Treffer an. Der Admin wählt: vorhandenen Kontakt nehmen oder neuen anlegen.
   **(Claude: Art Firma oder Privat wird geraten, Firma wenn der Name GmbH, AG, UG, KG, e.V., B.V., Ltd, Inc.,
   SE oder ähnliches enthält, sonst Privat; umstellbar. Bei Privat werden Vor- und Nachname aus dem Namen
   getrennt, letztes Wort ist der Nachname, bearbeitbar. Neuer Kontakt bekommt E-Mail und Telefon; bei Firma
   zusätzlich ein Ansprechpartner, Name leer lassen, wenn unbekannt.)**
   **(Claude: Bei einem vorhandenen Kontakt werden dessen Daten in Rentman nicht überschrieben. Weichen E-Mail
   oder Telefon aus der Anfrage ab, zeigt das Portal das als Hinweis an, und die Angaben aus der Anfrage stehen in
   der Detailansicht. Bei einer Firma wählt der Admin einen vorhandenen Ansprechpartner oder „neuen Ansprechpartner aus der
   Anfrage anlegen“ (`POST /contacts/{id}/contactpersons`). Weitere Schreibaufrufe auf Kontakte gibt es nicht.)**
7. **Projekt anlegen.** Ein Klick, dann in dieser Reihenfolge: Kontakt anlegen (falls neu), Projekt aus Vorlage
   mit Startdatum anlegen, Projektname setzen, Kunde (und Ansprechpartner) setzen mit `copy_data: true`.
   Keine Notiz, keine Aufgabe. Die Vorlage bringt Zeiten, Funktionen und eine Notiz mit leeren Überschriften
   („Personenanzahl ca.“, „Event“, „Hinweise“) mit; die füllen die Admins selbst aus. Danach wird der Ort
   gesetzt, wenn einer gewählt ist (Punkt 7a).
   Der Zeitraum mehrtägiger Anfragen lässt sich über die API nicht setzen (nur das Startdatum beim Anlegen; Projekt-,
   Unterprojekt- und Materialzeiträume sind nicht schreibbar). Das Portal weist nach dem Anlegen darauf hin.
   Material lässt sich über die API ebenfalls nicht ins Projekt schreiben; es kommt nur über die Vorlage.
7a. **Ort.** Ein Ort ist in Rentman ein Kontakt (`POST /projects/{id}/:setLocation`). Bisher ist der Ort bei etwa
   der Hälfte der Projekte der Kunde selbst, sonst ein eigener Ort-Kontakt mit Besuchsadresse, meist im
   Kontaktordner „Veranstaltungsorte“ (`/folders/35`), z. B. „Messe München“. In der Detailansicht wählt der Admin:
   - **Wie Kunde:** Ort = der Kunde des Projekts.
     **(Claude: Wird der Kunde dabei neu angelegt, bekommt er die Adresse aus der Anfrage als Besuchsadresse.
     Bei einem vorhandenen Kunden wird seine Adresse nicht geändert.)**
   - **Vorhandenen Ort:** Suche in Rentman-Kontakten nach Name oder Adresse. Das Portal schlägt Treffer vor, deren
     Besuchsadresse zu Straße und PLZ der Anfrage passt.
   - **Neuen Ort anlegen:** Name, Straße, Hausnummer, PLZ, Stadt (vorausgefüllt aus der Anfrage, Name leer), als
     Kontakt Typ Firma im Ordner „Veranstaltungsorte“ mit Besuchsadresse.
   - **Keiner:** Ort bleibt leer, wird in Rentman von Hand gesetzt.
   **(Claude: Voreinstellung „Keiner“, weil aus der Anfrage nicht erkennbar ist, ob die Feier beim Kunden
   stattfindet. Bei `setLocation` `copy_data: false`, damit das Steuerschema des Kunden bleibt.)** Ein neuer Ort
   ist wie ein neuer Kunde Teil der Wiederaufnahme nach Fehlern (Punkt 9): nie doppelt anlegen.
8. **Ergebnis.** Die Anfrage ist danach „In Rentman angelegt“, mit Projektnummer, Link zum Projekt in Rentman
   (Konto `munichflavour.rentmanapp.com`, genaues Linkformat am echten Projekt prüfen),
   wer und wann. Ein zweites Anlegen ist gesperrt (auch bei gleichzeitigem Klick, Sperre in der Datenbank).
9. **Fehler mittendrin.** Bricht ein Schritt ab, zeigt das Portal klar, was schon in Rentman angelegt wurde (mit
   Link) und was fehlt. Bereits angelegte Teile werden gespeichert, damit ein erneuter Versuch sie nicht doppelt
   anlegt, sondern dort weitermacht. Nichts wird automatisch gelöscht.
10. **Ablehnen.** „Ablehnen / Spam“ markiert die Anfrage im Portal als abgelehnt (wer, wann). In Rentman passiert
    nichts. Rückgängig machbar **(Claude: „Wieder öffnen“)**.
11. **Von Hand anlegen.** Ein Admin kann eine Anfrage selbst erfassen (für eine Meldung, die nicht ankam). Gleiche
    Felder wie das Formular, gekennzeichnet als „von Hand angelegt“.

## Rechte und Sicherheit

- Alle Seiten und Schnittstellen außer dem Eingang nur für Admins (`requireAdmin`). Die Rechte werden bei jedem
  Aufruf geprüft.
- Schreibzugriff auf Rentman nur in einem eigenen Modul **(Claude: `modules/anfragen/rentmanWrite.js`)** mit genau
  den nötigen POST- und PUT-Aufrufen. `modules/catering/rentman.js` bleibt nur lesend. Es gibt keine
  Löschfunktion. Derselbe Rentman-Schlüssel wird genutzt (Rentman erlaubt nur einen pro Benutzer). Ein getrennter
  Schlüssel bräuchte einen eigenen Rentman-Benutzer.
- Schreibrechte des Schlüssels sind geprüft (9.12.2026): Projekt aus Vorlage anlegen, umbenennen, Kontakt
  anlegen und ändern, Kunde setzen funktionieren. Das Startdatum landet mit den Zeiten der Vorlage im Projekt
  (Vorlage „Ohne Bar“: 17:00 bis 23:30). Die Projektnotiz eines Kontakts wird beim Setzen des Kunden über die API
  nicht ins Projekt übernommen (getestet), daher kein Umweg darüber.
- Eingangsdaten sind fremde Eingaben: Länge begrenzen, in der Oberfläche nur als Text ausgeben.

## Design

Nach den Regeln in `CLAUDE.md`: Farben nur über Variablen, Hell und Dunkel, SVG-Icons, keine Emojis, keine
Gedankenstriche, Handy (390 px) und Desktop. Nach Änderungen in `public/` `STATIC_CACHE` erhöhen.

## Einrichtung (Inhaber, mit Anleitung von Claude)

1. Bei Railway `ANFRAGEN_WEBHOOK_SECRET` setzen (selbst erzeugt, nicht im Chat).
2. In Netlify unter Formular-Benachrichtigungen einen Outgoing Webhook auf die Portal-Adresse mit demselben
   Geheimnis anlegen.
3. Outlook-Regel: Absender `formresponses@netlify.com` in Ordner „Anfragen (Kopie)“.
4. Einmal eine Test-Anfrage über das Formular schicken und ein Test-Projekt anlegen.

## Später, nicht jetzt

- Knopf „Notiz kopieren“ mit fertig ausgefülltem Text im Aufbau der Vorlagen-Notiz, falls das Abtippen stört.
- Notiz automatisch schreiben, falls Rentman das in der API anbietet (Anfrage über die Public Roadmap).
- Automatischer Abgleich mit dem Postfach (nur lesend, auf `anfragen@` beschränkt), falls im Wochenvergleich
  Anfragen fehlen.
- Enddatum setzen, falls die API es später erlaubt.

## Dem Umsetzenden überlassen

- Tabellen- und Spaltennamen, Aufbau der Oberfläche im Rahmen der Beschreibung, Aufteilung in Dateien.
- Genaues Auslesen der Netlify-Meldung (Feldnamen im Payload am echten Beispiel prüfen).
- Wie Datumstext („29.1.2027 – 31.1.2027“, „2026-11-23“) in Start- und Enddatum zerlegt wird; nicht erkennbar
  heißt leer lassen, der Admin trägt es ein.
