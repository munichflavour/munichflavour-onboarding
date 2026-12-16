# Personalakte: Entwurf

Stand 16.12.2026. Gewünscht vom Inhaber, vor der Weiterarbeit am Eventplaner.

## Wofür

Für jeden Mitarbeiter liegt im Portal eine vollständige Akte: Angaben zur Person, Stundenlohn, Führerschein und
Dokumente wie Personalfragebogen, Hygienebelehrung und Immatrikulationsbescheinigung. Heute liegen diese Unterlagen
verstreut (Papier, Drive). Ziel: an einer Stelle sehen, wer was abgegeben hat, wer welchen Führerschein hat, was jemand
pro Stunde kostet und welche Frist bald abläuft. Die Lohnangaben sind später die Grundlage für die Personalplanung im
Eventplaner.

## Ziele

- Bereich „Personal“ für Admins mit Liste aller Mitarbeiter und einer Akte je Person.
- Mitarbeiter sehen ihre eigene Akte unter „Meine Unterlagen“ und laden fehlende Dokumente selbst hoch.
- Hinweise und Erinnerungen bei fehlenden Pflichtunterlagen und ablaufenden Fristen.
- Ausgeschiedene Mitarbeiter bleiben mit Akte erhalten (Aufbewahrungspflicht), statt gelöscht zu werden.

## Nicht-Ziele

- Keine Lohnabrechnung, keine Verbindung zur Buchhaltung oder zu den Lohnjournalen.
- Keine eigenen Felder für Steuer-ID, Sozialversicherungsnummer oder IBAN (stehen im Personalfragebogen-PDF).
- Kein Arbeitsvertrag als eigene Dokumentart (bei Bedarf unter „Sonstiges“).
- Keine Akte für Admin-Konten (nur Rolle `employee`). Keine Akte für Personen ohne Konto; wer die App nicht nutzt,
  bekommt trotzdem ein Konto (Einladung muss nicht verschickt werden).
- Keine Kopie nach Google Drive (Weg 2 verworfen).

## Was auf keinen Fall passieren darf

- Ein Admin ohne Freigabe „Personal“ oder ein anderer Mitarbeiter sieht Lohn, Angaben oder Dateien einer Person.
  Das gilt auch für Dateiaufrufe per direkter Adresse, für die allgemeine Suche und die Dokumentenliste.
- Eine Akte geht verloren, weil jemand einen Mitarbeiter löscht.
- Personaldateien landen im allgemeinen Bereich „Dokumente“ oder in dessen Upload-Ordner.

## Ansatz

Gewählt (vom Inhaber): **Weg 1**, alles im Portal, Dateien auf dem Railway-Volume, dazu schaltet der Inhaber die
automatische Sicherung des Volumes in Railway ein (Anleitung dazu in der README, Abschnitt Einrichtung).

Verworfen:
- Weg 2, jede Datei zusätzlich in einen geschützten Drive-Ordner: zweite Kopie außerhalb, aber eigene Drive-Anbindung
  mit Zugangsdaten nötig, deutlich mehr Arbeit und eine weitere Stelle mit Personaldaten.
- Eigenes Programm wie die Buchhaltung: Die Akte hängt eng an Konten, Freigaben und der Mitarbeiter-Startseite, die
  es alle schon im Portal gibt.

## Entscheidungen des Inhabers

1. **Sichtbarkeit (Variante A):** Neues Admin-Programm `personal` in `ADMIN_PROGRAMS` („Personal“). Der Inhaber sieht es
   immer, andere Admins nur mit Freigabe (wie `finanzen`). Bestehende Admins mit `admin_programs = NULL` (alle
   Programme) dürfen Personal **nicht** automatisch sehen: Personal wird nur über ausdrückliche Freigabe sichtbar
   (Sonderregel in `adminProgramsOf`, Test dafür).
2. **Mitarbeiter: lesen und hochladen.** Unter „Meine Unterlagen“ sieht jeder die eigene Akte, auch den Stundenlohn,
   und lädt Dokumente hoch. Ändern oder löschen kann er nichts. Bei jedem Upload bekommen Admins mit Freigabe Personal
   eine Push-Mitteilung (`sendPushToAdmins(…, 'personal')`).
3. **Pflichtdokumente:** Personalfragebogen für alle. Hygienebelehrung und Immatrikulationsbescheinigung nach den Regeln
   unten. Kein Arbeitsvertrag.
4. **Hygienebelehrung:**
   - Bestehende Mitarbeiter (vor dem Start angelegt oder als „Schon länger dabei“ angelegt): kein Hinweis, solange kein Datum eingetragen
     ist. Der Inhaber lädt ihre Belehrungen nach und trägt das Datum ein.
   - Neue Mitarbeiter (als „Neu im Team“ angelegt): müssen **sofort** erinnert werden. Solange keine Belehrung mit
     Datum in der Akte ist, steht bei ihnen unter „Zu erledigen“ „Hygienebelehrung machen und hochladen“, und sie
     bekommen bei der ersten Anmeldung bzw. sobald Push an ist eine Push-Mitteilung.
   - Sobald ein Datum eingetragen ist (bei allen): 2 Jahre danach ist die nächste Belehrung fällig. Die Person selbst
     wird erinnert (Push und „Zu erledigen“), die Admins mit Freigabe sehen den Hinweis in der Liste.
