# Munich Flavour Apps: Designsprache

Gilt für das Portal (dieses Repository: Portal, Catering-Kalkulator, Anfragen, Kartengenerator) und die
Buchhaltung (`munichflavour/munichflavour-buchhaltung`). Teil A beschreibt den Ist-Zustand (Stand Dezember 2026,
erfasst aus dem Code und aus `design-review/vorher/`). Teil B beschreibt das Zielbild.

Quellen: `public/css/style.css`, Stile in `public/admin.html`, `public/employee.html`, `public/view.html`,
`public/js/theme-menu.js`, `modules/catering/web/catering.css` plus Inline-Stile in den Catering-Skripten,
`modules/anfragen/web/anfragen.css`, `tools/cocktailkarte/ui/index.html` (eigenes System),
Buchhaltung `public/style.css`. Werte gelesen, nicht geschätzt.

---

# Teil A: Ist-Zustand

## 1. Visual Theme

Nüchtern, dunkel, systemnah, werkzeughaft. Die Apps sehen aus wie eine saubere iOS-Einstellungsseite in Schwarz:
Systemschrift, abgerundete Karten (14 px), graue Flächen in zwei Stufen, Apple-Systemfarben für Rot, Grün und Orange.
Funktional und ruhig, aber ohne Bezug zur Marke: Nichts erinnert an die Website (große Archivo-Typografie in
Großbuchstaben, Space-Mono-Beschriftungen, Gold als Akzent, schräge Bänder). Das Logo ist das einzige Markenelement.

## 2. Farben

### Portal (`public/css/style.css`), auch genutzt von Catering, Anfragen und Passwortseiten

| Token | Dunkel (Standard) | Hell | Rolle |
|---|---|---|---|
| `--bg` | `#000000` | `#f4f4f5` | Seitengrund |
| `--surface` | `#161616` | `#ffffff` | Karten, Eingabefelder |
| `--surface-2` | `#1f1f1f` | `#ececef` | Hover, zweite Ebene |
| `--border` | `rgba(255,255,255,.10)` | `rgba(0,0,0,.12)` | Linien |
| `--border-strong` | `rgba(255,255,255,.40)` | `rgba(0,0,0,.30)` | Umriss-Knöpfe |
| `--text` | `#ffffff` | `#111111` | Text |
| `--text-secondary` | `rgba(255,255,255,.55)` | `rgba(0,0,0,.62)` | Nebentext |
| `--text-tertiary` | `rgba(255,255,255,.35)` | `rgba(0,0,0,.45)` | Hinweise |
| `--white` / `--black` | Vorder-/Hintergrund, tauschen im hellen Modus | | Hauptknopf |
| `--danger` / `--danger-text` | `#ff453a` / `#ff6b61` | `#d70015` / `#c4271d` | Fehler |
| `--green` / `--success-text` | `#30d158` | `#1e8a3c` / `#1e7a36` | Erfolg |
| `--attention` / `--attention-border` | `#ff9f0a` | `#b35900` | Offene Punkte |
| `--warn-bg` / `--warn-text` | `rgba(255,159,10,.16)` / `#ffc861` | `#fff1cc` / `#7a5a00` | Warnhinweis |
| `--accent` | `#ffffff` | `#111111` | ungenutzt als Farbe, gleich Text |
| Alias-Tokens | `--gray-light`, `--gray-mid`, `--gray-dark` zeigen auf surface/border/text-secondary | | Altlast |

### Buchhaltung (`public/style.css`)
Eigene Kopie derselben Werte, mit kleinen Abweichungen: `--border-strong` `.22` statt `.40`,
`--text-tertiary` `.50` statt `.35`, `--warn-text` `#ffb340` statt `#ffc861`, eigene Tokens `--on-text`,
`--link-border`, `--warn-line`, `--touch`, dazu Finanzfarben `--fin-*`.

### Kartengenerator (`tools/cocktailkarte/ui/index.html`)
Völlig eigene, warme Palette: `--ink #232220`, `--muted #6f6b64`, `--line #dedbd4`, `--soft #f4f2ee`,
dunkel `--bg #171614`. Eigene Benennung (`--pf`, `--pb`, `--soft2` …).

