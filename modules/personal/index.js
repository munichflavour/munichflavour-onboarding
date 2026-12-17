// Personalakte: Admin-Bereich „Personal“ (nur mit Freigabe), „Meine Unterlagen“ für Mitarbeiter, Erinnerungen.
// Entwurf: docs/superpowers/specs/2026-12-16-personalakte-design.md
const path = require('path');
const { createStore, Invalid, EMPLOYMENTS } = require('./store');
const { createReminders } = require('./reminders');
const R = require('./rules');

// Heute in Berlin als YYYY-MM-DD.
const berlinDay = date => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);

// opts: requireAuth, requireAdmin, mayPersonal(userId), uploadsDir, sendInline(res, file, name),
// push: { admins(title, body, url), user(userId, title, body, url) },
// programs: { list: { key: Titel }, of(userId) → [key] } für den Bereich „Programme“ der Akte
function mount(app, db, { requireAuth, requireAdmin, mayPersonal, uploadsDir, sendInline, push = {}, programs = { list: {}, of: () => [] } }) {
  const store = createStore(db, uploadsDir);
  const today = () => berlinDay((app.locals.personalNow || (() => new Date()))());
  // to: 'admins' oder { user: id }. In Tests fängt app.locals.personalPush alle Meldungen ab.
  const send = (to, title, body, url) => {
    const test = app.locals.personalPush;
    const fn = test ? () => test(to, title, body, url)
      : to === 'admins' ? () => push.admins && push.admins(title, body, url)
        : () => push.user && push.user(to.user, title, body, url);
    return Promise.resolve().then(fn).catch(err => console.error('Personalakte: Push fehlgeschlagen', err.message));
  };
  const nameOf = req => (db.prepare('SELECT full_name FROM users WHERE id = ?').get(req.session.userId) || {}).full_name || 'Admin';
  const fail = (res, err) => {
    if (err instanceof Invalid) return res.status(400).json({ error: err.message });
    console.error('Personalakte:', err);
    return res.status(500).json({ error: 'Das hat nicht geklappt. Bitte noch einmal versuchen.' });
  };
  const noStore = (req, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); };

  // ---- Admin ----
  const guard = [requireAdmin, noStore, (req, res, next) => (mayPersonal(req.session.userId) ? next() : res.status(403).json({ error: 'Kein Zugriff' }))];
  const employee = (req, res) => {
    const u = store.userRow(req.params.id);
    if (!u) res.status(404).json({ error: 'Nicht gefunden' });
    return u || null;
  };
  // Überstunden-Stand mit den letzten Änderungen (bis es die Stundenerfassung gibt, gepflegt in der Akte).
  const overtimeOf = id => {
    const row = db.prepare('SELECT hours, updated_at FROM overtime_balances WHERE user_id = ?').get(id);
    if (!row) return null;
    const history = db.prepare('SELECT hours, note, created_at FROM overtime_history WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT 20').all(id);
    return { ...row, history };
  };
  const hintOut = h => ({ code: h.code, level: h.level, text: h.text });

  function listRows() {
    const day = today();
    const users = db.prepare(`SELECT id, full_name name, is_new, left_at, created_at FROM users WHERE role = 'employee' ORDER BY full_name COLLATE NOCASE`).all();
    const active = [];
    const former = [];
    for (const u of users) {
      if (u.left_at) { former.push({ id: u.id, name: u.name, left_at: u.left_at }); continue; }
      const profile = store.profileRow(u.id) || {};
      const wage = R.currentWage(store.wagesOf(u.id), day);
      active.push({ id: u.id, name: u.name, is_new: !!u.is_new, employment: profile.employment || null,
        wage: wage ? wage.cents : null, license_has: store.hasLicense(profile), licenseClasses: R.classesOf(profile), hints: store.hints(u.id, day, u).map(hintOut),
        selfChange: store.selfChangeOf(profile) });
    }
    return { active, former };
  }

  app.get('/api/admin/personal', guard, (req, res) => res.json({ ...listRows(), employments: EMPLOYMENTS, kinds: R.UPLOAD_KINDS }));
  app.get('/api/admin/personal/count', guard, (req, res) => res.json({ count: listRows().active.filter(u => u.hints.length).length }));

  app.get('/api/admin/personal/:id', guard, (req, res) => {
    const u = employee(req, res);
    if (!u) return;
    const day = today();
    res.json({
      user: { id: u.id, name: u.name, is_new: !!u.is_new, left_at: u.left_at, created_at: u.created_at },
      profile: store.publicProfile(store.profileRow(u.id)),
      wages: store.wagesOf(u.id),
      currentWage: R.currentWage(store.wagesOf(u.id), day),
      minimumWage: R.minimumWage(day),
      docs: store.docsOf(u.id).map(store.publicDoc),
      hints: store.hints(u.id, day, u).map(hintOut),
      log: store.logOf(u.id),
      programs: { granted: programs.of(u.id), available: Object.entries(programs.list).map(([key, title]) => ({ key, title })) },
      overtime: overtimeOf(u.id),
      selfChange: store.selfChangeOf(store.profileRow(u.id)),
      employments: EMPLOYMENTS, kinds: R.UPLOAD_KINDS, today: day,
    });
  });

  app.put('/api/admin/personal/:id/profile', guard, (req, res) => {
    const u = employee(req, res);
    if (!u) return;
    try { store.saveProfile(u.id, req.body || {}, nameOf(req)); res.json({ ok: true }); } catch (err) { fail(res, err); }
  });

  // „Gesehen“ nimmt das Schild „Angaben geändert“ weg (für alle Admins).
  app.post('/api/admin/personal/:id/angaben-gesehen', guard, (req, res) => {
    const u = employee(req, res);
    if (!u) return;
    store.markSelfChangeSeen(u.id, nameOf(req));
    res.json({ ok: true });
  });

  app.post('/api/admin/personal/:id/wages', guard, (req, res) => {
    const u = employee(req, res);
    if (!u) return;
    try { res.json({ id: store.addWage(u.id, req.body || {}, nameOf(req)) }); } catch (err) { fail(res, err); }
  });
  app.delete('/api/admin/personal/:id/wages/:wid', guard, (req, res) => {
    const u = employee(req, res);
    if (!u) return;
    if (!store.deleteWage(u.id, req.params.wid, nameOf(req))) return res.status(404).json({ error: 'Nicht gefunden' });
    res.json({ ok: true });
  });

  app.post('/api/admin/personal/:id/docs', guard, (req, res, next) => (employee(req, res) ? next() : null), store.receive, (req, res) => {
    try { res.json({ id: store.addDoc(Number(req.params.id), req.file, req.body || {}, nameOf(req), false) }); } catch (err) { fail(res, err); }
  });
  app.put('/api/admin/personal/:id/docs/:did', guard, (req, res) => {
    const u = employee(req, res);
    if (!u) return;
    try {
      if (!store.updateDoc(u.id, req.params.did, req.body || {}, nameOf(req))) return res.status(404).json({ error: 'Nicht gefunden' });
      res.json({ ok: true });
    } catch (err) { fail(res, err); }
  });
  app.delete('/api/admin/personal/:id/docs/:did', guard, (req, res) => {
    const u = employee(req, res);
    if (!u) return;
    if (!store.deleteDoc(u.id, req.params.did, nameOf(req))) return res.status(404).json({ error: 'Nicht gefunden' });
    res.json({ ok: true });
  });
  app.get('/api/admin/personal/:id/docs/:did/file', guard, (req, res) => {
    const d = store.docFile(req.params.id, req.params.did);
    if (!d) return res.status(404).json({ error: 'Nicht gefunden' });
    if (!d.seen_at) db.prepare("UPDATE personal_docs SET seen_at = datetime('now') WHERE id = ?").run(d.id);
    sendInline(res, path.join(uploadsDir, path.basename(d.stored_name)), d.original_name || `dokument${path.extname(d.stored_name)}`);
  });

  // ---- Mitarbeiter: Meine Unterlagen ----
  const mine = [requireAuth, noStore, (req, res, next) => (req.session.role === 'employee' ? next() : res.status(403).json({ error: 'Kein Zugriff' }))];

  app.get('/api/me/unterlagen', mine, (req, res) => {
    const id = req.session.userId;
    const day = today();
    const profile = store.publicProfile(store.profileRow(id));
    if (profile) { delete profile.notes; delete profile.werk_new; }
    const wages = store.wagesOf(id).map(({ valid_from, cents }) => ({ valid_from, cents }));
    res.json({
      profile, wages, currentWage: R.currentWage(wages, day),
      docs: store.docsOf(id).map(store.publicDoc).map(({ seen_at, ...d }) => d),
      hints: store.hints(id, day).filter(h => h.forEmployee).map(h => ({ code: h.code, level: h.level, text: h.meText })),
      employments: EMPLOYMENTS, kinds: R.UPLOAD_KINDS, today: day,
    });
  });

  app.post('/api/me/unterlagen', mine, store.receive, (req, res) => {
    const id = req.session.userId;
    const name = nameOf(req);
    try {
      const docId = store.addDoc(id, req.file, req.body || {}, name, true);
      send('admins', 'Neue Unterlage', `${name}: ${R.KINDS[req.body.kind]}`, `/personal.html#${id}`);
      res.json({ id: docId });
    } catch (err) { fail(res, err); }
  });

  // Anschrift, Telefon und E-Mail selbst ändern. Bei echter Änderung Push an Admins mit Freigabe Personal.
  app.put('/api/me/angaben', mine, (req, res) => {
    const id = req.session.userId;
    const name = nameOf(req);
    try {
      const changed = store.saveOwn(id, req.body || {}, name);
      if (changed.length) send('admins', 'Angaben geändert', `${name}: ${changed.join(', ')}`, `/personal.html#${id}`);
      res.json({ ok: true, changed });
    } catch (err) { fail(res, err); }
  });

  app.get('/api/me/unterlagen/:did/file', mine, (req, res) => {
    const d = store.docFile(req.session.userId, req.params.did);
    if (!d) return res.status(404).json({ error: 'Nicht gefunden' });
    sendInline(res, path.join(uploadsDir, path.basename(d.stored_name)), d.original_name || `dokument${path.extname(d.stored_name)}`);
  });

  const reminders = createReminders(db, { store, today, send });
  app.locals.personalReminders = reminders;
  return { store, reminders };
}

module.exports = { mount, berlinDay };
