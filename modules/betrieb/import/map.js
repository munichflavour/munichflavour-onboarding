// Zuordnung der Rentman-Felder zu den Feldern der App (Phase 1 der Rentman-Ablösung). Reine Funktionen.
// Grundlage: Feldnamen und Füllgrade aus der Bestandsaufnahme vom 13.12.2026. Ob alles stimmt, zeigt der Abgleich.
const crypto = require('crypto');

const idOf = ref => {
  if (ref === null || ref === undefined || ref === '') return null;
  const m = String(ref).match(/(\d+)$/);
  return m ? Number(m[1]) : null;
};
const text = v => {
  if (v === null || v === undefined) return null;
  const s = String(v).replace(/\s+/g, ' ').trim();
  return s || null;
};

// Für die Suche: klein, Umlaute ohne Punkte (ä wird a), ß wird ss, andere Akzente weg, Leerraum zusammengefasst.
function normSuche(s) {
  return String(s || '').toLocaleLowerCase('de').replace(/ß/g, 'ss')
    .normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .replace(/\s+/g, ' ').trim();
}

// Prüfwert über die übernommenen Felder (Schlüssel sortiert), damit ein gleicher Stand keine Änderung ergibt.
function pruefwert(obj) {
  const sorted = Object.keys(obj).sort().reduce((o, k) => { o[k] = obj[k]; return o; }, {});
  return crypto.createHash('sha1').update(JSON.stringify(sorted)).digest('hex');
}

function mapSteuerklasse(row) {
  const name = text(row.name) || '';
  const m = name.match(/(\d+(?:[.,]\d+)?)\s*%/);
  return { rentman_id: Number(row.id), name, prozent: m ? Math.round(Number(m[1].replace(',', '.'))) : 0 };
}

function mapOrdner(row) {
  return { rentman_id: Number(row.id), name: text(row.name) || '', parent_rid: idOf(row.parent), rang: Number(row.order) || 0, liste: text(row.itemtype) };
}

// mengeJeArtikel: Map rentman_id -> Summe der Lagerbewegungen. Menge nur bei Mietmaterial.
function mapArtikel(row, mengeJeArtikel = new Map()) {
  const rental = row.rental_sales === 'Rental';
  const price = Number(row.price);
  return {
    rentman_id: Number(row.id),
    name: text(row.name) || '',
    code: text(row.code),
    ist_set: row.type === 'set' ? 1 : 0,
    rentman_art: text(row.rental_sales),
    ordner_rid: idOf(row.folder),
    preis_cent: Number.isFinite(price) ? Math.round(price * 100) : null,
    einheit: text(row.unit),
    steuerklasse_rid: idOf(row.taxclass),
    bemerkung: text(row.external_remark),
    menge: rental ? Math.round(mengeJeArtikel.get(Number(row.id)) || 0) : null,
    archiviert: row.in_archive ? 1 : 0,
  };
}

function mapSetInhalt(row) {
  return { rentman_id: Number(row.id), set_rid: idOf(row.parent_equipment), artikel_rid: idOf(row.equipment), menge: Number(row.quantity) || 0, rang: Number(row.order) || 0 };
}

// Anschrift aus dem Besuchs- oder Postfeld: Besuchsanschrift, wenn Straße oder Ort gefüllt sind, sonst Postanschrift.
function anschrift(row) {
  const visit = text(row.visit_street) || text(row.visit_city);
  const p = visit ? 'visit' : 'mailing';
  return {
    strasse: text(row[`${p}_street`]), hausnummer: text(row[`${p}_number`]), plz: text(row[`${p}_postalcode`]),
    ort: text(row[`${p}_city`]), land: text(row.mailing_country) || text(row.country),
  };
}

// Leitweg-ID und Zahlungsziel liefert Rentman nicht (Phase 5), sie bleiben leer.
function mapKontakt(row) {
  const vorname = text(row.firstname);
  const nachname = text(row.surname);
  const name = text(row.displayname) || text(row.name) || [vorname, nachname].filter(Boolean).join(' ') || '';
  return {
    rentman_id: Number(row.id),
    art: row.type === 'company' ? 'firma' : 'privat',
    name, vorname, nachname,
    ...anschrift(row),
    re_strasse: text(row.invoice_street), re_hausnummer: text(row.invoice_number), re_plz: text(row.invoice_postalcode),
    re_ort: text(row.invoice_city), re_land: text(row.invoice_country),
    email: text(row.email_1), telefon: text(row.phone_1), ust_id: text(row.VAT_code),
    leitweg_id: null, zahlungsziel_tage: null,
    code: text(row.code),
    ordner_rid: idOf(row.folder),
  };
}

