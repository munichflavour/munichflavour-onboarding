# Admin-Konten: Entwurf (kleine Änderung)

## Warum

Büro-Admin und Inhaber teilen sich heute das Konto `admin`. Jeder soll ein eigenes Konto haben: der Büro-Admin ein
Admin-Konto wie heute, der Inhaber ein Admin-Konto, das über `PORTAL_ENTWICKLER` zum Entwickler-Admin wird. Danach wird
`admin` gelöscht. Selbstregistrierung neuer Mitarbeiter ist ausdrücklich verschoben.

## Ziele

- „Neu“ unter Mitarbeiter legt wahlweise ein Mitarbeiter- oder ein Admin-Konto an, mit demselben Einladungslink.
- Admin-Konten stehen in derselben Liste (oben, mit Schild „Admin“), mit Name ändern, Passwort zurücksetzen und Löschen.
- Niemand löscht sich selbst oder setzt das eigene Passwort über die Liste zurück (dafür gibt es „Mein Passwort“).
- Das letzte Admin-Konto lässt sich nicht löschen.
- `seed.js` legt `admin`/`admin123` nur noch an, wenn es gar kein Admin-Konto gibt (sonst käme das gelöschte Konto mit
  bekanntem Passwort bei einem erneuten Aufruf zurück).

## Nicht-Ziele

- Keine eigene Rolle „Entwickler“: Entwickler bleibt ein Admin, dessen Benutzername in `PORTAL_ENTWICKLER` steht.
- Programme und Überstunden bleiben nur für Mitarbeiter (Admins dürfen ohnehin alles).
- Keine Selbstregistrierung.

## Ansätze

1. **Eine Liste, Rolle als Feld** (gewählt): `GET /api/admin/employees` liefert Mitarbeiter und Admins mit `role` und
   `self`. Wenig neuer Code, ein Ort für alle Konten.
2. Eigene Seite „Admins“: mehr Oberfläche für zwei Konten, kein Mehrwert.
3. Admins nur per Skript anlegen: der Büro-Admin könnte nichts selbst tun, und es braucht Zugriff auf den Server.

## Regeln

- `POST /api/admin/employees` nimmt `role` (`employee` Standard, `admin`), anderes ergibt 400.
- Zurücksetzen, Löschen und Name ändern gelten für Mitarbeiter und Admins; Programme und Überstunden weiter nur für
  Mitarbeiter (404 für Admins).
- Eigenes Konto: Zurücksetzen und Löschen ergeben 400 mit klarer Meldung.
- Letztes Admin-Konto: Löschen ergibt 400.
- Löschen räumt bei Admins dieselben Tabellen auf wie bei Mitarbeitern. Sitzungen des gelöschten Kontos enden sofort
  (`checkSessionUser` findet das Konto nicht mehr).
- Auf der Startseite zählt „Noch keine Mitarbeiter angelegt“ nur Mitarbeiter.

## Bekannte Folge

Rentman-Personen werden über den gleichen Namen auch Admin-Konten zugeordnet (bestehendes Verhalten). Hat der Büro-Admin
in Rentman denselben Namen, wird er dort als Person mit App-Konto erkannt.

## Erweiterung: Programme für Admins (vom Inhaber gewünscht)

- Der Inhaber (Entwickler-Admin) legt je Admin fest, welche der fünf Programme er sieht: Anfragen, Catering-Kalkulator,
  Kartengenerator, Buchhaltung, Finanzen. Die Bereiche unter „Verwalten“ bleiben für alle Admins offen.
- Nur der Inhaber verwaltet Admin-Konten (sonst könnte ein eingeschränkter Admin sich ein neues Konto anlegen oder das
  Passwort des Inhabers zurücksetzen). Ohne Inhaber-Konto darf es jeder Admin, damit die Umstellung möglich bleibt.
- Bestehende Admins behalten alles, bis der Inhaber einschränkt; der Inhaber selbst sieht immer alles.
- Geprüft auf dem Server bei jedem Aufruf, nicht nur über die Kacheln. Buchhaltung und Finanzen trennt der Proxy.
- Mitteilungen aus Anfragen und Auslagen gehen nur an Admins mit Freigabe. Ohne Buchhaltung bleibt das Scannen von
  Belegen wie bei Mitarbeitern.

## Umstellung nach dem Veröffentlichen (macht der Inhaber)

1. Mit `admin` anmelden, unter Mitarbeiter zwei Admin-Konten anlegen (Büro-Admin und Inhaber).
2. Beide vergeben ihr Passwort über ihren Link.
3. In Railway `PORTAL_ENTWICKLER` auf den Benutzernamen des Inhabers setzen, genau wie im Portal geschrieben.
   Nachtrag: Die Buchhaltung kannte Admins anfangs nur über ihre Liste `PORTAL_ADMIN_USERS`; nach dem Löschen von `admin`
   war sie für die neuen Konten gesperrt. Seitdem schickt das Portal die Rolle mit (`x-buchhaltung-role`), die Liste ist
   nur noch Rückfall.
4. Als Inhaber anmelden, beim Büro-Admin die Programme festlegen und `admin` löschen.

## Aufgaben

1. Server: Rolle beim Anlegen, Liste mit `role`/`self`, Zurücksetzen/Löschen für Admins mit Schutzregeln (Tests zuerst
   in `test/admin-konten.test.js`).
2. `seed.js`: `admin` nur ohne vorhandenes Admin-Konto (Test in `test/seed.test.js`).
3. Oberfläche: Auswahl Mitarbeiter/Admin im Fenster „Neu“, Admin-Zeilen, Bearbeiten ohne Programme für Admins, eigenes
   Konto ohne Löschen und Zurücksetzen; doppelte Funktionen in `admin.js` entfernen (behebt das Speichern, das am
   fehlenden Rentman-Feld abbrach). UI-Test in `test/mitarbeiter-liste-ui.test.js`.
4. Doku (README, CLAUDE.md), `STATIC_CACHE` erhöhen, volle Tests.
