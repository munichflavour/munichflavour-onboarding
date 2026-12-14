// Import-Teil „projekte“ (Phase 2a der Rentman-Ablösung, Entwurf docs/superpowers/specs/2026-12-14-betrieb-phase-2a-design.md):
// Status, Projektarten und Projekte im Zeitraum der 3-Jahres-Regel (Ende, bei fehlendem oder zu frühem Ende die
// Anlage; jeder Status zählt). Läuft nach „lager“ und „kontakte“, weil die Verweise auf deren Datensätze zeigen.
// Fällt ein Projekt aus dem Zeitraum, wird es samt Material gelöscht; in Rentman gelöschte Projekte werden markiert.
// Der Status kommt aus dem ersten Unterprojekt nach Rentman-Reihenfolge (die App kennt keine Unterprojekte).
// Material je Projekt (Gruppen und Positionen): Ein Fehler beim Lesen bricht den ganzen Lauf ab, der alte Stand bleibt.
// Vergangene Projekte (Ende vor heute minus 14 Tage), deren Änderungsdatum und Ende gleich geblieben sind, werden
// übersprungen; voll (Nacht auf Sonntag, Knopf „Alles neu lesen“) liest alles. Die Köpfe werden immer geschrieben.
const { fetchAll, ImportError, LEER } = require('./fetch');
const { mapStatus, mapProjektart, mapProjekt, mapGruppe, mapMaterial, normSuche, idOf, text } = require('./map');
const { projektDatum, grenzeVon } = require('./einteilen');
const { schreibeListe, pruefeNichtLeer, zaehleNicht } = require('./schreiben');

// /projects ohne Feldliste (null): Die Bemerkung des Projekts ist in der Liste nicht sicher benannt, und ein unbekannter
// Feldname könnte die ganze Liste kosten.
const FELDER = {
  '/statuses': 'id,name',
  '/projecttypes': 'id,name',
  '/crew': 'id,displayname',
  '/subprojects': 'id,project,status,order',
  '/projects': null,
};

const GRUND_ALT = 'älter als 3 Jahre';
const UEBERSPRINGEN_TAGE = 14;
const FELDER_GRUPPEN = 'id,name,order,remark';
const FELDER_MATERIAL = 'id,equipment,parent,quantity,quantity_total,equipment_group,discount,is_option,factor,order,unit_price,name,external_remark,internal_remark,planperiod_start,planperiod_end';
// Nur in den Prüfwert: Verweise als Rentman-IDs, damit eine geänderte Zuordnung als Änderung zählt.
const NUR_PRUEFWERT = ['projektart_rid', 'kunde_rid', 'kunde_ap_rid', 'ort_rid', 'ort_ap_rid', 'leitung_rid', 'status_rid'];

// alt: Zeile der App (rentman_geaendert, plan_bis, material_gelesen_am) oder undefined; neu: Rentman-Zeile des Projekts.
// Ob sich der Kopf geändert hat, zeigen Änderungsdatum und Ende; den Prüfwert der App-Zeile (mit aufgelösten Verweisen)
// gibt es erst beim Schreiben.
function materialNoetig(alt, neu, { jetzt, voll }) {
  if (voll || !alt || !alt.material_gelesen_am) return true;
  const ende = Date.parse(neu.planperiod_end);
  if (Number.isNaN(ende) || ende >= jetzt.getTime() - UEBERSPRINGEN_TAGE * 86400000) return true;
  return alt.rentman_geaendert !== text(neu.modified) || alt.plan_bis !== text(neu.planperiod_end);
}

async function holen(get, { pause, onProgress = () => {}, db, jetzt = new Date(), voll = false } = {}) {
  const daten = {};
  for (const [path, fields] of Object.entries(FELDER)) {
    onProgress(path);
    daten[path] = await fetchAll(get, path, fields, { pause });
  }
  const alt = new Map(db ? db.prepare("SELECT rentman_id, rentman_geaendert, plan_bis, material_gelesen_am FROM bt_projekte WHERE herkunft = 'rentman'")
    .all().map(r => [r.rentman_id, r]) : []);
  const noetig = [];
  let uebersprungen = 0;
  for (const row of daten['/projects']) {
    if (!imZeitraum(row, jetzt)) continue;
    if (materialNoetig(alt.get(Number(row.id)), row, { jetzt, voll })) noetig.push(Number(row.id));
    else uebersprungen += 1;
  }
  daten.material = {};
  // Pause vor jeder Anfrage (fetchAll pausiert nur zwischen Seiten): Hunderte Projekte nacheinander würden sonst
  // Eventabschluss und Anfragen bremsen, die denselben Rentman-Schlüssel nutzen.
  const warte = () => (pause ? new Promise(r => setTimeout(r, pause)) : null);
  for (const [i, rid] of noetig.entries()) {
    onProgress(`projektmaterial:${i + 1}/${noetig.length}`);
    await warte();
    const gruppen = await fetchAll(get, `/projects/${rid}/projectequipmentgroup`, FELDER_GRUPPEN, { pause });
    await warte();
    const positionen = await fetchAll(get, `/projects/${rid}/projectequipment`, FELDER_MATERIAL, { pause });
    daten.material[rid] = { gruppen, positionen };
  }
  daten.uebersprungen = uebersprungen;
  return daten;
}