### Feste Farbwerte außerhalb der Tokens
`.btn-danger:hover #d9342b`, `.alert-error rgba(255,69,58,…)`, Schattenfarben, im Kartengenerator rund 20 Literale,
51 `style="…"` in den Catering-Skripten (meist Abstände, teils Farben über Variablen).

## 3. Typografie

**Familie:** Systemschrift (`-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial`), Monospace nur für
Codes (`ui-monospace`). Kartengenerator lädt die Pinselschrift `Pinsel` für die Vorschau.
**Skala:** ad hoc, keine Stufen-Tokens. Gefundene Größen (Portal und Buchhaltung zusammen):
10, 11, 12, 13, 14, 15, 16, 17, 18, 20, 22, 24, 26, 30, 44, 46 px. Häufigste: 14 und 13 px.
**Gewichte:** 600 (häufigste), 700, vereinzelt 400 und 500.

| Rolle | Größe | Gewicht |
|---|---|---|
| Kopfzeilen-Titel `header h1` | 17 px | 700 |
| Kopfzeilen-Untertitel | 12 px | 400, Nebentext |
| Kartenüberschrift `.card-header h2` | 18 px | 600 |
| Abschnittstitel `.section-title` | 13 px | 700 |
| Fließtext | 15 bis 16 px | 400, Zeilenhöhe 1,5 |
| Knopf | 15 px (klein 13 px) | 600 |
| Beschriftung, Meta | 12 bis 13 px | 400 bis 600 |

Größte Schrift auf den Hauptseiten ist 26 px (Admin). Es gibt keine große, kräftige Überschrift.

## 4. Komponenten

| Komponente | Ebene | Zweck | Varianten |
|---|---|---|---|
| Kopfzeile `header` | Pattern | Logo, Titel, Untertitel, Darstellung, Zum Portal/Abmelden, klebt oben | Portal, Programme (mit Zurück-Pfeil) |
| Knopf `.btn` | Primitiv | Aktionen, Radius 14 px, min. 48 px hoch | primary (gefüllt), secondary (Umriss), danger, sm (36 px), full |
| Kopfzeilen-Knopf `.logout-btn` | Primitiv | Umriss-Knopf in der Kopfzeile | mit Symbol |
| Karte `.card` | Komponente | Fläche mit Rand, Radius 14 px, Innenabstand 20 px | mit `.card-header` |
| Reiter `.tabs` / `.tab-btn` | Komponente | Segment-Schalter in grauer Wanne | aktiv: gefüllt |
| Eingabefeld | Primitiv | Radius 10 px, Rand 1,5 px | Fokus: Rand in Textfarbe |
| Hinweis `.alert` | Komponente | Fehlermeldung | nur error im Portal, warn in Buchhaltung |
| Listenzeile `.employee-row` u. ä. | Komponente | Zeilen mit Trennlinie | Hover |
| Kachel (Admin/Mitarbeiter-Start) | Komponente | Programme, Schnellaktionen | mit Schloss `.prog-lock` |
| Darstellungs-Menü | Pattern | Dunkel/Hell/Automatisch | Popover mit Schatten |
| Badges, Zähler, Punkt an der Glocke | Primitiv | Status | Orange `--attention` |
| Tabellen | Komponente | Buchhaltung (Belege, Abgleich, Finanzen), Catering | ohne gemeinsamen Stil |

## 5. Layout

- **Raster:** einspaltig, `main` 800 px breit; ab 1100 px 1180 px, ab 1700 px 1440 px, dort zweispaltig
  (Admin-Start, Ankündigungen, Codes, Mitarbeiter-Start).
- **Basiseinheit:** keine feste. Abstände wechseln zwischen 2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24, 28, 32 px.
  Am häufigsten 8, 10, 12 px (Lücken) und 12 bis 20 px (Innenabstand).
- **Radien:** `--radius 14px`, `--radius-sm 10px`, dazu frei 3, 4, 6, 8, 11, 12, 16, 28 px, 50 %, 999 px.

## 6. Tiefe

Flach. Ebenen über Flächenfarbe (`--bg` → `--surface` → `--surface-2`) und 1-px-Linien.
Schatten nur für schwebende Elemente: `--shadow-pop 0 12px 32px rgba(0,0,0,.25)` (Menüs),
`--shadow-page` (Dokumentansicht), in der Buchhaltung `0 8px 30px rgba(0,0,0,.25)`.

