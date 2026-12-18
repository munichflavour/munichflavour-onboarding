# Munich Flavour App

Die App von Munich Flavour zum Austausch von Dokumenten und Infos (Rezepte, Anleitungen, Geräte, Hygiene), dazu die Programme des Betriebs (Catering-Kalkulator, Kartengenerator, Anfragen, Buchhaltung). Mobil-optimiert, installierbar als PWA.

Frühere Version war eine Onboarding-App mit Checklisten und Unterschriften. Diese Funktion wurde entfernt; das Portal dient jetzt ausschließlich dem Dokumenten- und Infoaustausch. Inhaltliche Ausrichtung siehe [`docs/portal-inhalte.md`](docs/portal-inhalte.md).

## Voraussetzungen

- Node.js (v18 oder neuer)
- npm

## Installation

```bash
# 1. Abhängigkeiten installieren
npm install

# 2. Logo platzieren
# Lege die Datei logo.jpg in den Ordner ./assets/
cp /pfad/zu/deinem/logo.jpg ./assets/logo.jpg

# 3. Datenbank initialisieren (Admin-Account + Standardordner)
node seed.js

# 4. Server starten
node server.js
```

`seed.js` legt Standardordner und die Willkommens-Ankündigung nur in einer leeren Datenbank an und merkt sich
das (`settings.initial_content_seeded`). Was der Admin danach löscht, kommt auch bei einem erneuten Aufruf nicht wieder.

Der Server läuft danach auf **http://localhost:3000**

## Zugangsdaten (nach Seed)

Benutzername des Admins: `admin`. Das Startpasswort gibt `npm run seed` aus. Beim ersten Anmelden muss es geändert werden.
`seed.js` legt `admin` nur an, solange es noch gar kein Admin-Konto gibt.

**Eigene Admin-Konten:** Jede Person, die verwaltet, bekommt ein eigenes Konto (Mitarbeiter, **Neu**, Art des Zugangs
**Admin**). Umstellung vom gemeinsamen Konto `admin`:

1. Mit `admin` anmelden und unter **Mitarbeiter** für jede Person einen Zugang mit Art **Admin** anlegen.
2. Jede Person vergibt ihr Passwort über ihren Einladungslink.
3. Für den Inhaber (Entwickler-Admin) `PORTAL_ENTWICKLER` in Railway auf dessen Benutzernamen setzen (siehe unten),
   genau so geschrieben wie im Portal (zum Beispiel `vorname.nachname`, nicht nur den Vornamen).
4. Als Inhaber anmelden, bei den anderen Admins unter **Bearbeiten** die Programme festlegen und `admin` löschen. Das
   eigene Konto lässt sich nie löschen, so bleibt immer ein Admin übrig.

**Programme für Admins:** Der Inhaber legt je Admin fest, welche der fünf Programme er sieht (Anfragen,
Catering-Kalkulator, Kartengenerator, Buchhaltung, Finanzen). Bestehende Admins sehen alle, bis der Inhaber etwas
ändert; der Inhaber selbst sieht immer alles. Gesperrte Programme fehlen auf der Startseite, ihre Adressen antworten
„Kein Zugriff“, Hinweise und Mitteilungen daraus (Auslagen, Rechnungen, Anfragen) bekommt der Admin nicht mehr. Ohne
Buchhaltung kann er weiter Belege scannen wie ein Mitarbeiter. Buchhaltung und Finanzen sind dieselbe App und werden
im Portal getrennt (`modules/buchhaltung/proxy.js`, `finanzenOnly`). Dokumente, Mitarbeiter, Ankündigungen,
Eventabschlüsse und Codes verwalten alle Admins.

**Nur der Inhaber verwaltet Admin-Konten** (anlegen, Programme, Passwort zurücksetzen, löschen). Andere Admins sehen
Admin-Konten nur in der Liste und ändern nur den eigenen Namen. Gibt es noch kein Inhaber-Konto (Variable leer oder
Konto noch nicht angelegt), darf das jeder Admin, sonst ließe sich der Inhaber nie anlegen.

## Umgebungsvariablen (optional)

