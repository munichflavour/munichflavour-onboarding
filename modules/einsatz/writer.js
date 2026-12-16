// Verfügbarkeiten der App nach Rentman schreiben (ei_avail). Zustände: pending (schreiben), error (beim nächsten Lauf
// erneut), unsure (Rentman hat vielleicht schon angelegt: erst in der Liste der Person nachsehen), delete (löschen),
// ok, deleted. Ein POST wird nie blind wiederholt. Fehlertexte ohne Schlüssel.
const MARK = 'Über die Munich-Flavour-App';
const MAX_TRIES = 100;
const same = (a, b) => Date.parse(a) === Date.parse(b);

async function findOwn(R, row) {
  const list = await R.listAvailability(row.crew_id);
  const hit = (list || []).find(x => same(x.start, row.start) && same(x.end, row.end) && String(x.remark || '').startsWith(MARK));
  return hit ? String(hit.id) : null;
}

async function writeOne(db, R, row, at) {
  const set = db.prepare('UPDATE ei_avail SET state = ?, rentman_id = ?, tries = ?, last_error = ?, updated_at = ? WHERE id = ?');
  // Zwischen Lesen und Schreiben kann sich die Antwort geändert haben: immer den aktuellen Stand nehmen.
  const cur = db.prepare('SELECT * FROM ei_avail WHERE id = ?').get(row.id);
  let rid = cur.rentman_id;
  try {
    if (cur.state === 'delete') {
      if (!rid) rid = await findOwn(R, cur);
      if (rid) {
        try { await R.deleteAvailability(rid); } catch (err) { if (err.status !== 404) throw err; }
      }
      set.run('deleted', rid, cur.tries, null, at, cur.id);
      return;
    }
    const body = { start: cur.start, end: cur.end, status: cur.status, remark: cur.remark };
    if (!rid && cur.state === 'unsure') rid = await findOwn(R, cur);
    if (rid) await R.updateAvailability(rid, body);
    else rid = (await R.createAvailability(cur.crew_id, body)).id;
    // Hat sich die Antwort während des Schreibens geändert, bleibt sie pending (nächster Lauf schreibt den neuen Stand).
    const after = db.prepare('SELECT status, remark, state FROM ei_avail WHERE id = ?').get(cur.id);
    const changed = after.status !== cur.status || after.remark !== cur.remark || after.state === 'delete';
    set.run(changed ? (after.state === 'delete' ? 'delete' : 'pending') : 'ok', rid, 0, null, at, cur.id);
  } catch (err) {
    const msg = `${err.message || 'Fehler'}${err.detail ? ` (${err.detail})` : ''}`.slice(0, 300);
    // Unsicher bleibt unsicher, solange keine Rentman-id bekannt ist (auch wenn das Nachsehen selbst scheitert):
    // sonst würde ein späterer Lauf blind neu anlegen.
    const state = cur.state === 'delete' ? 'delete' : !rid && (err.unsicher || cur.state === 'unsure') ? 'unsure' : 'error';
    set.run(state, rid, cur.tries + 1, msg, at, cur.id);
  }
}

// ids: nur diese Einträge (nach einer Antwort sofort), sonst alle offenen.
async function writeAvail(db, R, nowMs, ids = null) {
  const at = new Date(nowMs).toISOString();
  const rows = db.prepare(`SELECT id FROM ei_avail WHERE state IN ('pending','error','unsure','delete') AND tries < ? ORDER BY id`).all(MAX_TRIES)
    .filter(r => !ids || ids.includes(r.id));
  for (const row of rows) await writeOne(db, R, row, at);
  return rows.length;
}

const remarkOf = note => (note ? `${MARK}: ${note}` : MARK);
// Übertragungsstand für Mitarbeiter und Admin. Als Fehler zählt dasselbe wie im Zähler der Startseite (WRITE_ERROR_SQL):
// Fehler, unklar, oder schon einmal vergeblich versucht.
const WRITE_ERROR_SQL = "(state IN ('error','unsure') OR (state IN ('pending','delete') AND tries > 0))";
const syncOf = (state, tries = 0) => (state === 'ok' ? 'ok'
  : state === 'error' || state === 'unsure' || ((state === 'pending' || state === 'delete') && tries > 0) ? 'error' : 'pending');

module.exports = { writeAvail, remarkOf, syncOf, MARK, WRITE_ERROR_SQL };