const imZeitraum = (row, jetzt) => {
  const datum = projektDatum(row);
  return datum !== null && datum >= grenzeVon(jetzt).getTime();
};

// Erstes Unterprojekt je Projekt nach order, dann id; dazu die Anzahl.
function unterprojekte(subprojects) {
  const je = new Map();
  for (const sp of subprojects) {
    const pid = idOf(sp.project);
    if (!pid) continue;
    if (!je.has(pid)) je.set(pid, []);
    je.get(pid).push(sp);
  }
  const out = new Map();
  for (const [pid, liste] of je) {
    liste.sort((a, b) => (Number(a.order) || 0) - (Number(b.order) || 0) || Number(a.id) - Number(b.id));
    out.set(pid, { status_rid: idOf(liste[0].status), anzahl: liste.length });
  }
  return out;
}

const ids = (db, tabelle) => new Map(db.prepare(`SELECT id, rentman_id FROM ${tabelle} WHERE herkunft = 'rentman' AND rentman_id IS NOT NULL`)
  .all().map(r => [r.rentman_id, r.id]));

function loescheProjekt(db, id) {
  db.prepare('DELETE FROM bt_projekt_material WHERE projekt_id = ?').run(id);
  db.prepare('DELETE FROM bt_projekt_gruppen WHERE projekt_id = ?').run(id);
  db.prepare('DELETE FROM bt_projekte WHERE id = ?').run(id);
}

// Gruppen und Positionen jedes gelesenen Projekts vollständig ersetzen. Positionen in zwei Durchgängen: erst alle
// einfügen, dann die Eltern (Set-Inhalte) über die Rentman-ID setzen. Ohne gefundene Eltern bleibt die Position oben.
function schreibeMaterial(db, daten, projektIds, zeit) {
  const artikel = ids(db, 'bt_artikel');
  const kopf = db.prepare('SELECT plan_von, plan_bis FROM bt_projekte WHERE id = ?');
  const delM = db.prepare('DELETE FROM bt_projekt_material WHERE projekt_id = ?');
  const delG = db.prepare('DELETE FROM bt_projekt_gruppen WHERE projekt_id = ?');
  const insG = db.prepare('INSERT INTO bt_projekt_gruppen (rentman_id, projekt_id, name, rang, bemerkung) VALUES (?, ?, ?, ?, ?)');
  const insM = db.prepare(`INSERT INTO bt_projekt_material (rentman_id, projekt_id, gruppe_id, artikel_id, name, menge, menge_gesamt, rang, optional,
    bemerkung, interne_bemerkung, zeit_von, zeit_bis, preis_cent, rabatt, faktor)
    VALUES (@rentman_id, @projekt_id, @gruppe_id, @artikel_id, @name, @menge, @menge_gesamt, @rang, @optional,
    @bemerkung, @interne_bemerkung, @zeit_von, @zeit_bis, @preis_cent, @rabatt, @faktor)`);
  const setEltern = db.prepare('UPDATE bt_projekt_material SET eltern_id = ? WHERE id = ?');
  const markGelesen = db.prepare('UPDATE bt_projekte SET material_gelesen_am = ? WHERE id = ?');
  let gelesen = 0;
  for (const [ridText, { gruppen, positionen }] of Object.entries(daten.material || {})) {
    const projektId = projektIds.get(Number(ridText));
    if (!projektId) continue;
    delM.run(projektId);
    delG.run(projektId);
    const gruppeIds = new Map();
    for (const g of gruppen.map(mapGruppe)) gruppeIds.set(g.rentman_id, Number(insG.run(g.rentman_id, projektId, g.name, g.rang, g.bemerkung).lastInsertRowid));
    const p = kopf.get(projektId);
    const neu = new Map();
    const zeilen = positionen.map(row => mapMaterial(row, p));
    for (const m of zeilen) {
      const { artikel_rid, eltern_rid, gruppe_rid, ...rest } = m;
      const id = Number(insM.run({ ...rest, projekt_id: projektId, gruppe_id: gruppe_rid ? gruppeIds.get(gruppe_rid) || null : null,
        artikel_id: artikel_rid ? artikel.get(artikel_rid) || null : null }).lastInsertRowid);
      neu.set(m.rentman_id, id);
    }
    for (const m of zeilen) if (m.eltern_rid && neu.has(m.eltern_rid)) setEltern.run(neu.get(m.eltern_rid), neu.get(m.rentman_id));
    markGelesen.run(zeit, projektId);
    gelesen += 1;
  }
  const positionenGesamt = db.prepare(`SELECT COUNT(*) n FROM bt_projekt_material m JOIN bt_projekte p ON p.id = m.projekt_id
    WHERE p.herkunft = 'rentman'`).get().n;
  return { gelesen, uebersprungen: 0, positionen: positionenGesamt, nicht_uebernommen: {} };
}