| Variable | Zweck |
|----------|-------|
| `SESSION_SECRET` | Secret für Session-Cookies. Wird bei Produktiveinsatz empfohlen; ohne gesetzte Variable erzeugt der Server beim ersten Start automatisch ein zufälliges Secret und speichert es in der Datenbank. |
| `COOKIE_SECURE=true` (oder `1`) | Nur setzen, wenn die App wirklich ausschließlich über **HTTPS** erreichbar ist (z.B. hinter einem Reverse Proxy mit TLS). Läuft die App per HTTP im lokalen Netz (Standardfall laut Installationsanleitung oben), **nicht** setzen, sonst funktioniert der Login nicht, weil der Browser das Session-Cookie verwirft. |
| `TRUST_PROXY=1` | Setzen, wenn die App hinter einem Reverse Proxy (nginx, Heroku, Render, …) mit HTTPS-Terminierung läuft, sonst erkennt Express HTTPS-Anfragen nicht korrekt und alle teilen sich die Anmeldesperre. Auf Railway (Variable `RAILWAY_ENVIRONMENT`) schaltet das Portal es selbst ein. |
| `ANFRAGEN_WEBHOOK_SECRET` | Geheimnis (JWS, HS256), mit dem Netlify die Website-Anfragen an `/api/anfragen/eingang` signiert. Pflicht für die Anfragen; ohne Wert antwortet der Eingang mit 503. Muss in Netlify identisch eingetragen sein. Einrichtung: [`docs/anfragen-einrichtung.md`](docs/anfragen-einrichtung.md). |
| `ANFRAGEN_FORM_NAME` | Name des Netlify-Formulars, dessen Anfragen angenommen werden (Standard `anfrage`). Andere Formulare werden ignoriert. |
| `ANFRAGEN_RUECKRUF_FORM_NAME` | Name des Netlify-Rückruf-Formulars (Standard `rueckruf`). Rückrufe erscheinen ebenfalls unter Anfragen. |
| `PORTAL_ENTWICKLER` | Benutzername des Inhaber-Kontos (mehrere mit Komma). Kein Geheimnis. Der Inhaber sieht immer alle Programme und verwaltet als Einziger Admin-Konten. Ohne Wert darf jeder Admin Admin-Konten verwalten. |

## Rentman-Ablösung

Der erste Versuch, Rentman im Portal nachzubauen („Projekte (Test)“, `/betrieb/`), ist entfernt. Rentman wird stattdessen
durch den eigenständigen **Eventplaner** abgelöst. Seine Tabellen `bt_*` und die Spalte `users.is_test` löscht das Portal
beim nächsten Start einmalig aus der Datenbank. `RENTMAN_WEB_URL` wird nicht mehr
gebraucht.

## Kartengenerator im Portal (Admins und freigegebene Mitarbeiter)

Der Kartengenerator (`tools/cocktailkarte`, Python) laeuft als **eigener Dienst** und ist ins Portal eingebunden: Im
Admin-Bereich oeffnet auf der **Startseite** unter **Programme** die Karte **Kartengenerator** die Seite `/karten/`. Mitarbeiter mit
Freigabe (Admin: Mitarbeiter bearbeiten, Abschnitt **Programme freigeben**) sehen auf ihrer Startseite im Bereich **Für dich freigeschaltete Programme** die Kachel **Kartengenerator**.
Das Portal prueft Anmeldung und Freigabe und reicht die Anfrage an den Kartengenerator weiter (Reverse Proxy, `server.js`).
Alle anderen werden abgewiesen. Der
Kartengenerator selbst akzeptiert im Webbetrieb nur Anfragen mit dem gemeinsamen Token (`KARTEN_TOKEN`) und hat keine
oeffentliche Adresse. Karten werden als PDF heruntergeladen (kein Ordnerdialog im Webbetrieb).
Im Portal erscheint die Seite in der Darstellung, die die Person gewählt hat (Hell oder Dunkel, Kopfleiste mit Logo, Name, Schalter **Darstellung** und Knopf **Start** über `/zurueck`). Das wird am
Pfad `/karten/` erkannt; im lokalen Betrieb (Mac/Windows) bleibt die Oberflaeche unveraendert.