## 7. Auffälligkeiten (Kurzfassung, Details in `DESIGN-REVIEW.md`)

- Zwei Kopien desselben Token-Satzes (Portal, Buchhaltung) mit leichten Abweichungen, dazu ein drittes System
  im Kartengenerator.
- Keine Schrift- und Abstandsstufen, viele Einzelwerte.
- Keine Markenschrift, kein Markenakzent; Systemfarben von Apple statt Markenfarben.
- Alias-Tokens (`--gray-*`, `--accent`) ohne eigene Bedeutung.

## 8. Responsive

Mobil zuerst, Klickflächen 48 px (`--min-touch`), Umbruch der Kopfzeile auf Symbole bei schmalen Bildschirmen,
breite Layouts ab 1100 und 1700 px.

## 9. Hinweise für Agenten (Ist)

- Farben nur über Variablen aus `public/css/style.css` (Portal) bzw. `public/style.css` (Buchhaltung).
- `--white`/`--black` bedeuten Vorder- und Hintergrund und tauschen im hellen Modus.
- Jede Seite lädt `theme.js` vor dem Stylesheet; Hell und Dunkel müssen immer beide funktionieren.
- Klickflächen mindestens 48 px.

---

# Teil B: Zielbild „Bar-Karte“ (Vorschlag, wartet auf Freigabe)

## 1. Leitidee

**Kräftig, aufgeräumt, gastfreundlich.** Die Apps sprechen dieselbe Sprache wie die Website, nur leiser:
Die Website verkauft, die Apps arbeiten. Deshalb übernehmen wir die Markenzeichen (Archivo in Versalien,
Space-Mono-Beschriftungen, Schwarz-Weiß mit Gold, fast eckige Formen, viel Luft) und lassen die lauten Effekte
(schräge Laufbänder, Videos, riesige Zahlen über die ganze Breite) weg. Mutig ist genau ein Element pro Seite:
der große Seitentitel. Alles darum ist ruhig und diszipliniert.

| Bleibt | Wird weiterentwickelt | Fällt weg (Grund) |
|---|---|---|
| Hell und Dunkel, Dunkel als Standard | Schwarz `#000` → Markenschwarz `#0d0d0d`, Grautöne leicht warm wie die Website | Apple-Systemfarben (kein Markenbezug) |
| Logo, Aufbau der Kopfzeile, „Zum Portal“ rechts | Systemschrift → Archivo, Space Mono für Beschriftungen | Segment-Wanne als Reiter (wirkt wie iOS, aktiver Reiter schlecht sichtbar) |
| 48 px Klickflächen, mobil zuerst | Radius 14 px → 4 px (Website ist eckig) | Orange als Dauersignal (laut, ohne Markenbezug) |
| Seitenaufbau und Reihenfolge der Inhalte | Abstände auf ein 4-px-Raster mit festen Stufen | Karte in Karte in Karte (unruhig) |

## 2. Farben

Schwarz-Weiß als Basis. **Gold `#f3bc66` ist der einzige Akzent** und hat genau zwei Aufgaben:
„braucht deine Aufmerksamkeit“ (Markierung, Punkt, Zähler, Fortschritt) und der eine Hauptschritt einer Seite
(z. B. „Belege prüfen“ als nächster Schritt, „Gelesen und verstanden“). Text wird nie gold auf Weiß (1,7 : 1),
sondern Gold ist immer Fläche mit schwarzem Text (11,3 : 1) oder im Dunkeln Textfarbe auf Schwarz (11,3 : 1).

