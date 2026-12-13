// Import-Teil „lager“: Steuerklassen, Ordner (alle Listen, die der Artikel sind die Gruppen), Artikel, Sets mit
// Inhalt und die Gesamtmenge des Mietmaterials (Summe der Lagerbewegungen; ein Bestandsfeld liefert Rentman nicht).
const { fetchAll, ImportError, LEER } = require('./fetch');
const { mapSteuerklasse, mapOrdner, mapArtikel, mapSetInhalt, normSuche } = require('./map');
const { schreibeListe, pruefeNichtLeer, leereZahlen, zaehleNicht } = require('./schreiben');

const FELDER = {
  '/taxclasses': 'id,name',
  '/folders': 'id,name,parent,order,itemtype',
  '/equipment': 'id,name,code,folder,type,rental_sales,price,unit,taxclass,external_remark,in_archive',
  '/equipmentsetscontent': 'id,parent_equipment,equipment,quantity,order',
  '/stockmovements': 'id,equipment,amount',
};

async function holen(get, { pause, onProgress = () => {} } = {}) {
  const daten = {};
  for (const [path, fields] of Object.entries(FELDER)) {
    onProgress(path);
    daten[path] = await fetchAll(get, path, fields, { pause });
  }
  return daten;
}

// Set-Inhalte werden je Lauf gelöscht und neu geschrieben: ihre id ändert sich jede Nacht, später nie darauf verweisen.
function schreibeSetInhalt(db, inhalte, artikelIds, setRids) {
  const zahlen = leereZahlen(inhalte.length);
  const alt = new Map(db.prepare(`SELECT si.rentman_id, si.set_id, si.artikel_id, si.menge, si.rang FROM bt_set_inhalt si
    JOIN bt_artikel a ON a.id = si.set_id WHERE a.herkunft = 'rentman'`).all().map(r => [r.rentman_id, r]));
  db.prepare("DELETE FROM bt_set_inhalt WHERE set_id IN (SELECT id FROM bt_artikel WHERE herkunft = 'rentman')").run();
  const ins = db.prepare('INSERT INTO bt_set_inhalt (rentman_id, set_id, artikel_id, menge, rang) VALUES (?, ?, ?, ?, ?)');
  for (const i of inhalte) {
    const setId = artikelIds.get(i.set_rid);
    const artikelId = artikelIds.get(i.artikel_rid);
    if (!setId || !setRids.has(i.set_rid) || !artikelId) { zaehleNicht(zahlen, 'Artikel fehlt'); continue; }
    ins.run(i.rentman_id, setId, artikelId, i.menge, i.rang);
    const a = alt.get(i.rentman_id);
    if (!a) zahlen.neu += 1;
    else if (a.set_id === setId && a.artikel_id === artikelId && a.menge === i.menge && a.rang === i.rang) zahlen.unveraendert += 1;
    else zahlen.geaendert += 1;
    alt.delete(i.rentman_id);
  }
  zahlen.geloescht = alt.size;
  return zahlen;
}

function schreiben(db, daten, { jetzt }) {
  const zeit = jetzt.toISOString();
  pruefeNichtLeer(db, 'bt_steuerklassen', daten['/taxclasses'].length);
  pruefeNichtLeer(db, 'bt_ordner', daten['/folders'].length);
  pruefeNichtLeer(db, 'bt_artikel', daten['/equipment'].length);
  // Auch Set-Inhalte und Lagerbewegungen: leer geliefert würden sonst alle Sets leer und alle Mengen 0.
  if (!daten['/equipmentsetscontent'].length && db.prepare(`SELECT 1 FROM bt_set_inhalt si JOIN bt_artikel a ON a.id = si.set_id
    WHERE a.herkunft = 'rentman' AND si.rentman_id IS NOT NULL LIMIT 1`).get()) throw new ImportError(LEER);
  if (!daten['/stockmovements'].length && db.prepare(`SELECT 1 FROM bt_artikel WHERE herkunft = 'rentman' AND verschwunden_am IS NULL
    AND menge > 0 LIMIT 1`).get()) throw new ImportError(LEER);

  const steuer = schreibeListe(db, 'bt_steuerklassen', daten['/taxclasses'].map(mapSteuerklasse), { jetzt: zeit });

  const ordnerZeilen = daten['/folders'].map(mapOrdner);
  const ordner = schreibeListe(db, 'bt_ordner', ordnerZeilen, { jetzt: zeit, nurPruefwert: ['parent_rid'] });
  const setParent = db.prepare('UPDATE bt_ordner SET parent_id = ? WHERE id = ?');
  for (const o of ordnerZeilen) setParent.run(o.parent_rid ? ordner.ids.get(o.parent_rid) || null : null, ordner.ids.get(o.rentman_id));

  const menge = new Map();
  for (const b of daten['/stockmovements']) {
    const rid = Number(String(b.equipment || '').split('/').pop());
    if (rid) menge.set(rid, (menge.get(rid) || 0) + (Number(b.amount) || 0));
  }
  const artikelZeilen = daten['/equipment'].map((row) => {
    const { ordner_rid, steuerklasse_rid, ...a } = mapArtikel(row, menge);
    return {
      ...a,
      ordner_id: ordner_rid ? ordner.ids.get(ordner_rid) || null : null,
      steuerklasse_id: steuerklasse_rid ? steuer.ids.get(steuerklasse_rid) || null : null,
      suchtext: normSuche([a.name, a.code].filter(Boolean).join(' ')),
    };
  });
  const artikel = schreibeListe(db, 'bt_artikel', artikelZeilen, { jetzt: zeit });
  const setRids = new Set(artikelZeilen.filter(a => a.ist_set).map(a => a.rentman_id));
  const setInhalt = schreibeSetInhalt(db, daten['/equipmentsetscontent'].map(mapSetInhalt), artikel.ids, setRids);

  return { steuerklassen: steuer.zahlen, ordner: ordner.zahlen, artikel: artikel.zahlen, set_inhalt: setInhalt };
}

const lager = { name: 'lager', holen, schreiben };
module.exports = { lager, FELDER };