**Einrichtung auf Railway** (das Portal bleibt unveraendert, nur Variablen kommen dazu):
1. Im Railway-Projekt **New > GitHub Repo** (dasselbe Repo, Branch `main`) = zweiter Dienst, Name z. B. `karten`.
2. Im neuen Dienst unter **Settings > Source > Add Root Directory**: `/tools/cocktailkarte` (dort liegt ein `Dockerfile`).
3. Im Dienst `karten` unter **Variables**: `RENTMAN_API` (Rentman-Token, am besten eigener Benutzer mit minimalen Rechten)
   und `KARTEN_TOKEN` (lange zufaellige Zeichenfolge).
4. Im Dienst `karten` ein **Volume** mit Mount Path `/data` anlegen (Stammliste, Schriften, Cache bleiben erhalten).
   Keine oeffentliche Domain erzeugen (**Generate Domain** nicht klicken).
5. Im **Portal-Dienst** unter **Variables**: `KARTEN_URL` = `http://karten.railway.internal:8765`
   (Name des Dienstes + `.railway.internal`) und `KARTEN_TOKEN` mit demselben Wert wie bei `karten`.
6. Danach im Portal **Karten** oeffnen und eine Karte testen.

Ohne `KARTEN_URL` zeigt `/karten/` nur den Hinweis "nicht eingerichtet"; das Portal laeuft normal weiter.
Lokal zum Testen: `KARTEN_LOKAL=1 node server.js` startet den Generator als Kindprozess (Python + PyMuPDF noetig).
Dazu optional: `KARTEN_PORT` (Standard 8765), `PYTHON` (Standard `python3`) und `KARTEN_DATEN` (Datenordner, Standard `db/karten`).

## Buchhaltung im Portal

Die Buchhaltungs-App (eigenes Repository `munichflavour/munichflavour-buchhaltung`, veroeffentlicht aus dem Branch `main`) laeuft als **eigener Railway-Dienst ohne oeffentliche
Adresse** und ist nur ueber das Portal unter `/buchhaltung/` erreichbar. Das Portal prueft die Anmeldung und reicht die Anfrage
weiter (Reverse Proxy, `modules/buchhaltung/proxy.js`, eingebunden in `server.js` vor den Body-Parsern, damit Uploads durchstreamen).
Dabei setzt es das gemeinsame Token sowie den Portal-Benutzernamen (kleingeschrieben) und den Anzeigenamen; vom Browser
mitgesendete `x-buchhaltung-*`-Kopfzeilen, Cookie, Origin, Referer und Authorization werden entfernt. Die Rolle schickt das Portal
in `x-buchhaltung-role` mit: `admin` für Admins mit Freigabe für Buchhaltung oder Finanzen, sonst `scanner`. Neue Admins
brauchen deshalb in der Buchhaltung keinen Eintrag mehr; `PORTAL_ADMIN_USERS` der App gilt nur noch, wenn die Kopfzeile fehlt
(älteres Portal), und kann nach dem Veröffentlichen beider Teile gelöscht werden.
- **Admins:** Karte **Buchhaltung** (Startseite, **Programme**) oeffnet `/buchhaltung/` (Monatsarbeit), Karte **Finanzen**
  oeffnet `/buchhaltung/finanzen` (Auswertung). Beides ist dieselbe App mit zwei Eingaengen; alle Pfade sind erlaubt.
  Die Schnellaktion **Belege scannen** oeffnet `/buchhaltung/scan`.
- **Mitarbeiter:** Kachel **Belege scannen** auf der Startseite oeffnet `/buchhaltung/scan` (dort Kamera oder Datei auswaehlen). Erlaubt sind nur die Scan-Seite
  (`/scan`, `/scan.js`, `/style.css`, `/amount.js`, `/theme.js`, `/auth/me`) und alles unter `/api/scanner/`. Wer `/buchhaltung/` selbst
  oeffnet, wird zur Scan-Seite umgeleitet; alles andere wird mit 403 abgewiesen.
- Aendernde Anfragen (POST, PUT, PATCH, DELETE) muessen von der eigenen Seite kommen (Origin, auch hinter dem TLS-Proxy ueber
  `X-Forwarded-Host`/`X-Forwarded-Proto`, oder `Sec-Fetch-Site: same-origin`).
- `/internal` (in jeder Schreibweise) ist fuer alle Besucher gesperrt; dort fragt nur das Portal selbst als Benutzer `portal-system`
  neue Auslagen ab. Ein Portal-Konto dieses Namens wird nie weitergereicht.
