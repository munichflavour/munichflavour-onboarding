# Prüfung des Portals

Systematische Prüfung des ganzen Portal-Repositorys, Stand `origin/main` 90655f5, Branch `review/portal-pruefung`.
Die Buchhaltung wurde vorher eigenständig geprüft (Repository `munichflavour-buchhaltung`, eigene `REVIEW.md`).

## Phase 0: Überblick

### Teile

| Teil | Ort | Wer darf |
|---|---|---|
| Portal: Anmeldung, Admin-Bereich, Mitarbeiter-Startseite, Dokumente, Ankündigungen, Codes, Überstunden, Push | `server.js`, `public/`, `lib/`, `modules/anleitung.js` | Admin alles, Mitarbeiter eigene Startseite |
| Catering-Kalkulator | `modules/catering/` | Admin und freigeschaltete Mitarbeiter, eigenes Passwort |
| Anfragen (Website-Formular, Rentman-Projekte) | `modules/anfragen/` | Admin, Buchhaltungs-Passwort; Formular-Eingang per Webhook mit Signatur |
| Kartengenerator (Python) | `tools/cocktailkarte/`, Proxy `/karten/` in `server.js` | Admin und freigeschaltete Mitarbeiter; eigener Dienst mit `KARTEN_TOKEN` |
| Weiterleitung zur Buchhaltung | `modules/buchhaltung/` (`proxy.js`, `lock.js`, `auslagenPush.js`) | Admin alles, Mitarbeiter nur Belege hochladen |

### Technik

Node mit Express 4, better-sqlite3, express-session mit connect-sqlite3, multer, pdfkit, pdfjs-dist, web-push,
decimal.js. Kartengenerator in Python als eigener Railway-Dienst. Oberfläche ohne Build-Schritt. 52 Routen und
Middlewares direkt in `server.js`, die Module bringen eigene Router mit.

### Ausgangslage Tests

`npm test`: 307 Tests, 307 bestanden, 0 fehlgeschlagen. Der Kartengenerator (Python) hat keine Tests. Es gibt
weder Lint noch Typprüfung.

## Phase 2: Sicherheitsprüfung

Vier Prüfer, je ein Bereich: Anmeldung und Rechte, Dateien und Push, Module (Catering, Anfragen, Weiterleitungen),
Kartengenerator und eingeschleuster Code in den Seiten (XSS). Gemeldet nur, was einen konkreten Weg hat. Die Funde
ab „mittel“ habe ich selbst im Code nachgeprüft.

**Kein kritischer und kein hoher Fund.**

