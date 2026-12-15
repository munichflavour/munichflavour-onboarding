// Projekte in der App (Phase 2a der Rentman-Ablösung, Entwurf docs/superpowers/specs/2026-12-14-betrieb-phase-2a-design.md):
// Liste, Detail mit Zeitplan und Material. Importierte Projekte sind schreibgeschützt; Testprojekte (herkunft 'app',
// test 1) frei änderbar. Preise, Rabatte und Faktoren der Positionen werden gespeichert, aber nie ausgeliefert (Phase 4).
const { normSuche } = require('./import/map');
const { LagerError, rentmanWebUrl, MAX_LISTE } = require('./lager');

const FILTER = ['kommend', 'vergangen', 'test', 'alle'];
const zeit = v => { const t = Date.parse(v); return Number.isNaN(t) ? null : t; };

// Aufbau = Beginn Planung bis Beginn Nutzung, Service = Nutzung, Abbau = Ende Nutzung bis Ende Planung.
// Abschnitte ohne Dauer oder mit fehlender Zeit entfallen.
function zeitplan(p) {
  const teile = [
    { abschnitt: 'Aufbau', von: p.plan_von, bis: p.nutzung_von },
    { abschnitt: 'Service', von: p.nutzung_von, bis: p.nutzung_bis },
    { abschnitt: 'Abbau', von: p.nutzung_bis, bis: p.plan_bis },
  ];
  return teile.filter(t => zeit(t.von) !== null && zeit(t.bis) !== null && zeit(t.bis) > zeit(t.von));
}

// Gesamtmenge (bei Set-Inhalten mal die Menge des Sets), sonst die eingetragene Menge.
const mengeVon = pos => (pos.menge_gesamt === null || pos.menge_gesamt === undefined ? pos.menge : pos.menge_gesamt);

const LISTE_SQL = `SELECT p.*, s.name AS status_name, o.name AS ort_name, k.name AS kunde_name FROM bt_projekte p
  LEFT JOIN bt_status s ON s.id = p.status_id LEFT JOIN bt_kontakte o ON o.id = p.ort_id LEFT JOIN bt_kontakte k ON k.id = p.kunde_id`;

function listProjekte(db, { q, filter = 'kommend', statusId, jetzt = new Date() } = {}) {
  const f = FILTER.includes(filter) ? filter : 'kommend';
  const where = ['p.verschwunden_am IS NULL'];
  const params = [];
  if (f === 'test') where.push("p.herkunft = 'app'");
  if (statusId) { where.push('p.status_id = ?'); params.push(Number(statusId)); }
  const s = normSuche(q);
  if (s) { where.push("p.suchtext LIKE ? ESCAPE '\\'"); params.push(`%${s.replace(/[\\%_]/g, m => '\\' + m)}%`); }
  let rows = db.prepare(`${LISTE_SQL} WHERE ${where.join(' AND ')}`).all(...params);
  const t = jetzt.getTime();
  const ende = r => zeit(r.plan_bis) ?? zeit(r.angelegt_am) ?? 0;
  if (f === 'kommend') rows = rows.filter(r => ende(r) >= t).sort((a, b) => (zeit(a.plan_von) ?? 0) - (zeit(b.plan_von) ?? 0) || a.id - b.id);
  else if (f === 'vergangen') rows = rows.filter(r => ende(r) < t).sort((a, b) => ende(b) - ende(a) || b.id - a.id);
  else rows.sort((a, b) => ende(b) - ende(a) || b.id - a.id);
  const projekte = rows.slice(0, MAX_LISTE).map(r => ({
    id: r.id, nummer: r.nummer, name: r.name, datum: r.nutzung_von || r.plan_von, ende: r.plan_bis, ort: r.ort_name || null, kunde: r.kunde_name || null,
    status: r.status_name || null, statusId: r.status_id, test: !!r.test, herkunft: r.herkunft,
  }));
  return { gesamt: rows.length, projekte };
}

const name2 = p => [p.vorname, p.nachname].filter(Boolean).join(' ');