- Benutzernamen muessen fuer die App gueltig sein (Buchstaben, Ziffern, `.`, `_`, `-`, hoechstens 64 Zeichen). Gibt es zwei
  Benutzer, die sich nur in Gross-/Kleinschreibung unterscheiden, wird der nicht kleingeschriebene abgewiesen.

**Einrichtung auf Railway:**
1. Im Dienst der Buchhaltung: `PORTAL_TOKEN` (lange zufaellige Zeichenfolge), `BASE_PATH=/buchhaltung` und `PORT`
   ausdruecklich als Variable setzen, zum Beispiel `PORT=8080` (Railway setzt oft einen eigenen `PORT`, der den Wert aus dem
   Dockerfile der App ueberschreibt). Nach dem Start im Log der App pruefen, dass die Zeile `listening on 8080` erscheint.
   Keine oeffentliche Domain erzeugen (**Generate Domain** nicht klicken).
2. Im **Portal-Dienst** unter **Variables**: `BUCHHALTUNG_URL` = `http://buchhaltung.railway.internal:8080` (Name des Dienstes +
   `.railway.internal` und **derselbe** Port wie `PORT` der App, also die Zahl aus der Logzeile `listening on N`) und
   `BUCHHALTUNG_TOKEN` mit demselben Wert wie `PORTAL_TOKEN` der App.

Ohne `BUCHHALTUNG_URL` oder `BUCHHALTUNG_TOKEN` zeigt `/buchhaltung/` nur den Hinweis "nicht eingerichtet"; das Portal laeuft normal weiter.

**Kein eigenes Passwort mehr:** Buchhaltung, Finanzen, Anfragen und Catering-Kalkulator hatten früher ein zusätzliches
Passwort (`BUCHHALTUNG_PASSWORT`). Seit jede Person ein eigenes Konto hat und der Inhaber die Programme je Admin freigibt,
entscheidet allein die Anmeldung mit Freigabe. Die Variablen `BUCHHALTUNG_PASSWORT` und `CATERING_OHNE_PASSWORT` werden nicht
mehr gelesen und können im Portal-Dienst gelöscht werden.

## Catering-Kalkulator im Portal (Admins und freigegebene Mitarbeiter)

Der Catering-Kalkulator rechnet aus Gästezahl und Speisen eines Rentman-Projekts die Bestellmengen fuer Speisen im Glas und
erzeugt eine **Einkaufsliste** als PDF, nach Lieferanten aufgeteilt (ein Lieferant je Seite). Im Admin-Bereich oeffnet auf der **Startseite** unter **Programme** die Karte **Catering-Kalkulator** die
Seite `/catering/`. Wie beim Kartengenerator prueft das Portal Anmeldung und Freigabe (Seite und API serverseitig); Mitarbeiter
ohne Freigabe und nicht Angemeldete werden abgewiesen. Bedienung: [`docs/catering-kalkulator-anleitung.md`](docs/catering-kalkulator-anleitung.md),
Architektur und Entscheidungen: [`docs/catering-kalkulator-bestandsaufnahme.md`](docs/catering-kalkulator-bestandsaufnahme.md).

Ein eigenes Passwort hat der Kalkulator nicht mehr (Test `test/programme-ohne-passwort.test.js`).
- Die Rentman-Diagnose (Rohdaten eines Projekts, versteckte Seite `#/rentman`) gibt es nur fuer Admins.

**Unterschied zum Kartengenerator:** Der Kalkulator ist Node.js und laeuft **im Portal-Dienst selbst** (`modules/catering`). Es ist
kein zweiter Railway-Dienst und kein Proxy noetig. Seine Daten liegen in derselben SQLite-Datenbank wie das Portal
(`db/onboarding.db`), in eigenen Tabellen (`catering_*`, `rentman_cache`). Sie werden beim Start automatisch angelegt oder
erweitert (versionierte Migrationen); bestehende Tabellen und Daten werden nicht veraendert.
Einige Tabellen der gestrichenen Zutaten und Rezepturen werden nicht mehr benutzt, ihre Daten bleiben erhalten
(Liste in `modules/catering/schema.js`).