| Nr. | Schwere | Fund | Ort | Ändert Verhalten |
|---|---|---|---|---|
| S1 | mittel (hoch, falls live noch aktiv) | Das Startpasswort des Kontos `admin` steht im Klartext in `README.md` und `seed.js`. Der Code erkennt bei der Anmeldung, dass es noch gilt, zeigt aber nur einen Hinweis und verlangt keinen Wechsel. Gilt es live noch, kann sich jeder als Admin anmelden. Ob es live noch gilt, sehe ich nicht. | `server.js:516`, `seed.js:62`, `README.md:38` | nur falls aktiv: einmal neues Passwort vergeben |
| S2 | mittel | Die Catering-Diagnose gibt Mitarbeitern mit Catering-Freigabe die Rohdaten beliebiger Rentman-Projekte, samt Kunde, Ansprechpartner, Ort und Preisen. Die Projektnummern laufen fortlaufend, alles lässt sich durchprobieren. Zum Kalkulieren braucht das niemand. | `modules/catering/index.js:122`, `rentman.js:96` | ja: Diagnose nur noch für Admins |
| S3 | mittel | Einmal geöffnete Dokumente und Anhänge liefert die Handy-App danach immer aus dem Zwischenspeicher, ohne den Server zu fragen. Gelöschte Dokumente bleiben so lesbar, ebenso bei gelöschten Mitarbeitern oder abgelaufener Anmeldung. Geleert wird nur beim Klick auf „Abmelden“. | `public/sw.js:62-88` | kaum: offline weiter lesbar, online immer aktueller Stand |
| S4 | niedrig | Push-Abos bleiben nach dem Abmelden und nach dem Zurücksetzen des Passworts bestehen. Ein geteiltes oder verlorenes Gerät zeigt weiter Mitteilungen, bei Admins mit Namen aus neuen Anfragen. | `server.js:521`, `:601-607` | leicht: nach dem Abmelden keine Mitteilungen mehr |
| S5 | niedrig | Push-Adressen werden nicht geprüft und nicht begrenzt, der Versand läuft nacheinander ohne Zeitlimit. Ein Mitarbeiterkonto kann eine Adresse eintragen, die nie antwortet; danach bekommen alle später angemeldeten Geräte keine Mitteilungen mehr. | `server.js:204-240`, `:474-479` | nein |
| S6 | niedrig | Die Sperre nach 5 falschen Anmeldungen gilt nur je IP-Adresse. Ohne `TRUST_PROXY` sperrt sie hinter Railway alle gemeinsam. Benutzernamen lassen sich an der Antwortzeit erkennen. | `server.js:265`, `:342-372`, `:501` | nein |
| S7 | niedrig | Anmeldedaten, die kein Text sind, führen zu einer Fehlerseite mit Programmpfaden (falls `NODE_ENV` nicht `production` ist). | `server.js:497-501` | nein |
| S8 | niedrig | Die Sperre für `/internal` im Buchhaltungs-Proxy unterscheidet Groß und Klein, die Buchhaltung nicht. Ausnutzbar nur von einem Admin-Konto namens `portal-system`, das sich heute nicht anlegen lässt. Ein Mitarbeiterkonto dieses Namens kommt nicht durch (nachgeprüft). | `modules/buchhaltung/proxy.js:91` | nein |
| S9 | niedrig | Ohne `CATERING_PASSWORT` gilt ein eingebautes Passwort, dessen Prüfwert im Repository steht und sich ohne Sperre durchprobieren lässt. | `modules/catering/lock.js:10-22` | nein, wenn die Variable gesetzt ist |
| S10 | niedrig | Die 10-MB-Grenze für Uploads an den Kartengenerator lässt sich mit einem anderen Inhaltstyp umgehen; der Kartengenerator liest dann ohne Obergrenze. Nur für Admins und Mitarbeiter mit Freigabe. | `server.js:455`, `tools/cocktailkarte/app.py:91` | nein |

Geprüft ohne Fund (Auszug): jede Route in `server.js` (alle Admin-Routen mit `requireAdmin`), Rolle bei jeder Anfrage
aus der Datenbank, Sitzungsende nach Passwortwechsel, Einladungen (Zufall, nur Prüfwert gespeichert, einmalig, 7 Tage),
CSRF-Prüfung, Programmfreigaben je Aufruf, Pfadtricks am Buchhaltungs-Proxy, Uploads (Namen, Ablage, Auslieferung mit
`nosniff` und Sandbox), Anfragen-Eingang nur mit gültiger Netlify-Signatur, Rentman nur an die feste Adresse, SQL nur
mit Platzhaltern, PDF-Erzeugung, Kartengenerator nur mit Token, keine Befehlsausführung. Eingeschleuster Code (XSS):
in keiner Oberfläche gefunden.

Betrieb, bitte in Railway prüfen (aus dem Repository nicht sichtbar): `COOKIE_SECURE=true`, `TRUST_PROXY` gesetzt,
`CATERING_PASSWORT` gesetzt, `NODE_ENV=production`, Startpasswort des Admins geändert.

## Phase 3: Qualitätsprüfung

Vier Prüfer aus dem pr-review-toolkit: code-reviewer (Logik), silent-failure-hunter (still verschluckte Fehler),
pr-test-analyzer (Testabdeckung), comment-analyzer (Kommentare, toter Code). Die Funde ab „mittel“ habe ich selbst im
Code nachgeprüft.

### Hoch

| Nr. | Fund | Ort | Ändert Verhalten |
|---|---|---|---|
| Q1 | Bei einer Ankündigung wird der ganze Text als Mitteilung verschickt. Die Push-Dienste nehmen höchstens etwa 4 KB an; bei längeren Ankündigungen bekommt **kein** Mitarbeiter eine Mitteilung. Fehler beim Versand (außer „Abo weg“) verschwinden ohne Logzeile, auch nach neuen Push-Schlüsseln. | `server.js:204-241`, `:901` | ja: Mitteilung gekürzt, der volle Text steht im Portal |

### Mittel