function positionenVon(db, projektId) {
  const rows = db.prepare('SELECT * FROM bt_projekt_material WHERE projekt_id = ? ORDER BY rang, id').all(projektId);
  const kinder = new Map();
  for (const r of rows) {
    if (!r.eltern_id) continue;
    if (!kinder.has(r.eltern_id)) kinder.set(r.eltern_id, []);
    kinder.get(r.eltern_id).push(r);
  }
  const ids = new Set(rows.map(r => r.id));
  // Oberste Positionen sind die Leistungen: nur sie zeigen den Stückpreis (zur Ansicht, Summen erst in Phase 4).
  // „Menge fehlt“ trägt eine Position mit Menge 0, außer ihre Eltern-Position hat selbst schon Menge 0.
  const pos = (r, eltern) => {
    const menge = mengeVon(r);
    return {
      id: r.id, artikelId: r.artikel_id, name: r.name, menge, optional: !!r.optional, bemerkung: r.bemerkung,
      interneBemerkung: r.interne_bemerkung, von: r.zeit_von, bis: r.zeit_bis, gruppeId: r.gruppe_id,
      preisCent: eltern ? null : r.preis_cent, mengeFehlt: menge === 0 && !(eltern && mengeVon(eltern) === 0),
      kinder: (kinder.get(r.id) || []).map(k => pos(k, r)),
    };
  };
  // Oben steht jede Position ohne Eltern oder mit Eltern, die es nicht gibt.
  return rows.filter(r => !r.eltern_id || !ids.has(r.eltern_id)).map(r => pos(r, null));
}

function getProjekt(db, id) {
  const p = db.prepare('SELECT * FROM bt_projekte WHERE id = ?').get(id);
  if (!p) return null;
  const one = (sql, v) => (v ? db.prepare(sql).get(v) || null : null);
  const status = one('SELECT id, name FROM bt_status WHERE id = ?', p.status_id);
  const art = one('SELECT id, name FROM bt_projektarten WHERE id = ?', p.projektart_id);
  const kontakt = (kid) => {
    const k = one('SELECT id, name, strasse, hausnummer, plz, ort FROM bt_kontakte WHERE id = ?', kid);
    return k ? { id: k.id, name: k.name, strasse: k.strasse, hausnummer: k.hausnummer, plz: k.plz, ort: k.ort } : null;
  };
  const person = (aid) => {
    const a = one('SELECT id, vorname, nachname, telefon, handy, email FROM bt_ansprechpartner WHERE id = ?', aid);
    return a ? { id: a.id, name: name2(a) || 'Ohne Namen', telefon: a.telefon, handy: a.handy, email: a.email } : null;
  };
  const alle = positionenVon(db, p.id);
  const gruppen = db.prepare('SELECT id, name, bemerkung FROM bt_projekt_gruppen WHERE projekt_id = ? ORDER BY rang, id').all(p.id)
    .map(g => ({ id: g.id, name: g.name, bemerkung: g.bemerkung, positionen: alle.filter(x => x.gruppeId === g.id) }));
  const gruppenIds = new Set(gruppen.map(g => g.id));
  return {
    id: p.id, nummer: p.nummer, name: p.name, status, art, test: !!p.test, herkunft: p.herkunft, kopieVon: p.kopie_von,
    verschwunden: !!p.verschwunden_am,
    kunde: kontakt(p.kunde_id), kundeAp: person(p.kunde_ap_id), ort: kontakt(p.ort_id), ortAp: person(p.ort_ap_id),
    projektleitung: p.projektleitung, schlagworte: p.schlagworte, zeitplan: zeitplan(p),
    planVon: p.plan_von, planBis: p.plan_bis, nutzungVon: p.nutzung_von, nutzungBis: p.nutzung_bis,
    gaeste: p.gaeste, anlass: p.anlass, hinweise: p.hinweise,
    rentmanUrl: p.herkunft === 'rentman' ? rentmanWebUrl('projects', p.rentman_id) : null,
    gruppen, ohneGruppe: alle.filter(x => !gruppenIds.has(x.gruppeId)),
    verlauf: verlaufVon(db, p.id),
    angelegt: angelegtVon(db, p),
    importiertAm: p.herkunft === 'rentman' ? p.importiert_am : null,
  };
}