**Einrichtung auf Railway:**
1. **Datensicherung und Speicher pruefen:** Die Datenbank `db/` muss im Portal-Dienst auf einem **Volume** liegen (sonst gehen
   Portal- und Kalkulator-Daten bei jedem Deploy verloren). Vor dem ersten Deploy `db/onboarding.db` sichern.
2. Im **Portal-Dienst** unter **Variables**: `RENTMAN_API` = Rentman-Token (am besten ein eigener Rentman-Benutzer). Der Kalkulator
   liest nur. Die Anfragen (`/anfragen/`) nutzen denselben Token und legen Kunden, Orte und Projekte an, der Benutzer braucht
   deshalb Lese- und Schreibrechte, aber keine Löschrechte. Es ist derselbe Token wie beim Kartengenerator, aber die
   Variable muss im Portal-Dienst **zusaetzlich** gesetzt werden, die Dienste teilen keine Variablen.
   Auch die **Eventabschlüsse** nutzen ihn: Das Portal liest alle 15 Minuten bestätigte Projekte und die eingeplante Crew
   (nur lesen). Ohne `RENTMAN_API` bleibt der Eventabschluss leer.
   Die Übersicht **Verfügbarkeiten** liest mit demselben Token alle 5 Minuten die Anfragen (Verfügbarkeit und Planungsentwurf),
   nur lesen. Prüfen lässt sich die Verbindung als Inhaber unter Verfügbarkeiten › „Rentman-Verbindung prüfen“.
   `BUERO_TELEFON` wird nicht mehr gebraucht.
3. Im Portal **Kalkulator > Speisen > Salate (Kugler) anlegen** (einmalig), Werte pruefen, dann eine Testbestellung anlegen.

Ohne `RENTMAN_API` laeuft der Kalkulator weiter, zeigt aber nur einen Hinweis und manuell angelegte Bestellungen. Optional kann
`assets/logo-pdf.jpg` (kleines Logo) abgelegt werden, damit die PDFs klein bleiben; sonst wird `assets/logo.jpg` verwendet.

**Tests:** `npm test` (Portal: Sitzungen, Passwörter, Dokumente, Admin-Funktionen; Kalkulator: Rechenlogik, Rechte, Versionierung, Konflikte, PDF). Ausnahme: Der Abgleich mit echten Rentman-Daten ist
nicht automatisiert, er wurde manuell geprueft.

## Ankündigungen mit Anhängen

Beim Schreiben einer Ankündigung lassen sich Dateien hochladen (bis 10 Stück, je 50 MB) und vorhandene Dokumente aus dem Portal auswählen. Mitarbeiter sehen die Anhänge als Kacheln unter dem Text und öffnen sie in der Dokumentansicht, auch offline, wenn sie einmal geöffnet wurden. Hochgeladene Anhänge gehören nur zur Ankündigung und werden mit ihr gelöscht; verlinkte Dokumente bleiben unter Dokumente.

## Personalakte (Personal und Meine Unterlagen)

Je Mitarbeiter eine Akte mit Angaben (Beschäftigungsart, Eintritt, Anschrift, Telefon, Notfallkontakt, Größe, Notizen),
Stundenlohn mit Verlauf (gültig ab), Führerschein (ja/nein und Klassen) und Dokumenten
(Personalfragebogen, Hygienebelehrung, Immatrikulationsbescheinigung, Aufenthaltstitel, Sonstiges; früher hochgeladene Führerschein-Kopien bleiben sichtbar;
PDF oder Foto, je höchstens 50 MB). Code in `modules/personal/`.

- **Rechte:** Admins sehen die Personalakten (Team › Mitarbeiter: Spalte „Personalakte“ mit dem Stand der Akte, Suche, „Nur mit
  Hinweisen“; ein Tipp auf die Zeile öffnet die Akte `/personal.html#<id>`) nur mit ausdrücklicher Freigabe
  `personal`. Anders als bei den übrigen Programmen bekommt ein Admin ohne eigene Liste (alle Programme) Personal nicht
  automatisch; nur der Inhaber sieht es immer (ohne Inhaber-Konto jeder Admin). Mitarbeiter sehen unter **Meine Unterlagen** (`/unterlagen.html`) nur
  die eigene Akte ohne Notizen, laden selbst Dokumente hoch, ändern und löschen aber nichts. Bei jedem Upload bekommen
  Admins mit Freigabe Personal eine Push-Mitteilung.