| Nr. | Fund | Ort | Ändert Verhalten |
|---|---|---|---|
| Q2 | Auslagen-Mitteilung: Antwortet die Buchhaltung mit einem Fehler, passiert still nichts. Eine Auslage gilt als gemeldet, bevor die Mitteilung raus ist; scheitert sie, wird nie wieder gemeldet. | `modules/buchhaltung/auslagenPush.js:38-48` | nein (Logzeile, erneuter Versuch) |
| Q3 | Admin-Startseite: Scheitert das Laden, steht dort „Alles erledigt“ oder „Noch keine Mitarbeiter angelegt“, obwohl nur die Daten fehlen (z. B. Buchhaltung startet gerade neu, offene Auslagen fallen weg). | `public/js/admin.js:93-154` | ja: Hinweis „konnte nicht geladen werden“ |
| Q4 | Die Glocke zeigt „Du bekommst hier Benachrichtigungen“, auch wenn der Server das Abo nicht gespeichert hat (z. B. Anmeldung abgelaufen). | `public/js/admin.js:893`, `employee.js:521` | ja: Fehlermeldung statt „An“ |
| Q5 | Kartengenerator: „In die Stammliste gemerkt“ erscheint, ohne dass geprüft wird, ob das Speichern geklappt hat. Korrekturen, auch an Allergenen, können still verloren gehen. | `tools/cocktailkarte/ui/index.html:465-492` | ja: Fehlermeldung, wenn es nicht geklappt hat |
| Q6 | Anfragen: Ein Datum wie „12.6. - 13.6.2027“ wird als Start 13.6. gelesen. Der falsche Tag landet im Vorschlag, in Rentman und in der Mitteilung. | `modules/anfragen/parse.js:113-131` | ja: richtiger Starttag |
| Q7 | Eine neue Fassung der Mitarbeiter-Anleitung bleibt auf Handys auf dem alten Stand (gleiche Ursache wie S3, gemeinsam zu lösen). | `modules/anleitung.js:36-39`, `public/sw.js` | ja: neue Fassung sichtbar |

### Niedrig

| Nr. | Fund | Ort | Ändert Verhalten |
|---|---|---|---|
| Q8 | Überstunden: Ein leeres Stundenfeld setzt still auf 0. Eine Bemerkung, die kein Text ist, bringt das ganze Portal zum Absturz (nur Admin, nur über eine gebaute Anfrage). | `server.js:687-692` | ja (Fehlermeldung statt 0) |
| Q9 | Anfragen: „ca. 1.000 Gäste“ wird zu 1 Gast, dadurch auch die kleine statt der großen Bar vorgeschlagen. | `modules/anfragen/parse.js:99-101` | ja |
| Q10 | Catering: „Automatisch verteilen“ überschreibt von Hand eingetragene Portionen bei Dessert-Zeilen und Zeilen ohne Speise. | `modules/catering/routes/orders.js:74-83` | ja, **Entscheidung** |
| Q11 | Catering: Starten zwei Personen gleichzeitig die Kalkulation für dasselbe Projekt, bekommt die zweite „Interner Fehler“ statt eines Hinweises. Daten bleiben richtig. | `modules/catering/routes/orders.js:170-190` | nur Meldung |
| Q12 | Catering: Zwei Umrechnungsregeln, die aufeinander verweisen, ergeben „Interner Fehler“ statt einer verständlichen Meldung. | `modules/catering/validate.js:58-73`, `units.js:405-418` | nur Meldung |
| Q13 | Catering: Scheitert die Aktualisierung der Rentman-Projektliste im Hintergrund, steht nichts im Log, und jede weitere Anfrage startet sie neu. Neue Projekte fehlen ohne Hinweis. | `modules/catering/rentman.js:89` | kaum (Hinweis bei veralteter Liste) |
| Q14 | Weiterleitungen zu Buchhaltung und Kartengenerator loggen nie, warum sie scheitern. Bricht der Kartengenerator mitten in einem Download ab, hängt der Download. | `modules/buchhaltung/proxy.js:128-132`, `server.js:451` | nur beim Abbruch |
| Q15 | Admin: Ordner, Dokument und Zugangscode löschen zeigen keinen Fehler, wenn es nicht geklappt hat; die Mitarbeiterliste bleibt bei Fehlern im Ladezustand. Mitarbeiter: Pflicht-Ankündigungen fehlen still, wenn das Laden scheitert. | `public/js/admin.js:284, 599, 683, 868`, `employee.js:411` | ja: Meldung statt nichts |
| Q16 | Beim Löschen eines Mitarbeiters bleiben seine Einladungen in der Datenbank (ohne Wirkung, nur Aufräumen). | `server.js:665-675` | nein |
| Q17 | Gegen CLAUDE.md: feste Farbwerte in `public/admin.html` (138, 140, 168); Emojis in Push-Titeln und zwei Stellen in `admin.html`; Halbgeviertstriche als Gedankenstrich. Lange Gedankenstriche gibt es nirgends. | mehrere | Aussehen |