5. **Werkstudenten:** Neue Werkstudenten müssen zusätzlich die Immatrikulationsbescheinigung hochladen (Hinweis sofort,
   wie bei der Hygienebelehrung). Die Bescheinigung hat ein „gültig bis“ (Semesterende); läuft es ab, wird die Person
   erinnert, eine neue hochzuladen. Bestehende Werkstudenten: Hinweis erst, wenn ein Datum eingetragen und abgelaufen ist.
6. **Ausgeschieden statt Löschen:** siehe unten.

## Was gespeichert wird

Je Mitarbeiter (Rolle `employee`), alle Felder freiwillig außer wo genannt:

- **Person:** Geburtsdatum, Anschrift (Straße, PLZ, Ort), Telefon, E-Mail, Notfallkontakt (Name, Telefon), Eintritt,
  Austritt, Beschäftigungsart (Minijob, Werkstudent, Teilzeit, Vollzeit, Aushilfe), Kleidergröße, Notizen (nur Admins
  sehen Notizen, der Mitarbeiter nicht).
- **Lohn:** Einträge „Stundenlohn ab Datum“. Gültig ist der Eintrag mit dem jüngsten Datum bis heute; künftige Einträge
  sind erlaubt (gelten ab ihrem Datum). Verlauf bleibt. Liegt der gültige Lohn unter dem Mindestlohn, Hinweis in Akte
  und Liste. Mindestlohn als Tabelle im Code: 13,90 € ab 01.01.2026, 14,60 € ab 01.01.2027.
- **Führerschein:** Klassen (Mehrfachauswahl: B, BE, C1, C1E, C, CE, Sonstige als Text), gültig bis, zuletzt geprüft am.
  Prüfung fällig 6 Monate nach „zuletzt geprüft“: Hinweis an Admins mit Freigabe (Liste und Push), nicht an den
  Mitarbeiter. Nur wer Klassen eingetragen hat, bekommt Prüf-Erinnerungen.
- **Dokumente:** Art (Personalfragebogen, Hygienebelehrung, Immatrikulationsbescheinigung, Führerschein,
  Aufenthaltstitel, Sonstiges), Datei (PDF oder Bild, wie beim Belege-Upload, bis 50 MB), Datum (bei der
  Hygienebelehrung: Datum der Belehrung), „gültig bis“ (bei Immatrikulation, Führerschein, Aufenthaltstitel),
  Bezeichnung (frei, bei Sonstiges Pflicht), hochgeladen von und am. Mehrere Dokumente je Art erlaubt; maßgeblich für
  Fristen ist das jüngste.
- **Status:** aktiv oder ausgeschieden (mit Datum).

Vom Mitarbeiter hochgeladene Dokumente sind „neu“, bis ein Admin sie in der Akte ansieht oder bestätigt; das Datum
(Belehrungsdatum, gültig bis) gibt der Mitarbeiter beim Hochladen an, der Admin kann es korrigieren.

## Fristen und Hinweise (Regeln)

Wer „neu“ ist, entscheidet der Admin beim Anlegen (Entscheidung des Inhabers): Pflichtauswahl „Neu im Team“ oder
„Schon länger dabei“ im Formular „Mitarbeiter anlegen“ (Spalte `is_new`). Konten von vor dem Start der Funktion gelten
als „Schon länger dabei“. In der Akte kann ein Admin mit Freigabe Personal die Angabe nachträglich ändern.

| Regel | Wann | Wer wird erinnert |
|---|---|---|
| Personalfragebogen fehlt | immer, alle aktiven | Mitarbeiter (Zu erledigen), Admins (Liste) |
| Hygienebelehrung fehlt | nur neue, sofort | Mitarbeiter (Zu erledigen, Push einmal), Admins (Liste) |
| Hygienebelehrung fällig | 2 Jahre nach dem Datum, 30 Tage vorher als „bald fällig“ | Mitarbeiter (Zu erledigen, Push), Admins (Liste) |
| Immatrikulation fehlt | neue Werkstudenten, sofort | Mitarbeiter, Admins |
| Immatrikulation abgelaufen | „gültig bis“ vorbei, 14 Tage vorher bald fällig | Mitarbeiter, Admins |
| Führerschein läuft ab | „gültig bis“, 30 Tage vorher | Admins (Liste, Push) |
| Führerscheinprüfung fällig | 6 Monate nach „zuletzt geprüft“ | Admins (Liste, Push) |
| Lohn unter Mindestlohn | gültiger Lohn < Mindestlohn am Tag | Admins (Liste) |

Weitere Regeln (Entscheidungen des Bauplans):
- Als Führerscheinprüfung zählt nur das Datum „zuletzt geprüft“, das ein Admin einträgt. Ein vom Mitarbeiter
  hochgeladenes Führerscheinfoto setzt die Prüffrist nicht zurück und ändert die Felder im Teil Führerschein nicht;
  der Admin sieht es als neues Dokument und trägt danach die Prüfung ein. „Gültig bis“ des Führerscheins steht nur im
  Teil Führerschein.