- **Neu im Team:** Beim Anlegen eines Mitarbeiters ist die Angabe „Neu im Team“ oder „Schon länger dabei“ Pflicht.
  Konten von vor dem Start der Funktion gelten als „Schon länger dabei“.
- **Fristen und Hinweise** (`modules/personal/rules.js`):
  - Personalfragebogen fehlt: immer, für alle aktiven Mitarbeiter (nur Admins, Mitarbeiter bekommen keine Meldung).
  - Hygienebelehrung fehlt: nur bei neuen Mitarbeitern, sofort. Erneuern 2 Jahre nach dem Datum der Belehrung,
    30 Tage vorher „bald fällig“.
  - Immatrikulationsbescheinigung: für neue Werkstudenten sofort (auch beim späteren Wechsel zu Werkstudent),
    danach bis „gültig bis“, 14 Tage vorher „bald fällig“.
  - Lohn unter dem Mindestlohn (13,90 € ab 2026, 14,60 € ab 2027) und 60 Tage vor einer Erhöhung (nur Admins).
  - Mitarbeiter sehen ihre Punkte unter „Zu erledigen“, Admins mit Freigabe auf der Startseite als
    „N Personalakten offen“. Push-Erinnerungen laufen alle 6 Stunden, je Frist und Person nur einmal.
- **Ausgeschieden statt Löschen:** Mitarbeiter werden zuerst als ausgeschieden markiert (Datum nicht in der Zukunft).
  Sie können sich danach nicht mehr anmelden, die Akte bleibt erhalten, in den Listen stehen sie unter „Ehemalige“.
  Wieder aktivieren darf jeder Admin, endgültig löschen (samt Akte und Dateien) nur der Inhaber.
- **Ablage:** Dateien liegen getrennt von den Dokumenten in `db/uploads/personal/` mit zufälligen Namen und sind nur
  über die Personal-Routen abrufbar. Der Service Worker speichert diese Antworten nie offline.
- **Sicherung:** Die Akten liegen nur auf dem Railway-Volume (Datenbank und `db/uploads/personal/`). Im
  Railway-Dashboard beim Volume des Portal-Dienstes die Sicherung (Backups) einschalten, sonst gehen die Unterlagen
  bei einem Verlust des Volumes verloren.

## Stundenerfassung

Mitarbeiter tragen ihre Arbeitszeit unter „Meine Stunden“ ein; Admins sehen je Monat Summen und Auffälligkeiten, geben frei und
die App bucht Mehr- und Fehlstunden ins Überstundenkonto (Summen und PDF je Monat). Code in `modules/stunden/`.
- **Schalter:** `stunden_aktiv` (Standard aus) und Testkonten `stunden_test_users`, nur für den Inhaber. Bei ausgeschaltetem Schalter
  rechnet die Freigabe nur zur Probe und ändert das Überstundenkonto nicht.
- **Rechte:** Mitarbeiter sehen die Seite nur mit Schalter oder als Testkonto; Admins mit Freigabe Personal (ausgeschaltet nur der Inhaber).
- **Aufbewahrung:** Ein Mitarbeiter lässt sich erst 2 Jahre nach dem letzten Stundeneintrag löschen.

## Neu in der App

Mitarbeiter sehen auf der Startseite die Karte „Neu in der App“ mit bis zu drei Hinweisen, die sie noch nicht weggetippt
haben, und ganz unten den Verlauf „Was ist neu in der App“. Die Einträge stehen in `lib/neuigkeiten.js` (id, Datum, Titel,
Text, optional Link); neue Einträge bekommen die nächsthöhere id. Wer was gesehen hat, merkt sich `users.news_seen_id`.
Personen, die nach einem Eintrag angelegt wurden, bekommen ihn nicht als neu angezeigt.

## Mitarbeiter-Anleitung

Die Anleitung liegt im Repository unter `Anleitung Mitarbeiter/` (HTML und PDF). Beim Start legt das Portal das PDF als „Munich Flavour Anleitung.pdf“ unter Dokumente, „Anleitungen“ ab (`modules/anleitung.js`). Ändert sich das PDF, ersetzt der nächste Start die Datei im Portal, setzt das Datum neu (Markierung „Neu“), ohne Push-Mitteilung. Nur das erste Ablegen meldet sich per Push. Löscht ein Admin die Anleitung im Portal, kommt sie erst mit der nächsten Fassung wieder.

