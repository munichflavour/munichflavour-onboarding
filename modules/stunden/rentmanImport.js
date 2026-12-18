// Zeiteinträge aus Rentman in die Stundenerfassung übernehmen (Knopf „Aus Rentman übernehmen“ je Monat).
// Entwurf: docs/superpowers/specs/2026-12-18-stunden-rentman-import-design.md
// Mehrfach ausführbar: st_import merkt je Rentman-Eintrag den App-Eintrag, eine Prüfsumme der übernommenen Werte und den
// Inhalt des App-Eintrags danach (entry_sig). In der App geänderte oder gelöschte Einträge bleiben, wie sie sind.
const R = require('./rules');
const { berlin } = require('../eventabschluss/logic');
const { Conflict } = require('./store');

const LABEL_MAX = 60;
const MIN_WORD = 3;
// Häufige Wörter in Kommentaren und Namen, die kein Event erkennen lassen.
const FUELL = new Set(['event', 'events', 'tag', 'tage', 'und', 'der', 'die', 'das', 'den', 'dem', 'des', 'für', 'fuer', 'von', 'vom',
  'bei', 'mit', 'the', 'and', 'gmbh', 'mbh', 'aufbau', 'abbau', 'schicht']);

const idOf = ref => (ref === null || ref === undefined ? null : String(ref).split('/').pop() || null);
// Kommentar aus Rentman: HTML und Entitäten raus, Leerzeichen zusammenfassen.
function cleanRemark(html) {
  return String(html || '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/&quot;/gi, '"').replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ').trim();
}
// Inhalt eines App-Eintrags zum Vergleich (geändert in der App, wenn er abweicht).
const sigOf = e => JSON.stringify([e.user_id, e.day, e.start_at, e.end_at, e.pause_min, e.kind, e.project_id, e.label]);
const words = text => new Set(String(text || '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(w => w.length >= MIN_WORD && !FUELL.has(w)));

// store: createStore(...). Liefert run({ month, rows, workTypes, by }) für eine Transaktion.
function createImport(db, store, { now }) {
  const dayText = day => `${day.slice(8, 10)}.${day.slice(5, 7)}.`;
  const span = (s, e) => `${berlin(s).hm} bis ${berlin(e).hm}`;
  const crewName = crewId => {
    const c = db.prepare('SELECT name FROM ea_crew WHERE id = ?').get(String(crewId));
    return c && c.name ? c.name : `Rentman-Person ${crewId}`;
  };
  const userOfCrew = crewId => db.prepare("SELECT id, full_name FROM users WHERE rentman_crew_id = ? AND role = 'employee'").get(String(crewId)) || null;

  // Event zum Eintrag: Einteilung mit der größten Überschneidung, sonst ein Event an diesem Tag, dessen Name, Kunde oder
  // Ort im Kommentar vorkommt (eindeutig, die meisten gemeinsamen Wörter). Sonst null.
  function eventFor(crewId, startMs, endMs, day, remark) {
    let best = null;
    const rows = db.prepare(`SELECT a.project_id, a.start, a.end FROM ea_assignments a JOIN ea_events e ON e.project_id = a.project_id
      WHERE a.crew_id = ? AND e.confirmed_seen = 1 AND e.cancelled = 0 AND e.gone = 0 AND a.start < ? AND a.end > ?`)
      .all(String(crewId), new Date(endMs).toISOString(), new Date(startMs).toISOString());
    for (const a of rows) {
      const overlap = Math.min(endMs, Date.parse(a.end)) - Math.max(startMs, Date.parse(a.start));
      if (!best || overlap > best.overlap) best = { projectId: a.project_id, overlap };
    }
    if (best) return best.projectId;
    const said = words(remark);
    if (!said.size) return null;
    const hits = db.prepare(`SELECT project_id, name, customer_name, location_name FROM ea_events
      WHERE confirmed_seen = 1 AND cancelled = 0 AND gone = 0 AND first_start IS NOT NULL AND last_end IS NOT NULL`).all()
      .filter(e => { const p = store.pickableEvent(e.project_id); return p && day >= p.day && day <= p.lastDay; })
      .map(e => {
        const known = words([e.name, e.customer_name, e.location_name].join(' '));
        return { projectId: e.project_id, n: [...said].filter(w => known.has(w)).length };
      })
      .filter(h => h.n > 0)
      .sort((a, b) => b.n - a.n);
    if (!hits.length || (hits[1] && hits[1].n === hits[0].n)) return null;
    return hits[0].projectId;
  }

  function run({ month, rows, workTypes, by }) {
    const nowMs = now();
    const out = { neu: 0, angepasst: 0, entfernt: 0, unveraendert: 0, uebersprungen: [], ohneKonto: [], andereArten: 0 };
    const skip = (name, day, grund) => out.uebersprungen.push({ name, day, grund });
    const ohne = new Set();
    const seen = new Set();
    const getImp = db.prepare('SELECT * FROM st_import WHERE rentman_id = ?');
    const putImp = db.prepare(`INSERT OR REPLACE INTO st_import (rentman_id, entry_id, user_id, month, hash, entry_sig, at)
      VALUES (?, ?, ?, ?, ?, ?, ?)`);
    const logIt = (userId, entryId, day, detail) =>
      store.log(userId, entryId, R.monthOf(day), 'rentman', null, by.name, nowMs, { byId: by.id, detail });
    const OVER = 'Überschneidet sich mit einem anderen Eintrag.';

    // Schritt 1: Rentman-Zeilen lesen und prüfen (noch ohne zu schreiben).
    const items = [];
    for (const r of rows || []) {
      if (!r || r.id === undefined || r.id === null) continue;
      const startMs = Date.parse(r.start), endMs = Date.parse(r.end);
      if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) continue;
      const day = berlin(startMs).day;
      if (R.monthOf(day) !== month) continue;
      if (!workTypes.has(String(idOf(r.leavetype)))) { out.andereArten += 1; continue; }
      const crewId = idOf(r.crewmember);
      const user = crewId ? userOfCrew(crewId) : null;
      if (!user) { if (crewId) ohne.add(crewName(crewId)); continue; }
      if (r.status === 'rejected') { skip(user.full_name, day, 'In Rentman abgelehnt.'); continue; }
      const rid = String(r.id);
      seen.add(rid);
      const gross = Math.round((endMs - startMs) / 60000);
      const given = Math.max(0, Math.round((Number(r.break_duration) || 0) / 60));
      const pauseMin = Math.max(given, R.minPause(gross));
      if (gross <= 0 || gross > 1440 || pauseMin >= gross) { skip(user.full_name, day, 'Die Zeiten in Rentman passen nicht.'); continue; }
      const remark = cleanRemark(r.remark);
      const projectId = eventFor(crewId, startMs, endMs, day, remark);
      const label = remark.slice(0, LABEL_MAX).trim();
      const t = { startAt: new Date(startMs).toISOString(), endAt: new Date(endMs).toISOString() };
      const fields = { day, pauseMin, kind: projectId ? 'event' : 'sonstiges', projectId: projectId ? String(projectId) : null,
        label: label || (projectId ? null : 'Aus Rentman') };
      const hash = JSON.stringify([user.id, t.startAt, t.endAt, fields.pauseMin, fields.kind, fields.projectId, fields.label]);
      items.push({ rid, user, day, t, fields, hash, what: `${dayText(day)}, ${span(startMs, endMs)}` });
    }

    // Eine Antwort ohne eine einzige Arbeitszeit, obwohl schon übernommen wurde, ist eher ein Lesefehler als ein leerer Monat.
    if (!seen.size && db.prepare('SELECT 1 FROM st_import WHERE month = ?').get(month)) {
      throw new Conflict(`Rentman liefert für ${store.monthName(month)} keine Arbeitszeiten. Es wurde nichts geändert.`);
    }

    // Anpassen oder anlegen. final: bei Überschneidung überspringen, sonst später noch einmal versuchen.
    function apply(it, final) {
      const { rid, user, day, t, fields, hash, what } = it;
      const imp = getImp.get(rid);
      const blocked = excludeId => {
        if (!store.overlaps(user.id, t.startAt, t.endAt, excludeId)) return false;
        if (final) skip(user.full_name, day, OVER);
        return true;
      };
      if (imp) {
        const entry = store.entryById(imp.entry_id);
        if (!entry) { if (imp.hash !== hash) skip(user.full_name, day, 'In der App gelöscht, bleibt gelöscht.'); else out.unveraendert += 1; return true; }
        if (sigOf(entry) !== imp.entry_sig) {
          if (imp.hash !== hash) skip(user.full_name, day, 'In der App geändert, bleibt so.'); else out.unveraendert += 1;
          return true;
        }
        if (imp.hash === hash && entry.user_id === user.id) { out.unveraendert += 1; return true; }
        if (entry.user_id !== user.id) { skip(user.full_name, day, OVER); return true; }
        if (blocked(entry.id)) return final;
        store.updateEntry(entry.id, t, fields, nowMs);
        putImp.run(rid, entry.id, user.id, month, hash, sigOf(store.entryById(entry.id)), new Date(nowMs).toISOString());
        logIt(user.id, entry.id, day, `Aus Rentman angepasst: ${what}`);
        out.angepasst += 1;
        return true;
      }
      if (blocked(null)) return final;
      const entryId = store.insertEntry(user.id, t, fields, by.id, nowMs);
      putImp.run(rid, entryId, user.id, month, hash, sigOf(store.entryById(entryId)), new Date(nowMs).toISOString());
      logIt(user.id, entryId, day, `Aus Rentman übernommen: ${what}`);
      out.neu += 1;
      return true;
    }

    db.transaction(() => {
      // Schritt 2: In Rentman nicht mehr vorhanden (oder keine Arbeitszeit mehr): unveränderte Einträge zuerst entfernen,
      // damit ein neuer Rentman-Eintrag am selben Platz gleich übernommen wird.
      for (const imp of db.prepare('SELECT * FROM st_import WHERE month = ?').all(month)) {
        if (seen.has(imp.rentman_id)) continue;
        const entry = store.entryById(imp.entry_id);
        db.prepare('DELETE FROM st_import WHERE rentman_id = ?').run(imp.rentman_id);
        if (!entry) continue;
        const name = store.nameOf(entry.user_id) || '';
        if (sigOf(entry) !== imp.entry_sig) { skip(name, entry.day, 'In Rentman gelöscht, in der App geändert: bleibt.'); continue; }
        store.deleteEntry(entry.id);
        logIt(entry.user_id, entry.id, entry.day, `In Rentman gelöscht, entfernt: ${dayText(entry.day)}, ${span(Date.parse(entry.start_at), Date.parse(entry.end_at))}`);
        out.entfernt += 1;
      }
      // Schritt 3: anpassen und anlegen; was an einer Überschneidung hängt, nach den anderen noch einmal.
      const later = items.filter(it => !apply(it, false));
      for (const it of later) apply(it, true);
    })();
    out.ohneKonto = [...ohne].sort((a, b) => a.localeCompare(b, 'de'));
    out.uebersprungen.sort((a, b) => a.day.localeCompare(b.day) || a.name.localeCompare(b.name, 'de'));
    return out;
  }

  return { run };
}

module.exports = { createImport, cleanRemark, words };