| Token | Dunkel (Standard) | Hell | Rolle | Kontrast (schlechtester Grund) |
|---|---|---|---|---|
| `--bg` | `#0d0d0d` | `#f2f1ee` | Seitengrund (Website: Ink / Paper) | |
| `--surface` | `#161615` | `#ffffff` | Karten, Felder | |
| `--surface-2` | `#21201e` | `#e6e4df` | Hover, zweite Ebene | |
| `--text` | `#ffffff` | `#0d0d0d` | Text | 17 : 1 |
| `--text-2` | `#cfcac2` | `#555452` | Nebentext (Website-Grautöne) | 10,0 / 5,9 |
| `--text-3` | `#9c978e` | `#605e5a` | Hinweise, Daten | 5,6 / 5,1 |
| `--line` | `rgba(255,255,255,.14)` | `rgba(13,13,13,.12)` | Trennlinien (Deko) | |
| `--line-strong` | `#7a766f` | `#7d7b76` | Feldränder, Umriss-Knöpfe | 3,6 / 3,3 |
| `--ink` / `--paper` | Vordergrund / Hintergrund, tauschen im Hellen (ersetzt `--white`/`--black`) | | Hauptknopf | |
| `--accent` | `#f3bc66` | `#f3bc66` (nur als Fläche) | Gold | 11,3 auf Ink |
| `--on-accent` | `#0d0d0d` | `#0d0d0d` | Text auf Gold | 11,3 |
| `--accent-text` | `#f3bc66` | `#8a5a14` | Gold als Text | 9,5 / 4,7 |
| `--accent-soft` | `rgba(243,188,102,.12)` | `#fbeed6` | Hinterlegung offener Punkte | |
| `--danger` | `#ff6b5e` | `#c4271d` | Fehler, Löschen | 5,8 / 4,5 |
| `--ok` | `#5fd38a` | `#1b7a3a` | erledigt, Plus | 8,7 / 4,3 auf surface-2, 5,4 auf weiß |

Diagramme (Finanzen): Graustufen plus Gold für den hervorgehobenen Wert; Kategorien über Helligkeit und Muster
statt bunter Systemfarben. Umsatz Ink, Kosten Grau, Ergebnis Gold.

Bisherige Namen (`--white`, `--black`, `--gray-*`, `--attention`, `--green` …) bleiben als Verweise auf die neuen
Tokens bestehen, damit kein Skript bricht.

## 3. Typografie

- **Archivo** (variabel, 400 bis 900): Hausschrift für alles. Titel in 900, Versalien, enge Laufweite wie auf
  der Website. Fließtext 400, Knöpfe und Hervorhebungen 700.
- **Space Mono** (400, 700): Beschriftungen von Feldern und Abschnitten, Datum, Nummern, Status. Gesperrt,
  12 bis 13 px. Wie auf der Website.
- **Instrument Serif** kursiv: genau ein Einsatz, die Begrüßung auf Login und Startseiten („Servus, Lena.“).
- Zahlen in Tabellen und Beträgen mit `font-variant-numeric: tabular-nums`, rechtsbündig.
- Schriften liegen **selbst gehostet** als woff2 im Repository (`public/fonts/`, Lizenz SIL OFL, gleiche Dateien
  wie bei Google Fonts). Keine neue Bibliothek, kein externer Abruf.

Skala (Basis 16 px, Verhältnis 1,25):

| Token | px | Rolle | Zeilenhöhe | Laufweite |
|---|---|---|---|---|
| `--fs-xs` | 12 | Space-Mono-Beschriftung, Datum | 1,4 | +0,08 em |
| `--fs-sm` | 14 | Nebentext, kleine Knöpfe | 1,45 | 0 |
| `--fs-base` | 16 | Fließtext, Felder, Knöpfe | 1,5 | 0 |
| `--fs-md` | 20 | Kartentitel, Listentitel | 1,3 | −0,005 em |
| `--fs-lg` | 25 | Abschnittstitel (Archivo 800, Versalien) | 1,15 | −0,01 em |
| `--fs-xl` | 32 | Seitentitel mobil, große Kennzahlen | 1,05 | −0,015 em |
| `--fs-display` | `clamp(32px, 4.5vw, 56px)` | Seitentitel (Archivo 900, Versalien) | 0,95 | −0,02 em |

## 4. Abstände, Raster, Formen

- 4-px-Raster, Stufen `--sp-1` 4, `--sp-2` 8, `--sp-3` 12, `--sp-4` 16, `--sp-5` 24, `--sp-6` 32, `--sp-7` 48,
  `--sp-8` 64, `--sp-9` 96.
- Mehr Luft: Abstand zwischen Abschnitten 48 px (mobil 32), Karten-Innenabstand 24 px (mobil 16).
- Breiten bleiben (800 / 1180 / 1440 px). Inhalt linksbündig, nicht zentriert (außer Login).
- Radius: `--radius 4px` für Knöpfe, Felder, Karten; `--radius-pill 999px` nur für Abzeichen und Chips;
  Logo und Avatar rund.