## Funktionen

### Mitarbeiter
- Login
- Dokumente durchsuchen (Ordnerstruktur) und per Volltextsuche finden (findet auch Ordner, zeigt den Ordnerpfad). Die Zurück-Taste am Handy geht einen Ordner zurück
- Dokumente direkt ansehen (Klick auf die Zeile öffnet das Dokument)
- Eigenen Überstunden-Stand einsehen (sofern vom Admin gepflegt)
- Push-Benachrichtigung bei neuen Dokumenten, Ankündigungen und bei Aktualisierung des Überstunden-Stands (als installierte PWA). Eine Mitteilung hat höchstens 200 Zeichen, der volle Text steht im Portal. Höchstens 5 Geräte je Person, beim Abmelden endet das Abo des Geräts

### Admin
- Ordnerstruktur anlegen, umbenennen, löschen (inkl. Unterordner)
- Dokumente hochladen (Klick oder Drag & Drop) mit Beschreibung, umbenennen, verschieben, löschen
- Eigenes Passwort ändern (Reiter **Mitarbeiter**, **Mein Passwort**). Solange noch das Startpasswort aus `seed.js` gilt, muss es beim Anmelden zuerst geändert werden (`/neues-passwort.html`)
- Bei Ankündigungen mit Bestätigung sehen, wer noch nicht bestätigt hat; in der Mitarbeiterliste, wann sich jemand zuletzt angemeldet hat
- Mitarbeiter und Admins anlegen (Art des Zugangs), bearbeiten (Name, bei Mitarbeitern Programme), löschen. Admins stehen oben in der Liste mit „Admin, alle Programme“, ohne Überstundenkonto; das eigene Konto ist mit „(du)“ markiert und hat weder Löschen noch Zurücksetzen (dafür **Mein Passwort**). Beim Anlegen entsteht ein **Einladungslink** (`/passwort.html#<token>`, 7 Tage gültig, nur einmal nutzbar), mit dem der Mitarbeiter sein Passwort selbst vergibt und gleich angemeldet ist. Der Admin kennt Passwörter nie.
- **Passwort zurücksetzen** (Bearbeiten, auch bei anderen Admins): Das bisherige Passwort gilt sofort nicht mehr, alle Sitzungen enden, es gibt einen neuen Link. Ein neuer Link macht den vorherigen ungültig. Gespeichert wird nur der SHA-256 des Tokens (Tabelle `invites`, Spalte `users.password_set`).
- Mitarbeiter ändern ihr Passwort selbst über das Menü oben rechts (Darstellung, "Passwort ändern").
- **Einmaliger Pflichtwechsel:** Alle Mitarbeiter, die es beim Einführen der Einladungslinks schon gab (`users.must_change_password`), müssen beim nächsten Login ein eigenes Passwort vergeben (`/neues-passwort.html`). Bis dahin sind nur `/api/me`, `/api/me/password`, `/api/me/theme` und Abmelden erreichbar; Programme leiten auf die Seite um. Neue Konten sind nicht betroffen.
- Überstunden-Stand je Mitarbeiter pflegen (Saldo mit Bemerkung; Mitarbeiter sehen die letzten 10 Änderungen, neueste oben)

### Darstellung (Hell und Dunkel)
- In der Kopfzeile (Symbol mit halbem Kreis) wählt jede Person Dunkel, Hell oder Automatisch (folgt der Einstellung am Gerät).
- Die Wahl gehört zum Konto und gilt auf allen Geräten, auch in Catering-Kalkulator, Kartengenerator und Buchhaltung.
- Neue Konten starten dunkel. Erzeugte PDFs (Karten, Dokumente) sehen in beiden Modi gleich aus.

