// Import-Teil „kontakte“: Firmen und Privatkontakte als Kunden und Orte, dazu ihre Ansprechpartner.
// Firmen kommen vollständig, Privatkontakte und Ansprechpartner nur mit einem Projekt in den letzten 3 Jahren.
// Fällt ein Privatkontakt aus dem Zeitraum, wird er mit seinen Ansprechpartnern gelöscht; fällt eine Firma heraus,
// bleibt sie und nur ihre Ansprechpartner werden gelöscht. In Rentman gelöschte Kontakte werden nur markiert.
// Die Projekte werden nur für die Einteilung gelesen und nicht gespeichert.
const { fetchAll, ImportError, LEER } = require('./fetch');
const { mapKontakt, mapAnsprechpartner, normSuche, idOf } = require('./map');
const { einteilen, projektRollen } = require('./einteilen');
const { schreibeListe, pruefeNichtLeer, zaehleNicht } = require('./schreiben');
const { ORTE_ORDNER } = require('../../anfragen/create');

const FELDER = {
  '/contacts': 'id,type,displayname,name,firstname,surname,code,folder,visit_street,visit_number,visit_postalcode,visit_city,country,mailing_street,mailing_number,mailing_postalcode,mailing_city,mailing_country,invoice_street,invoice_number,invoice_postalcode,invoice_city,invoice_country,email_1,phone_1,VAT_code',
  '/contactpersons': 'id,contact,firstname,lastname,function,email,phone,mobilephone',
  '/projects': 'id,customer,location,planperiod_end,created',
};

const GRUND_FIRMA = 'Firma ohne Projekt in 3 Jahren';
const GRUND_KONTAKT = 'Kontakt nicht übernommen';

async function holen(get, { pause, onProgress = () => {} } = {}) {
  const daten = {};
  for (const [path, fields] of Object.entries(FELDER)) {
    onProgress(path);
    daten[path] = await fetchAll(get, path, fields, { pause });
  }
  return daten;
}

function schreiben(db, daten, { jetzt }) {
  const zeit = jetzt.toISOString();
  const kontakte = daten['/contacts'];
  const personen = daten['/contactpersons'];
  const projekte = daten['/projects'];
  pruefeNichtLeer(db, 'bt_kontakte', kontakte.length);
  pruefeNichtLeer(db, 'bt_ansprechpartner', personen.length);
  // Ohne Projekte fielen alle Privatkunden heraus: bei vorhandenen Kontakten ist das eine Störung.
  if (projekte.length === 0 && db.prepare("SELECT 1 FROM bt_kontakte WHERE herkunft = 'rentman' LIMIT 1").get()) throw new ImportError(LEER);

  const einteilung = einteilen(kontakte, projekte, { jetzt, ortsOrdnerId: idOf(ORTE_ORDNER) });
  const delPersonenVon = db.prepare('DELETE FROM bt_ansprechpartner WHERE kontakt_id = ?');
  const delPerson = db.prepare("DELETE FROM bt_ansprechpartner WHERE herkunft = 'rentman' AND rentman_id = ?");
  const delKontakt = db.prepare('DELETE FROM bt_kontakte WHERE id = ?');
  const findKontakt = db.prepare("SELECT id FROM bt_kontakte WHERE herkunft = 'rentman' AND rentman_id = ?");

  // Nicht mehr übernommene Kontakte, die die App schon hat, samt Ansprechpartnern löschen (ohne CASCADE).
  let kontakteGeloescht = 0;
  let personenGeloescht = 0;
  for (const [rid, e] of einteilung) {
    if (e.uebernehmen) continue;
    const alt = findKontakt.get(rid);
    if (!alt) continue;
    personenGeloescht += delPersonenVon.run(alt.id).changes;
    delKontakt.run(alt.id);
    kontakteGeloescht += 1;
  }

  // In Rentman gelöschte Privatkontakte ohne aktuelles Projekt ebenfalls löschen (die 3-Jahres-Regel gilt auch für sie);
  // in Rentman gelöschte Firmen bleiben markiert stehen.
  const { aktuell } = projektRollen(projekte, jetzt);
  for (const alt of db.prepare("SELECT id, rentman_id FROM bt_kontakte WHERE herkunft = 'rentman' AND art = 'privat'").all()) {
    if (einteilung.has(alt.rentman_id) || aktuell.has(alt.rentman_id)) continue;
    personenGeloescht += delPersonenVon.run(alt.id).changes;
    delKontakt.run(alt.id);
    kontakteGeloescht += 1;
  }

  const ordnerIds = new Map(db.prepare("SELECT id, rentman_id FROM bt_ordner WHERE herkunft = 'rentman'").all().map(r => [r.rentman_id, r.id]));
  const zeilen = [];
  for (const row of kontakte) {
    const e = einteilung.get(Number(row.id));
    if (!e.uebernehmen) continue;
    const { ordner_rid, ...k } = mapKontakt(row);
    zeilen.push({
      ...k,
      ordner_id: ordner_rid ? ordnerIds.get(ordner_rid) || null : null,
      ist_kunde: e.istKunde ? 1 : 0,
      ist_ort: e.istOrt ? 1 : 0,
      suchtext: normSuche([k.name, k.code, k.email, k.telefon, k.plz, k.ort].filter(Boolean).join(' ')),
    });
  }
  const k = schreibeListe(db, 'bt_kontakte', zeilen, { jetzt: zeit, rentman: kontakte.length });
  k.zahlen.geloescht = kontakteGeloescht;
  for (const e of einteilung.values()) if (!e.uebernehmen) zaehleNicht(k.zahlen, e.grund);

  const personZeilen = [];
  const nicht = [];
  for (const row of personen) {
    const p = mapAnsprechpartner(row);
    const e = einteilung.get(p.kontakt_rid);
    if (!e || !e.uebernehmen) { nicht.push([p.rentman_id, GRUND_KONTAKT]); continue; }
    if (!e.mitPersonen) { nicht.push([p.rentman_id, GRUND_FIRMA]); continue; }
    const { kontakt_rid, ...rest } = p;
    personZeilen.push({ ...rest, kontakt_id: k.ids.get(kontakt_rid) });
  }
  for (const [rid] of nicht) personenGeloescht += delPerson.run(rid).changes;
  // In Rentman gelöschte Ansprechpartner von Kontakten ohne aktuelles Projekt löschen statt markieren.
  const personIds = new Set(personen.map(p => Number(p.id)));
  for (const alt of db.prepare(`SELECT p.rentman_id, k.rentman_id AS kontakt_rid FROM bt_ansprechpartner p
    LEFT JOIN bt_kontakte k ON k.id = p.kontakt_id WHERE p.herkunft = 'rentman'`).all()) {
    if (!personIds.has(alt.rentman_id) && !aktuell.has(alt.kontakt_rid)) personenGeloescht += delPerson.run(alt.rentman_id).changes;
  }
  const a = schreibeListe(db, 'bt_ansprechpartner', personZeilen, { jetzt: zeit, rentman: personen.length });
  a.zahlen.geloescht = personenGeloescht;
  for (const [, grund] of nicht) zaehleNicht(a.zahlen, grund);

  return { kontakte: k.zahlen, ansprechpartner: a.zahlen };
}

const kontakte = { name: 'kontakte', holen, schreiben };
module.exports = { kontakte, FELDER };