### Testabdeckung

Gut abgedeckt: Catering-Berechnung und -API, Anfragen (Signatur, Anlegen in Rentman), Buchhaltungs-Proxy, Einladungen,
Programmfreigaben, Anhänge. Ungetestet ist vor allem der Kern von `server.js`:

| Nr. | Lücke | Risiko |
|---|---|---|
| T1 | Sperre nach 5 falschen Anmeldungen | hoch |
| T2 | CSRF-Schutz der Portal-Routen (fremde Herkunft wird abgewiesen) | hoch |
| T3 | Rechte aller Admin-Routen; Vorschlag: ein Test, der jede `/api/admin/*`-Route automatisch auf Admin-Prüfung testet | hoch |
| T4 | Überstunden (nur eigener Stand sichtbar, ungültige Eingaben) | mittel |
| T5 | Weiterleitung zum Kartengenerator (Token, Kopfzeilen, Fehler) | mittel |
| T6 | Pflicht-Passwortwechsel sperrt auch die Programme | mittel |
| T7 | Ankündigungen aus Mitarbeitersicht und Bestätigungspflicht | mittel |
| T8 | Kartengenerator (Python): kein einziger Test, mindestens ein Starttest mit Token-Prüfung | mittel |

Frage: `test/catering-orders-api.test.js` nutzt den Lieferantennamen aus dem Beispielkatalog. Ist das ein echter
Lieferant? Laut Projektregel gehören keine echten Namen in Tests.

### Kommentare und Dokumentation

| Nr. | Fund | Ort |
|---|---|---|
| K1 | „Kartengenerator nur für Admins“ stimmt nicht mehr, freigegebene Mitarbeiter dürfen ihn auch nutzen. | `server.js:403-405`, `tools/cocktailkarte/Dockerfile:2` |
| K2 | Catering „nur Admin“: in `lock.js`, unter dem Titel der Seite und in der Anleitung. Die Anleitung nennt außerdem einen Reiter „Programme“, den es nicht mehr gibt, und „← Programme“ statt „Zum Portal“. | `modules/catering/lock.js:2`, `web/index.html:15`, `lock.html:21`, `docs/catering-kalkulator-anleitung.md` |
| K3 | Buchhaltungs-Sperre: „gilt für beide“, gemeint sind drei Bereiche. | `modules/buchhaltung/lock.js:5` |
| K4 bis K10 | Kleinere Reste: verschobene Kommentarzeile, Hinweis „seit deinem letzten Besuch“, den es nicht gibt, README (Projektstruktur, dunkles Design, `/theme.js`, undokumentierte Variablen), Anfragen-Einrichtung ohne Passwortabfrage, alte Catering-Planung, CLAUDE.md-Regeln, gegen die der Code verstößt (siehe Q17). | mehrere |

### Für Phase 5 (Vereinfachen, Funktion bleibt gleich)

| Nr. | Fund | Ort |
|---|---|---|
| V1 | Icons und Hilfsfunktionen doppelt in `admin.js` und `employee.js` (`ICON_PATHS`, `icon`, `escHtml` dreifach, `urlBase64ToUint8Array`, `attachmentLinks`, `logout`, `isNew`); drei ungenutzte Icons. `apiFetch` verhält sich auf beiden Seiten unterschiedlich und bleibt deshalb, wie es ist. | `public/js/admin.js`, `employee.js`, `view.js` |
| V2 | Drei fast gleiche Push-Funktionen, doppelte Upload-Einstellung, viermal dieselbe Mitarbeiter-Prüfung. | `server.js:205-255`, `:568-688` |
| V3 | Ungenutzt: Route `/api/admin/access-codes` (Duplikat), `/api/documents/:id/download`, `previousLoginAt`, unnötige Exporte, die nie gesetzte Option `hidden`. | `server.js`, `modules/*` |
| V4 | Totes CSS: 47 Klassen aus dem früheren Onboarding (Checklisten, Unterschrift, Fortschrittsbalken), die keine Seite mehr nutzt. | `public/css/style.css` |
| V5 | Gemeinsamer Rentman-Zugang für Catering und Anfragen; gemeinsame Sperrseite und Fehlversuch-Sperre für Login, Catering und Buchhaltung. | `modules/catering/rentman.js`, `anfragen/rentmanWrite.js`, `*/lock.*`, `server.js:342-372` |
| V6 | Abhängigkeiten: `content-disposition` wird direkt benutzt, steht aber nicht in `package.json`; `pdfjs-dist` wird nur als Quelle der eingecheckten Kopie gebraucht. | `server.js:13`, `package.json` |
| V7 | Dateien, die nicht ins Repository gehören: `.DS_Store` (zweimal), `.claude/settings.local.json`, 11 Bildschirmfotos aus einem alten Plan (2,3 MB; die Tests überschreiben sie bei jedem Lauf). | `git ls-files` |
| V8 | **Entscheidung:** Catering-Zutaten und -Rezepturen (frühere „Phase 2“) sind aus der Navigation genommen, laufen aber als rund 900 Zeilen Code, Routen und Tests weiter, dazu 7 Tabellen ganz ohne Code. Endgültig streichen? Die Tabellen in der Live-Datenbank bleiben dabei unberührt. | `modules/catering/calc.js`, `routes/recipes.js`, `masterdata.js`, `web/view-recipes.js`, `view-ingredients.js`, `schema.js` |

