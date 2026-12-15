# Munich Flavour Apps: Designsprache

Gilt für das Portal (dieses Repository: Portal, Catering-Kalkulator, Anfragen, Kartengenerator) und die
Buchhaltung (`munichflavour/munichflavour-buchhaltung`). Teil A beschreibt den Ist-Zustand (Stand Dezember 2026,
erfasst aus dem Code und aus `design-review/vorher/`). Teil B beschreibt das Zielbild. Teil C beschreibt den
Arbeitsmodus der Bar-Karte für dichte Arbeitsoberflächen (Eventplaner).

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

# Teil B: Zielbild „Bar-Karte“ (freigegeben und umgesetzt)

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

---

# Teil C: Arbeitsmodus der Bar-Karte (Eventplaner)

## 1. Problem

Teil B ist für Seiten mit wenig Inhalt gemacht (Start, Kacheln, Eventabschluss): ein großer Titel, viel Luft.
Im Eventplaner arbeitet das Büro stundenlang mit Listen, Mengen, Terminen und Preisen. Dort bremsen große
Versalientitel, Space Mono als Textschrift, eine Kopfzeile ohne Seitenleiste und Gold als einzige Signalfarbe.
Der Arbeitsmodus ist deshalb **keine neue Marke**, sondern dieselbe Bar-Karte mit höherer Dichte.

| Teil B | Warum es im Eventplaner nicht reicht | Arbeitsmodus |
|---|---|---|
| Titel Archivo 900, Versalien, bis 56 px | frisst Platz, liest sich langsam | Titel Archivo 800, normal geschrieben, 24 px |
| Space Mono für Beschriftungen | breit, lange Artikelnamen brechen um | Space Mono nur für Zahlen, Mengen, Preise, Zeiten, Nummern |
| Kopfzeile mit Reitern | 6 Bereiche plus Unterpunkte passen nicht | Seitenleiste links |
| Dunkel als Standard | lange Büroarbeit in Tabellen | Hell als Standard, Dunkel umschaltbar |
| Gold als einziger Akzent | 7 Status und 3 Verfügbarkeiten | Statuspunkt mit Text, Farben aus vorhandenen Tokens |

**Gilt für:** Eventplaner am Schreibtisch (Büro, Admin) und den Kundenlink. **Gilt nicht für:** die Handy-Ansichten
für Lager und Barkeeper (Packliste, Rücklauf). Dort bleibt Teil B, weil große, fette Schrift und 48-px-Tasten beim
Packen genau richtig sind.

## 2. Tokens

Alle Farben aus Teil B bleiben. Neu ist nur `--mark` für Punkte und Balken, weil Gold auf Weiß als Fläche unter
3 : 1 liegt.

| Token | Hell | Dunkel | Rolle | Kontrast (Nicht-Text, mind. 3 : 1) |
|---|---|---|---|---|
| `--mark` | `#a86d12` | `#f3bc66` | Gold als Punkt, Balken, Rahmen | 4,3 auf Weiß / 10,5 auf `#161615` |

| Token | Wert | Rolle |
|---|---|---|
| `--fs-xs` | 12 px | Space Mono: Zahlen in Tabellen, Nummern, Tagesköpfe |
| `--fs-sm` | 13 px | Nebentext, Meta, Feldbeschriftung (Archivo 600) |
| `--fs-base` | 14 px | Text, Tabellenzeilen, Felder |
| `--fs-md` | 16 px | Abschnittstitel (Archivo 700) |
| `--fs-lg` | 20 px | Titel im Detailpanel |
| `--fs-title` | 24 px | Seitentitel (Archivo 800, Laufweite −0,01 em) |
| `--row` | 40 px | Zeilenhöhe Listen und Tabellen |
| `--ctl` | 32 px | Knöpfe und Felder in dichten Bereichen (Klickfläche mind. 24 px, WCAG 2.5.8) |
| `--side-w` | 232 px | Seitenleiste (unter 1100 px nur Symbole, 64 px) |
| `--rail-w` | 320 px | Eigenschaftenleiste rechts |
| `--panel-w` | 440 px | Detailpanel neben einer Liste |

Abstände und Radius wie Teil B (4-px-Raster, Radius 4 px, Pillen nur für Abzeichen). Schatten nur für Panel und
schwebende Menüs.

## 3. Muster

### Seitenleiste
Logo und „Eventplaner“ oben, darunter die Bereiche Projekte, Kalender, Material, Lager, Kunden, Orte, unten
Darstellung und „Zum Portal“. Eintrag 36 px, Archivo 600 14 px, Symbol links. Aktiver Eintrag: Fläche
`--surface-2` und 3 px Leiste links in `--text`. Zähler rechts in Space Mono (z. B. offene Anfragen).
`nav` mit `aria-current="page"`.

### Statuspunkt
8 px Punkt plus Text, nie Farbe allein. Die Farbe sagt, wer dran ist:

| Status | Punkt | Bedeutung der Farbe |
|---|---|---|
| Anfrage | hohl, `--line-strong` | noch nichts zugesagt |
| Angebot | `--mark` | wartet auf den Kunden |
| Bestätigt, Gepackt, Event | `--ok` | läuft |
| Rücklauf | `--mark` | Lager muss noch etwas tun |
| Abgerechnet | `--text-3` | fertig |
| Abgesagt | hohl, `--danger` | nicht mehr aktiv |

### Statustafel (Projekte)
Spalten Anfrage, Angebot, Bestätigt, Gepackt, Event, Rücklauf. Spaltenkopf: Statuspunkt, Name, Anzahl, darunter
die Nettosumme in Space Mono. Karte: Projektname 14/700, Kunde, Datum in Space Mono, Gäste, bei offenen Punkten
eine Goldleiste links mit Anzahl. Karten lassen sich in die nächste Spalte ziehen; Tastatur: Statusmenü auf der
Karte. Umschalter Tafel / Liste oben rechts.

### Liste mit Detailpanel (Material, Lager, Kunden, Orte)
Tabelle links, Klick auf eine Zeile öffnet rechts ein Panel (`--panel-w`) mit Titel, Eigenschaften und Aktionen.
Die Liste bleibt sichtbar, die gewählte Zeile ist mit `--surface-2` hinterlegt. Esc schließt das Panel. Auf dem
Handy wird das Panel zur ganzen Seite.

### Projektseite
Drei Spalten: Seitenleiste, Arbeitsbereich, Eigenschaftenleiste.
- Kopf: Titel, Statusleiste als Schrittfolge (erledigte Schritte mit Haken, aktueller Schritt fett mit
  Unterstreichung), rechts die nächste Aktion als einziger Gold-Knopf (z. B. „Angebot senden“).
- Arbeitsbereich: Reiter Leistungen, Zeitplan, Packliste, Angebot, Verlauf.
- Eigenschaftenleiste: Beschriftung links (Archivo 600 13 px, `--text-2`), Wert rechts, Klick macht den Wert direkt
  bearbeitbar. Darunter „Was fehlt noch“ als Liste mit Goldpunkten.

### Leistungszeile (Baukasten)
Ziehgriff, Bild 40 px, Name 14/700 mit Unterzeile (Paket, Regel), Menge als Stepper, Einzelpreis und Summe
rechtsbündig in Space Mono, Menü. Gruppen (Bar, Pauschalen, Getränke) als Abschnitt mit Zwischensumme.
Ablagefläche am Ende mit gestricheltem Rand `--line-strong`.

### Verfügbarkeitszeitleiste (Kalender)
Zeilen sind Artikel oder Fahrzeuge, Spalten sind Tage (Kopf in Space Mono, Wochenende `--surface-2`). Balken je
Projekt mit Name, Linie für heute in `--mark`. Je Tag eine Ampel: frei `--ok`, knapp `--mark`, überbucht
`--danger` mit Zahl („−2“). Klick auf einen Balken öffnet das Projekt im Panel.

### Dialog, Mengenfeld, Rückmeldung
- **Dialog** nur für kurze Eingaben (z. B. „Neues Projekt“: Name, Kunde, Datum, Gäste). Karte 480 px breit,
  Schatten wie schwebende Menüs, Titel 20/700, Aktionen rechts unten. Esc und Klick auf „Abbrechen“ schließen,
  Klick daneben nicht (Eingaben gehen sonst verloren). Alles Weitere passiert auf der Projektseite.
- **Mengenfeld**: Zahl in Space Mono zwischen − und +, 32 px hoch, direkt tippbar. Weicht eine Menge von der
  Regel des Pakets ab, steht „Abweichung“ als Abzeichen daneben, mit „Zurücksetzen“.
- **Rückmeldung** nach einer Aktion unten mittig als kurze Leiste (Ink-Fläche, 4 s), bei umkehrbaren Aktionen
  mit „Rückgängig“.

### Knöpfe im Arbeitsmodus
Wie Teil B, aber `--ctl` 32 px hoch, Archivo 600 14 px, normal geschrieben (nicht Versalien). Pro Ansicht
höchstens ein Gold-Knopf.

## 4. Hinweise für Agenten (Arbeitsmodus)

- Nur im Eventplaner am Schreibtisch und im Kundenlink; Handy-Ansichten für Lager und Barkeeper nach Teil B.
- Keine Versalien außer Space-Mono-Tabellenköpfen; ein Seitentitel je Ansicht in 24 px.
- Status immer als Punkt plus Text; Gold als Fläche oder Punkt nur über `--mark`, als Text nur `--accent-text`.
- Zahlen, Mengen, Preise und Zeiten in Space Mono mit tabellarischen Ziffern, rechtsbündig.
- Hell und Dunkel prüfen, Desktop 1440 px und 1280 px; Kundenlink zusätzlich Handy 390 px.