- Die Regeln zur Immatrikulation gelten nur, solange die Beschäftigungsart Werkstudent ist. Wechselt jemand später zu
  Werkstudent, gilt er für die Immatrikulation als neu (Hinweis sofort).

Push-Erinnerungen laufen wie beim Eventabschluss in einem Hintergrundlauf (alle paar Stunden genügt) und gehen je
Frist und Person nur einmal raus (gespeichert, damit Neustarts keine doppelten Pushes auslösen). Ein neues Dokument
setzt die Frist neu. Ausgeschiedene bekommen keine Hinweise und tauchen nicht in den Zählern auf.

Admin-Startseite: neuer Punkt „N Personalunterlagen offen“ (nur für Admins mit Freigabe Personal), führt zur Liste.

## Ausgeschieden statt Löschen

Entscheidungen des Bauplans (vom Inhaber nachzuprüfen):
- „Ausgeschieden“ setzen und „Wieder aktivieren“ darf jeder Admin, wie heute das Löschen. Die Mitarbeiterliste zeigt
  Ehemalige getrennt mit Name und Austrittsdatum, ohne Akte. Die Akte sehen nur Admins mit Freigabe Personal.
- Beim Ausscheiden wird die Rentman-Verknüpfung (`rentman_crew_id`) gelöst, und Ausgeschiedene nimmt die automatische
  Zuordnung per Namen nicht mehr (Änderung in `modules/eventabschluss/sync.js`). Ist die Person in Rentman noch für
  kommende Events eingeplant, erscheint sie dadurch wieder als „ohne App-Konto“, das ist als Warnung gewollt.

- Für Mitarbeiter ersetzt „Ausgeschieden“ das Löschen in der Mitarbeiterverwaltung: Datum eintragen, Konto gesperrt
  (Anmeldung nicht mehr möglich, laufende Sitzungen enden, Push-Abos gelöscht, keine Einteilung als „ohne App-Konto“ mehr
  offen). Akte, Lohnverlauf und Dateien bleiben. „Wieder aktivieren“ ist möglich.
- Ausgeschiedene stehen in der Personal-Liste getrennt unter „Ehemalige“.
- Endgültig löschen (Konto, Akte, Dateien) kann nur der Inhaber, und erst bei Ausgeschiedenen. Die App zeigt dazu,
  seit wann die Person ausgeschieden ist; die Aufbewahrungsfrist prüft der Inhaber selbst (keine automatische Löschung).
- Admin-Konten werden weiter wie bisher gelöscht.

## Sicherheit

- Eigene Tabellen und eigener Upload-Ordner `db/uploads/personal/` (nicht `uploadsDir`), Dateinamen zufällig.
- Abruf nur über eigene Routen: Admin mit Freigabe Personal oder der Mitarbeiter selbst für die eigene Akte.
  Ausgabe wie `sendInline` (nosniff, Sandbox außer PDF), dazu `Cache-Control: no-store`, damit der Service Worker und
  der Browser nichts zwischenspeichern.
- Die allgemeine Suche, Dokumentenliste und „Neu“-Markierung kennen diese Dateien nicht.
- Jede Änderung an Lohn und Akte wird mit Person und Zeit protokolliert (Verlauf in der Akte sichtbar für Admins mit
  Freigabe).

## Oberfläche

Admin: Team › „Personal“ als eigene Unterseite (wie Mitarbeiter, Codes), nur mit Freigabe sichtbar. Liste mit Name,
Beschäftigungsart, Stundenlohn, Führerscheinklassen und Statusschild (fehlt, bald fällig, erledigt), Suche und Filter
nach Hinweis. Akte als Seite mit den Teilen Person, Lohn, Führerschein, Dokumente, Verlauf. Gestaltung nach
`DESIGN.md` Teil B, Statusfarben wie definiert, hell und dunkel, 390 px und Desktop.

Mitarbeiter: Kachel „Meine Unterlagen“ im Band der Startseite; offene Pflichtunterlagen zusätzlich unter
„Zu erledigen“ (zählen in „N Dinge warten auf dich“). Seite zeigt eigene Angaben (ohne Notizen), Lohn, Führerschein,
Dokumente mit Status und „Dokument hochladen“ (Art wählen, Foto oder Datei, Datum).

## Doku

`Anleitung Mitarbeiter/` bekommt einen Abschnitt „Meine Unterlagen“ (Text, Screenshot, Inhaltsverzeichnis, neue PDF).
README und CLAUDE.md beschreiben Personal, Rechte, Fristen und die Volume-Sicherung in Railway. `STATIC_CACHE` erhöhen.

## Dem Bauenden überlassen

Tabellen- und Routennamen, Aufteilung in ein Modul (Vorschlag `modules/personal/`), genaue Texte der Hinweise,
Intervall des Hintergrundlaufs, Darstellung des Verlaufs.