## Priorisierte Gesamtliste (zur Freigabe)

1. **Sofort, ohne Code (Railway):** Startpasswort des Admins ändern, falls noch aktiv; `COOKIE_SECURE`, `TRUST_PROXY`,
   `CATERING_PASSWORT`, `NODE_ENV=production` prüfen.
2. **Hoch und Mittel, Sicherheit:** S1 Startpasswort erzwingen und aus der README nehmen, S2 Catering-Diagnose nur für
   Admins, S3 und Q7 Dokumente immer frisch vom Server (offline weiter aus dem Speicher).
3. **Hoch und Mittel, Qualität:** Q1 Mitteilungen bei langen Ankündigungen, Q2 Auslagen-Mitteilung, Q3 falsche Entwarnung
   auf der Admin-Startseite, Q4 Glocke, Q5 Stammliste im Kartengenerator, Q6 Datum in Anfragen.
4. **Tests:** T1 bis T3 (Login-Sperre, CSRF, Rechte aller Admin-Routen), dann T4 bis T8.
5. **Niedrig:** S4 bis S10, Q8 bis Q17, K1 bis K10.
6. **Phase 5:** V1 bis V7.
7. **Entscheidung nötig:** Q10 „Automatisch verteilen“ (sollen Hand-Werte stehen bleiben?), V8 Catering-Rezepturen
   streichen, Lieferantenname in den Tests (echt?).

## Umsetzung und Abschluss

Freigegeben vom Inhaber: alles „wie vorgeschlagen“, mit den Empfehlungen zu Q10 (Hand-Werte bleiben), V8
(Rezepturen streichen) und dem Lieferantennamen (Testname). Umgesetzt in sechs Gruppen, je mit Tests, dann eine
unabhängige Prüfung des ganzen Branches und ihre Behebungen. 57 Commits auf `review/portal-pruefung`.

### Prüfung mit echter Ausgabe

- `npm test`: 378 Tests, 377 bestanden, 0 fehlgeschlagen, 1 übersprungen. Übersprungen wird der neue Starttest des
  Kartengenerators (T8), weil hier die PDF-Bibliothek PyMuPDF fehlt; mit `pip install -r tools/cocktailkarte/requirements.txt`
  läuft er. Vorher: 307 Tests. 28 Tests sind mit dem gestrichenen Catering-Code entfallen.
- Start mit leerer Datenbank: Anmeldeseite 200, `/api/me` ohne Anmeldung 401, Admin-API 403, neue Skripte erreichbar,
  Warnung zu `CATERING_PASSWORT` im Log.
- Oberflächen: nach dem Aufräumen (V1, V4) 32 Ansichten vorher und nachher pixelgleich; Catering nach V8 im Browser
  ohne Konsolenfehler.
- Lint und Typprüfung gibt es im Projekt nicht.
- Branch-Review: kein kritischer Fund, zwei wichtige (Anmeldesperre je Name: Aussperren des Admins, überlange Namen),
  beide behoben, dazu vier kleinere (M1, M2, M4, M6).

### Behoben