- Tiefe: flach. Karten nur mit 1-px-Linie, keine Schatten. Schatten nur für schwebende Menüs.

## 5. Komponenten

```
Kopfzeile (Desktop)
[Logo] MUNICH FLAVOUR (Space Mono, gesperrt) / Bereich          [Darstellung] [Glocke] [ZUM PORTAL ->]
─────────────────────────────────────────────────────────────────────────────────────────────────────
Kopfzeile (Handy): [Logo] Bereich                                              [◐] [Glocke] [Pfeil]

Seitenkopf
  Servus, Lena.            (Instrument Serif kursiv, nur Startseiten)
  ADMIN-START              (Archivo 900, Versalien, 56 px)
  Mo., 7.12.2026  ·  3 offene Punkte   (Space Mono)

Reiter:  START   DOKUMENTE   MITARBEITER   ANKÜNDIGUNGEN   CODES
         ━━━━━
```

| Komponente | Gestaltung |
|---|---|
| Knopf primär | Fläche `--ink`, Text `--paper`, Archivo 700, Versalien, Laufweite +0,02 em, 48 px hoch, Radius 4 |
| Knopf Akzent | Fläche Gold, Text Ink; höchstens einer pro Ansicht |
| Knopf sekundär | 2 px Rand `--line-strong`, Text `--text`; Hover: Fläche `--surface-2` |
| Knopf Gefahr | Text und Rand `--danger`, gefüllt erst in Bestätigungen |
| Knopf klein | 40 px hoch (mobil 44), 14 px |
| Fokus | 2 px Ring in `--text` mit 2 px Abstand, überall sichtbar |
| Feld | Fläche `--surface`, 1,5 px Rand `--line-strong`, Fokus Rand `--text`; Label darüber in Space Mono |
| Karte | Fläche `--surface`, 1 px Linie `--line`, Radius 4, Innenabstand 24; kein Kasten im Kasten, innen nur Linien |
| Offener Punkt | Karte mit 4 px Goldleiste links und Gold-Symbol, Text in normaler Textfarbe |
| Reiter | Text Archivo 700 Versalien, aktiver Reiter mit 3 px Unterstreichung in Textfarbe; mobil waagerecht scrollbar |
| Listenzeile | Titel 16/700, darunter Meta in Space Mono 12, Trennlinie, Pfeil rechts |
| Tabelle | Kopf in Space Mono 12 Versalien, Zeilen 1 px Linie, Beträge rechtsbündig mit tabellarischen Ziffern, keine Zebrastreifen |
| Abzeichen | Pille, Space Mono 11 bis 12 px; „Neu“ in Gold mit Ink |
| Hinweis | Fläche `--accent-soft` bzw. Fehler-Fläche, 4 px Leiste links, kein Vollrahmen |
| Kennzahl (Finanzen, Überstunden) | Zahl in Archivo 900, 32 bis 48 px, Beschriftung in Space Mono |

## 6. Bewegung

Keine Einblend-Animationen. Nur Rückmeldung auf Aktionen (Hover 150 ms, Menü öffnen), `prefers-reduced-motion`
wird beachtet.

## 7. Umsetzung (Phase 4)

1. Zentrale Tokens und Schriften in `public/css/style.css` (Portal), dieselben Werte in `public/style.css`
   (Buchhaltung), Kartengenerator stellt seine eigenen Variablen auf dieselben Werte um.
2. Danach Seite für Seite: Login und Passwortseiten, Admin, Mitarbeiter, Dokumentansicht, Catering, Anfragen,
   Kartengenerator, Buchhaltung (Start, Prüfen, Monate, Einstellungen, Finanzen, Scanner). Ein Commit je Seite.
3. Nur CSS, Klassen und Texte in HTML, die rein der Darstellung dienen; keine Logik, Daten oder API.

## 8. Hinweise für Agenten (Ziel)

- Farben nur über die Tokens oben; Gold nie als Text auf Hell.
- Pro Ansicht höchstens ein Gold-Knopf und genau ein großer Seitentitel.
- Schriftgrößen nur aus der Skala, Abstände nur aus `--sp-*`, Radius 4 px außer Pillen.
- Keine Karte in einer Karte; innen gliedern Linien und Abstand.
- Hell und Dunkel immer beide prüfen, Handy 390 px und Desktop 1440 px.