// „Was fehlt noch“: nur offene Punkte, überbucht (rot) zuerst. belegung wie belegungFuerProjekt (je Artikel zählt die
// schlimmste Stufe). Personal, Angebot und Rechnung kommen in ihren Phasen dazu.
function offenePunkte(p, belegung = []) {
  const stufe = new Map();
  for (const e of belegung) if (stufe.get(e.artikelId) !== 'ueberbucht') stufe.set(e.artikelId, e.stufe);
  const zahl = s => [...stufe.values()].filter(x => x === s).length;
  const alle = [...p.gruppen.flatMap(g => g.positionen), ...p.ohneGruppe];
  const ohneMenge = (liste) => liste.reduce((n, x) => n + (x.mengeFehlt ? 1 : 0) + ohneMenge(x.kinder || []), 0);
  const fehlt = ohneMenge(alle);
  const out = [];
  if (zahl('ueberbucht')) out.push({ stufe: 'open', text: `${zahl('ueberbucht')} Artikel überbucht` });
  if (!p.kunde) out.push({ stufe: 'todo', text: 'Kunde fehlt' });
  if (!p.ort) out.push({ stufe: 'todo', text: 'Ort fehlt' });
  if ([p.planVon, p.nutzungVon, p.nutzungBis, p.planBis].some(v => !v)) out.push({ stufe: 'todo', text: 'Zeitplan unvollständig' });
  if (!alle.length) out.push({ stufe: 'todo', text: 'Kein Material' });
  if (fehlt) out.push({ stufe: 'todo', text: fehlt === 1 ? '1 Position ohne Menge' : `${fehlt} Positionen ohne Menge` });
  if (zahl('knapp')) out.push({ stufe: 'todo', text: `${zahl('knapp')} Artikel knapp` });
  return out;
}