function schreiben(db, daten, { jetzt }) {
  const zeit = jetzt.toISOString();
  const projekte = daten['/projects'];
  pruefeNichtLeer(db, 'bt_status', daten['/statuses'].length);
  pruefeNichtLeer(db, 'bt_projektarten', daten['/projecttypes'].length);
  pruefeNichtLeer(db, 'bt_projekte', projekte.length);
  // Ohne Unterprojekte verlören alle Projekte ihren Status, ohne Crew die Projektleitung: bei vorhandenen Projekten eine Störung.
  const daSind = db.prepare("SELECT 1 FROM bt_projekte WHERE herkunft = 'rentman' AND verschwunden_am IS NULL LIMIT 1").get();
  if (projekte.length && daSind && (!daten['/subprojects'].length || !daten['/crew'].length)) throw new ImportError(LEER);

  const status = schreibeListe(db, 'bt_status', daten['/statuses'].map(mapStatus), { jetzt: zeit });
  const arten = schreibeListe(db, 'bt_projektarten', daten['/projecttypes'].map(mapProjektart), { jetzt: zeit });

  // Projekte außerhalb des Zeitraums, die die App hat, samt Material löschen.
  const findProjekt = db.prepare("SELECT id FROM bt_projekte WHERE herkunft = 'rentman' AND rentman_id = ?");
  const drin = [];
  let geloescht = 0;
  for (const row of projekte) {
    if (imZeitraum(row, jetzt)) { drin.push(row); continue; }
    const alt = findProjekt.get(Number(row.id));
    if (alt) { loescheProjekt(db, alt.id); geloescht += 1; }
  }

  const kontakte = ids(db, 'bt_kontakte');
  const personen = ids(db, 'bt_ansprechpartner');
  const kontaktName = new Map(db.prepare("SELECT id, name, plz, ort FROM bt_kontakte").all().map(k => [k.id, k]));
  const crew = new Map(daten['/crew'].map(c => [Number(c.id), text(c.displayname)]));
  const unter = unterprojekte(daten['/subprojects']);
  const zeilen = drin.map((row) => {
    const p = mapProjekt(row);
    const u = unter.get(p.rentman_id) || { status_rid: null, anzahl: 0 };
    const kundeId = p.kunde_rid ? kontakte.get(p.kunde_rid) || null : null;
    const ortId = p.ort_rid ? kontakte.get(p.ort_rid) || null : null;
    const fehlend = [p.kunde_rid && !kundeId ? 'kunde' : null, p.ort_rid && !ortId ? 'ort' : null].filter(Boolean);
    const kunde = kundeId ? kontaktName.get(kundeId) : null;
    const ort = ortId ? kontaktName.get(ortId) : null;
    const { leitung_rid, ...rest } = p;
    return {
      ...rest,
      leitung_rid,
      status_rid: u.status_rid,
      status_id: u.status_rid ? status.ids.get(u.status_rid) || null : null,
      projektart_id: p.projektart_rid ? arten.ids.get(p.projektart_rid) || null : null,
      kunde_id: kundeId,
      kunde_ap_id: p.kunde_ap_rid ? personen.get(p.kunde_ap_rid) || null : null,
      ort_id: ortId,
      ort_ap_id: p.ort_ap_rid ? personen.get(p.ort_ap_rid) || null : null,
      projektleitung: leitung_rid ? crew.get(leitung_rid) || null : null,
      unterprojekte: u.anzahl,
      fehlende_verweise: fehlend.length ? fehlend.join(',') : null,
      suchtext: normSuche([p.nummer, p.name, kunde && kunde.name, ort && ort.name, ort && ort.plz, ort && ort.ort].filter(Boolean).join(' ')),
    };
  });
  const pr = schreibeListe(db, 'bt_projekte', zeilen, { jetzt: zeit, rentman: projekte.length, nurPruefwert: NUR_PRUEFWERT });
  pr.zahlen.geloescht = geloescht;
  zaehleNicht(pr.zahlen, GRUND_ALT, projekte.length - drin.length);
  if (!pr.zahlen.nicht_uebernommen[GRUND_ALT]) delete pr.zahlen.nicht_uebernommen[GRUND_ALT];

  const material = schreibeMaterial(db, daten, pr.ids, zeit);
  material.uebersprungen = daten.uebersprungen || 0;

  return { status: status.zahlen, projektarten: arten.zahlen, projekte: pr.zahlen, projekt_material: material };
}

const projekte = { name: 'projekte', holen, schreiben };
module.exports = { projekte, FELDER, FELDER_MATERIAL, GRUND_ALT, UEBERSPRINGEN_TAGE, materialNoetig, loescheProjekt };