function mapAnsprechpartner(row) {
  return {
    rentman_id: Number(row.id), kontakt_rid: idOf(row.contact),
    vorname: text(row.firstname), nachname: text(row.lastname), funktion: text(row.function),
    email: text(row.email), telefon: text(row.phone), handy: text(row.mobilephone),
  };
}

// ---- Phase 2a: Projekte ----
const mapStatus = row => ({ rentman_id: Number(row.id), name: text(row.name) || '' });
const mapProjektart = row => ({ rentman_id: Number(row.id), name: text(row.name) || '' });
const schlagworte = (v) => {
  if (Array.isArray(v)) return text(v.map(t => (t && typeof t === 'object' ? t.name : t)).filter(Boolean).join(', '));
  return text(v);
};

// Die Bemerkung des Projekts (Gästezahl, Anlass, Hinweise fürs Team) steht in Rentman vermutlich in remark; liefert
// Rentman das Feld nicht, bleibt hinweise leer und der Abgleich zeigt das (Entwurf 4.1 und 11).
function mapProjekt(row) {
  return {
    rentman_id: Number(row.id),
    nummer: text(row.number),
    name: text(row.name) || text(row.displayname) || '',
    projektart_rid: idOf(row.project_type),
    kunde_rid: idOf(row.customer),
    kunde_ap_rid: idOf(row.cust_contact),
    ort_rid: idOf(row.location),
    ort_ap_rid: idOf(row.loc_contact),
    leitung_rid: idOf(row.account_manager),
    schlagworte: schlagworte(row.tags),
    plan_von: text(row.planperiod_start),
    plan_bis: text(row.planperiod_end),
    nutzung_von: text(row.usageperiod_start),
    nutzung_bis: text(row.usageperiod_end),
    angelegt_am: text(row.created),
    rentman_geaendert: text(row.modified),
    hinweise: row.remark === null || row.remark === undefined ? null : (String(row.remark).trim() || null),
  };
}

const zahl = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
const gleicheZeit = (a, b) => {
  const x = Date.parse(a);
  const y = Date.parse(b);
  return Number.isNaN(x) || Number.isNaN(y) ? a === b : x === y;
};

function mapGruppe(row) {
  return { rentman_id: Number(row.id), name: text(row.name) || '', rang: Number(row.order) || 0, bemerkung: text(row.remark) };
}

// projekt: { plan_von, plan_bis } des Projekts. Ein eigener Zeitraum wird nur gespeichert, wenn er davon abweicht.
// menge: in Rentman eingetragene Menge (quantity); menge_gesamt: Gesamtmenge (quantity_total, bei Set-Inhalten mal die
// Menge des Sets). Preis, Rabatt und Faktor nur für den späteren Vergleich (Phase 4), nie angezeigt.
function mapMaterial(row, projekt = {}) {
  const von = text(row.planperiod_start);
  const bis = text(row.planperiod_end);
  const eigen = (von || bis) && !(gleicheZeit(von, projekt.plan_von) && gleicheZeit(bis, projekt.plan_bis));
  const preis = zahl(row.unit_price);
  return {
    rentman_id: Number(row.id),
    artikel_rid: idOf(row.equipment),
    eltern_rid: idOf(row.parent),
    gruppe_rid: idOf(row.equipment_group),
    name: text(row.name) || text(row.displayname) || '',
    menge: zahl(row.quantity) || 0,
    menge_gesamt: zahl(row.quantity_total),
    rang: Number(row.order) || 0,
    optional: row.is_option ? 1 : 0,
    bemerkung: text(row.external_remark),
    interne_bemerkung: text(row.internal_remark),
    zeit_von: eigen ? von : null,
    zeit_bis: eigen ? bis : null,
    preis_cent: preis === null ? null : Math.round(preis * 100),
    rabatt: zahl(row.discount),
    faktor: zahl(row.factor),
  };
}

module.exports = { idOf, text, normSuche, pruefwert, mapSteuerklasse, mapOrdner, mapArtikel, mapSetInhalt, mapKontakt, mapAnsprechpartner,
  mapStatus, mapProjektart, mapProjekt, mapGruppe, mapMaterial };