// ---- Verlauf (nur Änderungen in der App; der Import schreibt keinen). Der Name wird beim Speichern festgehalten. ----
const verlaufVon = (db, projektId) => db.prepare('SELECT wann, wer, text FROM bt_projekt_verlauf WHERE projekt_id = ? ORDER BY id DESC').all(projektId);
function angelegtVon(db, p) {
  if (p.herkunft !== 'app') return null;
  const erst = db.prepare('SELECT wann, wer FROM bt_projekt_verlauf WHERE projekt_id = ? ORDER BY id LIMIT 1').get(p.id);
  return { wer: erst ? erst.wer : null, wann: erst ? erst.wann : p.angelegt_am };
}
// texte in Lesereihenfolge; gespeichert rückwärts, damit „neueste zuerst“ (id absteigend) sie in dieser Reihenfolge zeigt.
function schreibeVerlauf(db, projektId, wer, texte) {
  const ins = db.prepare('INSERT INTO bt_projekt_verlauf (projekt_id, wann, user_id, wer, text) VALUES (?, ?, ?, ?, ?)');
  const wann = new Date().toISOString();
  for (const t of [...texte].reverse()) ins.run(projektId, wann, (wer && wer.id) || null, (wer && wer.name) || null, t);
}
const zahlText = n => String(n).replace('.', ',');
const zeitText = (v) => {
  const t = zeit(v);
  if (t === null) return 'leer';
  return new Date(t).toLocaleString('de-DE', { timeZone: 'Europe/Berlin', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).replace(', ', ' ');
};
const FELDER = [
  ['name', 'Name', 'text'], ['status_id', 'Status', 'bt_status'], ['projektart_id', 'Projektart', 'bt_projektarten'],
  ['kunde_id', 'Kunde', 'bt_kontakte'], ['kunde_ap_id', 'Ansprechpartner Kunde', 'person'], ['ort_id', 'Ort', 'bt_kontakte'],
  ['ort_ap_id', 'Ansprechpartner Ort', 'person'], ['plan_von', 'Beginn Aufbau', 'zeit'], ['nutzung_von', 'Beginn Service', 'zeit'],
  ['nutzung_bis', 'Ende Service', 'zeit'], ['plan_bis', 'Ende Abbau', 'zeit'], ['gaeste', 'Gäste', 'text'], ['anlass', 'Anlass', 'text'],
  ['hinweise', 'Hinweise', 'lang'],
];
// Je geändertem Feld ein Text („Name: Alt → Neu“); Verweise mit Namen, Zeiten in Münchner Zeit, lange Texte nur „geändert“.
function aenderungen(db, alt, neu) {
  const wert = (art, v) => {
    if (v === null || v === undefined || v === '') return 'leer';
    if (art === 'zeit') return zeitText(v);
    if (art === 'person') {
      const a = db.prepare('SELECT vorname, nachname FROM bt_ansprechpartner WHERE id = ?').get(v);
      return a ? name2(a) || 'Ohne Namen' : 'leer';
    }
    if (art.startsWith('bt_')) { const r = db.prepare(`SELECT name FROM ${art} WHERE id = ?`).get(v); return r ? r.name : 'leer'; }
    return String(v);
  };
  const gleich = (art, a, b) => (art === 'zeit' ? zeit(a) === zeit(b) : (a ?? null) === (b ?? null));
  return FELDER.filter(([k, , art]) => !gleich(art, alt[k], neu[k]))
    .map(([k, label, art]) => (art === 'lang' ? `${label} geändert` : `${label}: ${wert(art, alt[k])} → ${wert(art, neu[k])}`));
}

function listen(db) {
  return {
    status: db.prepare('SELECT id, name FROM bt_status WHERE verschwunden_am IS NULL ORDER BY rentman_id, id').all(),
    arten: db.prepare('SELECT id, name FROM bt_projektarten WHERE verschwunden_am IS NULL ORDER BY name COLLATE NOCASE').all(),
  };
}

// ---- Testprojekte (herkunft 'app', test 1): anlegen, ändern, löschen, kopieren, Material bearbeiten ----
const SCHREIBSCHUTZ = 'Importierte Daten sind schreibgeschützt.';
const ZEITPLAN_FEHLER = 'Bitte den Zeitplan vollständig und in der richtigen Reihenfolge angeben.';
const optId = v => (v === undefined || v === null || v === '' ? null : Number(v));
const optText = (v, max, fehler) => {
  const t = typeof v === 'string' ? v.trim() : '';
  if (t.length > max) throw new LagerError(400, fehler);
  return t || null;
};

function projektOr(db, id) {
  const p = db.prepare('SELECT id, herkunft, rentman_id, kopie_von FROM bt_projekte WHERE id = ?').get(id);
  if (!p) throw new LagerError(404, 'Projekt nicht gefunden.');
  return p;
}
function testProjektOr(db, id) {
  const p = projektOr(db, id);
  if (p.herkunft !== 'app') throw new LagerError(409, SCHREIBSCHUTZ);
  return p;
}
function gruppeOr(db, gid) {
  const g = db.prepare('SELECT id, projekt_id, name FROM bt_projekt_gruppen WHERE id = ?').get(gid);
  if (!g) throw new LagerError(404, 'Gruppe nicht gefunden.');
  testProjektOr(db, g.projekt_id);
  return g;
}
function materialOr(db, mid) {
  const m = db.prepare('SELECT id, projekt_id, menge, name FROM bt_projekt_material WHERE id = ?').get(mid);
  if (!m) throw new LagerError(404, 'Position nicht gefunden.');
  testProjektOr(db, m.projekt_id);
  return m;
}

function suchtextFuer(db, v) {
  const k = v.kunde_id ? db.prepare('SELECT name FROM bt_kontakte WHERE id = ?').get(v.kunde_id) : null;
  const o = v.ort_id ? db.prepare('SELECT name, plz, ort FROM bt_kontakte WHERE id = ?').get(v.ort_id) : null;
  return normSuche([v.nummer, v.name, k && k.name, o && o.name, o && o.plz, o && o.ort].filter(Boolean).join(' '));
}

function pruefeTestProjekt(db, b = {}) {
  const name = typeof b.name === 'string' ? b.name.trim() : '';
  if (!name) throw new LagerError(400, 'Bitte einen Namen angeben.');
  if (name.length > 200) throw new LagerError(400, 'Der Name ist zu lang.');
  const zeiten = [b.aufbauVon, b.serviceVon, b.serviceBis, b.abbauBis];
  const t = zeiten.map(v => (typeof v === 'string' && v ? zeit(v) : null));
  if (t.some(x => x === null) || !(t[0] <= t[1] && t[1] < t[2] && t[2] <= t[3])) throw new LagerError(400, ZEITPLAN_FEHLER);
  const iso = t.map(x => new Date(x).toISOString());
  const verweis = (tabelle, id, fehler, extra = '') => {
    if (id === null) return null;
    if (!Number.isInteger(id) || !db.prepare(`SELECT 1 FROM ${tabelle} WHERE id = ?${extra}`).get(id)) throw new LagerError(400, fehler);
    return id;
  };
  const statusId = verweis('bt_status', optId(b.statusId), 'Status nicht gefunden.');
  const artId = verweis('bt_projektarten', optId(b.artId), 'Projektart nicht gefunden.');
  const kundeId = verweis('bt_kontakte', optId(b.kundeId), 'Kunde nicht gefunden.');
  const ortId = verweis('bt_kontakte', optId(b.ortId), 'Ort nicht gefunden.');
  const person = (apId, kontaktId, wem) => {
    const id = optId(apId);
    if (id === null) return null;
    const ap = Number.isInteger(id) ? db.prepare('SELECT kontakt_id FROM bt_ansprechpartner WHERE id = ?').get(id) : null;
    if (!ap) throw new LagerError(400, 'Ansprechpartner nicht gefunden.');
    if (ap.kontakt_id !== kontaktId) throw new LagerError(400, `Der Ansprechpartner gehört nicht zum ${wem}.`);
    return id;
  };
  const kundeApId = person(b.kundeApId, kundeId, 'Kunden');
  const ortApId = person(b.ortApId, ortId, 'Ort');
  let gaeste = b.gaeste === undefined || b.gaeste === null || b.gaeste === '' ? null : Number(b.gaeste);
  if (gaeste !== null && !(Number.isInteger(gaeste) && gaeste >= 0)) throw new LagerError(400, 'Die Gäste bitte als ganze Zahl ab 0 angeben.');
  const v = {
    name, status_id: statusId, projektart_id: artId, kunde_id: kundeId, kunde_ap_id: kundeApId, ort_id: ortId, ort_ap_id: ortApId,
    plan_von: iso[0], nutzung_von: iso[1], nutzung_bis: iso[2], plan_bis: iso[3], gaeste,
    anlass: optText(b.anlass, 200, 'Der Anlass ist zu lang.'), hinweise: optText(b.hinweise, 4000, 'Die Hinweise sind zu lang.'),
  };
  v.suchtext = suchtextFuer(db, v);
  return v;
}

const KOPF = ['name', 'status_id', 'projektart_id', 'kunde_id', 'kunde_ap_id', 'ort_id', 'ort_ap_id', 'plan_von', 'nutzung_von', 'nutzung_bis', 'plan_bis', 'gaeste', 'anlass', 'hinweise', 'suchtext'];
function createTestProjekt(db, body, wer) {
  const v = pruefeTestProjekt(db, body);
  return db.transaction(() => {
    const r = db.prepare(`INSERT INTO bt_projekte (herkunft, test, ${KOPF.join(', ')}, angelegt_am, geaendert_am)
      VALUES ('app', 1, ${KOPF.map(k => '@' + k).join(', ')}, datetime('now'), datetime('now'))`).run(v);
    const id = Number(r.lastInsertRowid);
    schreibeVerlauf(db, id, wer, ['Testprojekt angelegt']);
    return id;
  })();
}
function updateTestProjekt(db, id, body, wer) {
  testProjektOr(db, id);
  const v = pruefeTestProjekt(db, body);
  const alt = db.prepare('SELECT * FROM bt_projekte WHERE id = ?').get(id);
  db.transaction(() => {
    db.prepare(`UPDATE bt_projekte SET ${KOPF.map(k => `${k} = @${k}`).join(', ')}, geaendert_am = datetime('now') WHERE id = @id`).run({ ...v, id });
    schreibeVerlauf(db, id, wer, aenderungen(db, alt, v));
  })();
}
function deleteTestProjekt(db, id) {
  testProjektOr(db, id);
  db.transaction(() => {
    db.prepare('DELETE FROM bt_projekt_verlauf WHERE projekt_id = ?').run(id);
    db.prepare('DELETE FROM bt_projekt_material WHERE projekt_id = ?').run(id);
    db.prepare('DELETE FROM bt_projekt_gruppen WHERE projekt_id = ?').run(id);
    db.prepare('DELETE FROM bt_projekte WHERE id = ?').run(id);
  })();
}

// Kopie: Kopf, Gruppen und Positionen (mit Eltern-Bezug), ohne Rentman-Bezug und ohne Preise.
// kopie_von zeigt immer auf das importierte Original, auch bei der Kopie einer Kopie.
function kopiereProjekt(db, id, wer) {
  const o = db.prepare('SELECT * FROM bt_projekte WHERE id = ?').get(id);
  if (!o) throw new LagerError(404, 'Projekt nicht gefunden.');
  return db.transaction(() => {
    const spalten = ['nummer', 'projektleitung', 'schlagworte', 'unterprojekte', 'fehlende_verweise', ...KOPF];
    const neu = Number(db.prepare(`INSERT INTO bt_projekte (herkunft, test, kopie_von, ${spalten.join(', ')}, angelegt_am, geaendert_am)
      VALUES ('app', 1, @kopie_von, ${spalten.map(k => '@' + k).join(', ')}, datetime('now'), datetime('now'))`)
      .run({ ...o, kopie_von: o.herkunft === 'rentman' ? o.id : o.kopie_von }).lastInsertRowid);
    const gruppen = new Map();
    for (const g of db.prepare('SELECT * FROM bt_projekt_gruppen WHERE projekt_id = ? ORDER BY rang, id').all(id)) {
      gruppen.set(g.id, Number(db.prepare('INSERT INTO bt_projekt_gruppen (projekt_id, name, rang, bemerkung) VALUES (?, ?, ?, ?)')
        .run(neu, g.name, g.rang, g.bemerkung).lastInsertRowid));
    }
    const positionen = new Map();
    const rows = db.prepare('SELECT * FROM bt_projekt_material WHERE projekt_id = ? ORDER BY rang, id').all(id);
    const ins = db.prepare(`INSERT INTO bt_projekt_material (projekt_id, gruppe_id, artikel_id, name, menge, menge_gesamt, rang, optional, bemerkung, interne_bemerkung, zeit_von, zeit_bis, zugemietet, lieferant)
      VALUES (@projekt_id, @gruppe_id, @artikel_id, @name, @menge, @menge_gesamt, @rang, @optional, @bemerkung, @interne_bemerkung, @zeit_von, @zeit_bis, @zugemietet, @lieferant)`);
    for (const r of rows) positionen.set(r.id, Number(ins.run({ ...r, projekt_id: neu, gruppe_id: gruppen.get(r.gruppe_id) ?? null }).lastInsertRowid));
    const eltern = db.prepare('UPDATE bt_projekt_material SET eltern_id = ? WHERE id = ?');
    for (const r of rows) if (r.eltern_id && positionen.has(r.eltern_id)) eltern.run(positionen.get(r.eltern_id), positionen.get(r.id));
    schreibeVerlauf(db, neu, wer, [o.nummer ? `Als Kopie von Nr. ${o.nummer} angelegt` : `Als Kopie von „${o.name}“ angelegt`]);
    return neu;
  })();
}

const gruppenName = (b = {}) => {
  const name = typeof b.name === 'string' ? b.name.trim() : '';
  if (!name) throw new LagerError(400, 'Bitte einen Namen für die Gruppe angeben.');
  if (name.length > 200) throw new LagerError(400, 'Der Name ist zu lang.');
  return name;
};
function addGruppe(db, projektId, body, wer) {
  testProjektOr(db, projektId);
  const name = gruppenName(body);
  const rang = db.prepare('SELECT COALESCE(MAX(rang), 0) + 1 r FROM bt_projekt_gruppen WHERE projekt_id = ?').get(projektId).r;
  return db.transaction(() => {
    const gid = Number(db.prepare('INSERT INTO bt_projekt_gruppen (projekt_id, name, rang) VALUES (?, ?, ?)').run(projektId, name, rang).lastInsertRowid);
    schreibeVerlauf(db, projektId, wer, [`Gruppe „${name}“ hinzugefügt`]);
    return gid;
  })();
}
function updateGruppe(db, gid, body, wer) {
  const g = gruppeOr(db, gid);
  const name = gruppenName(body);
  if (name === g.name) return;
  db.transaction(() => {
    db.prepare('UPDATE bt_projekt_gruppen SET name = ? WHERE id = ?').run(name, gid);
    schreibeVerlauf(db, g.projekt_id, wer, [`Gruppe „${g.name}“ in „${name}“ umbenannt`]);
  })();
}
function deleteGruppe(db, gid, wer) {
  const g = gruppeOr(db, gid);
  db.transaction(() => {
    schreibeVerlauf(db, g.projekt_id, wer, [`Gruppe „${g.name}“ gelöscht`]);
    db.prepare('DELETE FROM bt_projekt_material WHERE eltern_id IN (SELECT id FROM bt_projekt_material WHERE gruppe_id = ?)').run(gid);
    db.prepare('DELETE FROM bt_projekt_material WHERE gruppe_id = ?').run(gid);
    db.prepare('DELETE FROM bt_projekt_gruppen WHERE id = ?').run(gid);
  })();
}

const mengeAus = (b = {}) => {
  const m = typeof b.menge === 'string' ? Number(b.menge.replace(',', '.')) : b.menge;
  if (typeof m !== 'number' || !Number.isFinite(m) || m <= 0) throw new LagerError(400, 'Die Menge muss größer als 0 sein.');
  if (m > 1e6) throw new LagerError(400, 'Die Menge ist zu groß.');
  return m;
};
function addMaterial(db, gid, body = {}, wer = null) {
  const g = gruppeOr(db, gid);
  const menge = mengeAus(body);
  const artikelId = optId(body.artikelId);
  const a = Number.isInteger(artikelId) ? db.prepare('SELECT id, name, ist_set, verschwunden_am FROM bt_artikel WHERE id = ?').get(artikelId) : null;
  if (!a || a.verschwunden_am) throw new LagerError(400, 'Artikel nicht gefunden.');
  return db.transaction(() => {
    const rang = db.prepare('SELECT COALESCE(MAX(rang), 0) + 1 r FROM bt_projekt_material WHERE projekt_id = ?').get(g.projekt_id).r;
    const ins = db.prepare(`INSERT INTO bt_projekt_material (projekt_id, gruppe_id, eltern_id, artikel_id, name, menge, menge_gesamt, rang)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`);
    const kopf = Number(ins.run(g.projekt_id, gid, null, a.id, a.name, menge, menge, rang).lastInsertRowid);
    if (a.ist_set) {
      const inhalt = db.prepare(`SELECT si.artikel_id, si.menge, x.name FROM bt_set_inhalt si JOIN bt_artikel x ON x.id = si.artikel_id
        WHERE si.set_id = ? ORDER BY si.rang, si.id`).all(a.id);
      inhalt.forEach((i, n) => ins.run(g.projekt_id, gid, kopf, i.artikel_id, i.name, i.menge * menge, i.menge * menge, n + 1));
    }
    schreibeVerlauf(db, g.projekt_id, wer, [`${a.name} hinzugefügt (Menge ${zahlText(menge)})`]);
    return kopf;
  })();
}
function updateMaterial(db, mid, body, wer) {
  const m = materialOr(db, mid);
  const menge = mengeAus(body);
  if (menge === m.menge) return;
  db.transaction(() => {
    schreibeVerlauf(db, m.projekt_id, wer, [`Menge ${m.name}: ${zahlText(m.menge)} → ${zahlText(menge)}`]);
    const faktor = m.menge > 0 ? menge / m.menge : 1;
    db.prepare('UPDATE bt_projekt_material SET menge = menge * ?, menge_gesamt = COALESCE(menge_gesamt, menge) * ? WHERE eltern_id = ?').run(faktor, faktor, mid);
    db.prepare('UPDATE bt_projekt_material SET menge = ?, menge_gesamt = ? WHERE id = ?').run(menge, menge, mid);
  })();
}
function deleteMaterial(db, mid, wer) {
  const m = materialOr(db, mid);
  db.transaction(() => {
    db.prepare('DELETE FROM bt_projekt_material WHERE id = ? OR eltern_id = ?').run(mid, mid);
    schreibeVerlauf(db, m.projekt_id, wer, [`${m.name} entfernt`]);
  })();
}

module.exports = { zeitplan, mengeVon, offenePunkte, listProjekte, getProjekt, listen, LagerError, FILTER,
  createTestProjekt, updateTestProjekt, deleteTestProjekt, kopiereProjekt, addGruppe, updateGruppe, deleteGruppe,
  addMaterial, updateMaterial, deleteMaterial };
