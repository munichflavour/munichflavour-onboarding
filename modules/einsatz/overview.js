// Admin-Übersicht „Verfügbarkeiten“: je Projekt (oder je Anfrage ohne Projekt) die Antworten aller angefragten Personen,
// aus der App oder aus Rentman, mit Zählern je Tag und dem Stand der Übertragung nach Rentman.
const { splitDays } = require('./days');
const { syncOf } = require('./writer');

const RECENT_MS = 2 * 24 * 3600 * 1000;
// Zählt als Übertragungsfehler: Fehler, unklar, oder schon einmal vergeblich versucht.
const WRITE_ERROR_SQL = "(state IN ('error','unsure') OR (state IN ('pending','delete') AND tries > 0))";

function overview(db, nowMs) {
  const since = new Date(nowMs - RECENT_MS).toISOString();
  const invs = db.prepare('SELECT * FROM ei_invitations WHERE gone = 0 AND end >= ? ORDER BY start, id').all(since);
  const groups = new Map();
  for (const inv of invs) {
    const key = inv.project_id ? `p:${inv.project_id}` : `o:${inv.start}|${inv.end}`;
    if (!groups.has(key)) groups.set(key, { key, name: inv.project_name || null, number: inv.project_number || null, fn: inv.function_name || null,
      start: inv.start, end: inv.end, expiration: inv.expiration || null, invs: [] });
    const g = groups.get(key);
    if (inv.start < g.start) g.start = inv.start;
    if (inv.end > g.end) g.end = inv.end;
    if (inv.expiration && (!g.expiration || inv.expiration > g.expiration)) g.expiration = inv.expiration;
    g.invs.push(inv);
  }
  const userOf = db.prepare('SELECT full_name FROM users WHERE rentman_crew_id = ? AND left_at IS NULL');
  const crewName = db.prepare('SELECT name FROM ea_crew WHERE id = ?');
  const answersOf = db.prepare(`SELECT a.day, a.answer, a.note, a.answered_at, v.state FROM ei_answers a LEFT JOIN ei_avail v ON v.id = a.avail_id
    WHERE a.invitation_id = ? ORDER BY a.day`);
  return [...groups.values()].map(g => {
    const dayMap = new Map();
    const people = g.invs.map(inv => {
      const u = userOf.get(inv.crew_id), c = crewName.get(inv.crew_id);
      const days = splitDays(inv.start, inv.end);
      for (const d of days) if (!dayMap.has(d.day)) dayMap.set(d.day, { day: d.day, start: d.start, end: d.end, yes: 0, no: 0, open: 0 });
      const app = answersOf.all(inv.id);
      let answers, note = null, at = null, sync = null;
      if (app.length) {
        answers = days.map(d => { const a = app.find(x => x.day === d.day); return { day: d.day, answer: a ? a.answer : null, source: 'app' }; });
        note = app.find(a => a.note)?.note || null;
        at = app.reduce((m, a) => (a.answered_at > m ? a.answered_at : m), '');
        const states = app.map(a => syncOf(a.state));
        sync = states.includes('error') ? 'error' : states.includes('pending') ? 'pending' : 'ok';
      } else {
        answers = days.map(d => ({ day: d.day, answer: inv.rentman_answer || null, source: inv.rentman_answer ? 'rentman' : null }));
        at = inv.rentman_answered_at || null;
      }
      for (const a of answers) {
        const d = dayMap.get(a.day);
        if (a.answer === 'yes') d.yes++; else if (a.answer === 'no') d.no++; else d.open++;
      }
      return { name: (u && u.full_name) || (c && c.name) || 'Unbekannt', hasAccount: !!u, answers, note, at: at || null, sync };
    }).sort((a, b) => a.name.localeCompare(b.name, 'de'));
    const days = [...dayMap.values()].sort((a, b) => a.day.localeCompare(b.day));
    // Gesamt je Person: kann (an mindestens einem Tag ja), nicht (an allen Tagen nein), offen (noch keine Antwort).
    const total = { yes: 0, no: 0, open: 0 };
    for (const p of people) {
      if (p.answers.some(a => a.answer === 'yes')) total.yes++;
      else if (p.answers.length && p.answers.every(a => a.answer === 'no')) total.no++;
      else total.open++;
    }
    return { key: g.key, name: g.name, number: g.number, fn: g.fn, start: g.start, end: g.end, expiration: g.expiration, total, days, people };
  });
}

const writeErrors = db => db.prepare(`SELECT COUNT(*) n FROM ei_avail WHERE ${WRITE_ERROR_SQL}`).get().n;
const resetTries = db => db.prepare(`UPDATE ei_avail SET tries = 0 WHERE ${WRITE_ERROR_SQL}`).run();

module.exports = { overview, writeErrors, resetTries };