| Nr. | Was | Abweichung vom Vorschlag |
|---|---|---|
| S1 | Startpasswort muss sofort geändert werden, auch vom Admin, auch in einer schon laufenden Sitzung; nicht mehr in der README | |
| S2 | Rentman-Diagnose nur für Admins | |
| S3, Q7 | Dokumente online immer frisch, offline weiter lesbar; abgelaufene Anmeldung leert den Speicher | |
| S4 | Abmelden und Zurücksetzen beenden Push-Abos des Geräts bzw. der Person | |
| S5 | Push nur an bekannte Dienste, höchstens 5 Geräte je Person, Versand parallel mit Zeitlimit | |
| S6 | Railway setzt `trust proxy` automatisch; zusätzlich Sperre je Benutzername; gleiche Antwortzeit | Sperre je Name 100 statt 20 je Stunde (Branch-Review: sonst ließe sich der Admin aussperren) |
| S7 | Kurze Fehlermeldungen statt Stacktrace; Höchstlänge für Name und Passwort | |
| S8 | `/internal` in jeder Schreibweise gesperrt; Name `portal-system` gesperrt | Keine Prüfung beim Umbenennen, weil sich Benutzernamen nicht ändern lassen |
| S9 | Warnung beim Start, wenn `CATERING_PASSWORT` fehlt | **Eingebautes Passwort bleibt**, sonst wären live womöglich alle ausgesperrt. Erst entfernen, wenn die Variable gesetzt ist |
| S10 | Uploads an den Kartengenerator höchstens 10 MB, auch im Python-Dienst | |
| Q1 bis Q6, Q8 bis Q17 | Mitteilungen gekürzt und Fehler im Log, Auslagen-Mitteilung mit erneutem Versuch, ehrliche Admin-Startseite, Glocke, Stammliste, Datum und Gästezahl in Anfragen, Überstunden-Eingaben, „Automatisch verteilen“ lässt Hand-Werte stehen, verständliche Catering-Meldungen, Logzeilen, Fehlermeldungen beim Löschen, Einladungen beim Löschen, Farben und Emojis | Q3 zeigt zusätzlich einen Hinweis, wenn Ankündigungen, Mitarbeiter oder Anfragen nicht geladen wurden |
| T1 bis T8 | Tests für Login-Sperre, CSRF, Rechte aller Admin-Routen (automatisch), Überstunden, Karten-Proxy, Pflichtwechsel in Programmen, Ankündigungen, Kartengenerator-Start | Ein Test fand einen echten Fehler: Verlauf von Überstunden und Ankündigungen in falscher Reihenfolge bei gleicher Sekunde, behoben |
| K1 bis K10 | Kommentare, README, Anleitungen, CLAUDE.md berichtigt | `#programme` nur im Kommentar berichtigt, nicht entfernt |
| V1 bis V7 | Gemeinsame Skripte `icons.js` und `shared.js`, eine Push-Funktion, ungenutzte Routen und 49 CSS-Klassen entfernt, `content-disposition` in `package.json`, Systemdateien aus Git | Kein gemeinsamer Rentman-Zugang und keine gemeinsame Sperrseite (wäre nicht ohne Verhaltensänderung gegangen) |
| V8 | Catering-Zutaten und -Rezepturen gestrichen; Tabellen und Daten bleiben | |
| Testdaten | Eigener Lieferant im Test heißt „Testlieferant“ | Der Beispielkatalog bleibt (Inhalt des Inhabers) |

### Offen und warum

- **S9 Catering-Passwort:** Erst entfernen, wenn `CATERING_PASSWORT` in Railway gesetzt ist.
- **Kleinere Funde der Branch-Review, zurückgestellt:** Auslagen-Mitteilung bei Teilerfolg mehrerer Auslagen in einem
  Lauf (selten), große Stammlisten-Entwürfe über 64 KB melden „nicht erreichbar“ (vorher still), Browser mit anderen
  Push-Diensten (z. B. Huawei) bekommen keine eigene Meldung, alte `/download`-Einträge bleiben bis zum Abmelden im
  Gerätespeicher, T8 läuft nur mit installierten Python-Paketen.
- **Railway:** Ob die echte Besucheradresse über `X-Forwarded-For` ankommt (z. B. falls zusätzlich Cloudflare davor
  steht), ist aus dem Repository nicht sichtbar.

### Empfehlungen

1. In Railway: Startpasswort ändern (falls noch aktiv), `CATERING_PASSWORT`, `COOKIE_SECURE=true`, `NODE_ENV=production` setzen.
2. Nach dem Veröffentlichen einmal mit dem Handy prüfen: Anmelden, Glocke einschalten, Dokument öffnen, Abmelden.
3. Danach das eingebaute Catering-Passwort entfernen (S9).