### Sitzungen und Sicherheit
- Jede Anfrage prüft die Sitzung gegen die Datenbank: Wird ein Mitarbeiter gelöscht oder sein Passwort geändert, ist er sofort abgemeldet (auch in Buchhaltung, Kalkulator und Kartengenerator).
- Dokumente und Anhänge kommen online immer frisch vom Server, offline aus dem Speicher des Geräts. Beim Abmelden löscht das Portal die offline gespeicherten Dokumente und beendet die Mitteilungen auf dem Gerät. Beim Zurücksetzen eines Passworts enden auch alle Mitteilungs-Abos der Person.
- Hochgeladene Dateien werden beim Ansehen nie als Seite des Portals ausgeführt (Schutz bei HTML- oder SVG-Dateien). Dateinamen mit Umlauten und Gedankenstrichen bleiben erhalten; früher verstümmelte Namen werden beim Start einmalig repariert.
- Die Anmeldesperre nach 5 Fehlversuchen gilt je IP-Adresse, zusätzlich sperren 100 Fehlversuche je Stunde einen Benutzernamen (steht dann einmal im Log). Unbekannte Benutzernamen antworten genauso schnell wie bekannte. Hinter einem Proxy muss dafür `TRUST_PROXY=1` gesetzt sein, sonst teilen sich alle Benutzer eine Sperre. Auf Railway (Variable `RAILWAY_ENVIRONMENT`) schaltet das Portal es selbst ein.

## App auf iPhone installieren (iOS)

1. Safari öffnen und `http://[deine-IP]:3000` aufrufen
2. Teilen-Symbol antippen (Quadrat mit Pfeil nach oben)
3. „Zum Home-Bildschirm" wählen
4. „Hinzufügen" tippen

Neue Mitarbeiter brauchen das nicht selbst herauszufinden: Der Einladungslink führt nach dem Passwort auf `/einrichten.html` mit den Schritten für ihr Handy.

In der installierten App lädt Runterziehen ganz oben die Seite neu (eigener Ersatz für das Ziehen in Safari, `public/js/pull-refresh.js`).

## App auf Android installieren

1. Chrome öffnen und die App-URL aufrufen
2. Banner „App installieren" antippen **oder**
3. Menü (drei Punkte) → „App installieren" / „Zum Startbildschirm hinzufügen"

## Port ändern

```bash
PORT=8080 node server.js
```

## Projektstruktur

```
├── server.js              # Express-Server, Portal-Routen, Proxy zum Kartengenerator
├── seed.js                # Datenbank-Seed (erstes Admin-Konto, falls keins da ist, + Standardordner)
├── lib/                   # kleine Hilfen (z. B. dateiname.js)
├── modules/
│   ├── anleitung.js       # legt die Mitarbeiter-Anleitung unter Dokumente ab
│   ├── anfragen/          # Anfragen vom Website-Formular, Rentman-Projekte anlegen
│   ├── buchhaltung/       # Proxy und Auslagen-Mitteilung für die Buchhaltung
│   └── catering/          # Catering-Kalkulator (Server und Oberfläche in web/)
├── tools/cocktailkarte/   # Kartengenerator (Python, eigener Dienst)
├── test/                  # npm test (node:test, Playwright)
├── assets/                # Logo (logo.jpg hier ablegen)
├── Anleitung Mitarbeiter/ # Mitarbeiter-Anleitung (HTML und PDF)
├── downloads/             # Kartengenerator für Mac und Windows zum Herunterladen
├── db/                    # SQLite-Datenbank und Uploads (automatisch erstellt)
├── docs/                  # Anleitungen und Planung (Anfragen, Catering, Portal-Inhalte)
└── public/
    ├── login.html, passwort.html, neues-passwort.html
    ├── employee.html, admin.html, view.html (Dokumentansicht)
    ├── manifest.json, sw.js
    ├── css/style.css
    ├── vendor/            # eingecheckte Bibliotheken (pdf.js)
    └── js/                # je Seite ein Skript, dazu icons.js und shared.js (gemeinsam), theme.js und theme-menu.js (Darstellung)
```

`public/vendor/pdfjs/` ist eine Kopie aus dem Paket `pdfjs-dist` (Legacy-Fassung `node_modules/pdfjs-dist/legacy/build/pdf.min.mjs` und
`pdf.worker.min.mjs`). Das Paket steht nur deshalb in `package.json`: Nach einem Update von `pdfjs-dist` beide Dateien neu
nach `public/vendor/pdfjs/` kopieren und `STATIC_CACHE` in `public/sw.js` erhöhen.

Mehr zum Aufbau steht in `CLAUDE.md` (Abschnitt „Aufbau“).
