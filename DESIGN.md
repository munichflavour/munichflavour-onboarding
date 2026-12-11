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
