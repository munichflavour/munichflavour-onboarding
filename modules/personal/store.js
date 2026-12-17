// Datenzugriff und Prüfungen der Personalakte, gemeinsam für Admin- und Mitarbeiter-Routen.
const fs = require('fs');
const path = require('path');
const { repairName } = require('../../lib/dateiname');
const crypto = require('crypto');
const multer = require('multer');
const R = require('./rules');

const EMPLOYMENTS = { minijob: 'Minijob', werkstudent: 'Werkstudent', teilzeit: 'Teilzeit', vollzeit: 'Vollzeit', aushilfe: 'Aushilfe' };
const LICENSE_CLASSES = ['B', 'BE', 'C1', 'C1E', 'C', 'CE'];
const FILE_TYPES = ['.pdf', '.jpg', '.jpeg', '.png', '.webp', '.heic'];
const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

// Textfelder der Angaben mit Beschriftung (für den Verlauf) und Höchstlänge.
const TEXT_FIELDS = {
  street: ['Anschrift', 200], zip: ['Anschrift', 10], city: ['Anschrift', 100], phone: ['Telefon', 50], email: ['E-Mail', 200],
  clothing_size: ['Kleidergröße', 20],
  license_other: ['Führerschein', 200], notes: ['Notizen', 5000],
};
// Diese Angaben ändern Mitarbeiter selbst (Meine Unterlagen), alles andere nur Admins mit Freigabe.
const SELF_FIELDS = ['street', 'zip', 'city', 'phone', 'email'];
const SELF_LABELS = ['Anschrift', 'Telefon', 'E-Mail'];
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DATE_FIELDS = {
  birth_date: 'Geburtsdatum', entry_date: 'Eintritt',
};

class Invalid extends Error {}
const validDate = v => DATE.test(v) && !Number.isNaN(new Date(`${v}T00:00:00Z`).getTime())
  && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v;

// Leer heißt „kein Datum“ (null). Anderes als YYYY-MM-DD ist ein Fehler.
function dateOrNull(value, label) {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string' || !validDate(value)) throw new Invalid(`${label}: Datum ungültig.`);
  return value;
}

function createStore(db, uploadsDir) {
  const userRow = id => db.prepare(`SELECT id, full_name name, is_new, left_at, created_at FROM users WHERE id = ? AND role = 'employee'`).get(id);
  const profileRow = id => db.prepare('SELECT * FROM personal_profiles WHERE user_id = ?').get(id) || null;
  const wagesOf = id => db.prepare('SELECT id, valid_from, cents, by_name, at FROM personal_wages WHERE user_id = ? ORDER BY valid_from DESC, id DESC').all(id);
  const docsOf = id => db.prepare(`SELECT id, kind, title, doc_date, valid_until, original_name, size, by_name, by_self, at, seen_at, stored_name
    FROM personal_docs WHERE user_id = ? ORDER BY COALESCE(doc_date, substr(at, 1, 10)) DESC, id DESC`).all(id);
  const logOf = id => db.prepare('SELECT at, by_name, text FROM personal_log WHERE user_id = ? ORDER BY id DESC LIMIT 200').all(id);
  const log = (userId, byName, text) => db.prepare('INSERT INTO personal_log (user_id, by_name, text) VALUES (?, ?, ?)').run(userId, byName, text);

  const hints = (id, day, user = userRow(id)) => R.hintsFor({ user, profile: profileRow(id), docs: docsOf(id), wages: wagesOf(id) }, day);

  const publicDoc = ({ stored_name, ...d }) => ({ ...d, by_self: !!d.by_self, kindName: R.KINDS[d.kind] || d.kind });
  // Führerschein: nur Ja/Nein und Klassen. Ablaufdatum und Prüfung von früher bleiben in der Tabelle, werden aber nicht
  // mehr gezeigt. Ohne gespeichertes Ja/Nein gilt eine eingetragene Klasse als Ja (Stand vor der Umstellung).
  const hasLicense = p => (p.license_has === 1 ? true : p.license_has === 0 ? false
    : (R.classesOf(p).length || p.license_other ? true : null));
  const publicProfile = p => {
    if (!p) return null;
    const { license_valid_until, license_checked_at, self_changed, self_changed_at, ...rest } = p;
    return { ...rest, werk_new: !!p.werk_new, license_has: hasLicense(p), license_classes: R.classesOf(p) };
  };

  // Angaben aus dem Formular prüfen; nur übergebene Felder ändern sich. Liefert die Beschriftungen der geänderten Teile.
  function saveProfile(userId, body, byName, { self = false } = {}) {
    const before = profileRow(userId) || {};
    const next = {};
    for (const [k, [, max]] of Object.entries(TEXT_FIELDS)) {
      if (body[k] === undefined) continue;
      if (body[k] !== null && typeof body[k] !== 'string') throw new Invalid('Ungültige Eingabe.');
      const v = (body[k] || '').trim();
      if (v.length > max) throw new Invalid(`${TEXT_FIELDS[k][0]}: zu lang.`);
      next[k] = v || null;
    }
    for (const [k, label] of Object.entries(DATE_FIELDS)) if (body[k] !== undefined) next[k] = dateOrNull(body[k], label);
    if (body.employment !== undefined) {
      if (body.employment && !Object.hasOwn(EMPLOYMENTS, body.employment)) throw new Invalid('Unbekannte Beschäftigungsart.');
      next.employment = body.employment || null;
      // Wird jemand später Werkstudent, gilt er für die Immatrikulation als neu; wer es nicht mehr ist, nicht.
      if (next.employment === 'werkstudent' && before.employment && before.employment !== 'werkstudent') next.werk_new = 1;
      if (next.employment !== 'werkstudent') next.werk_new = 0;
    }
    if (body.license_has !== undefined) {
      if (body.license_has !== null && typeof body.license_has !== 'boolean') throw new Invalid('Führerschein: bitte Ja oder Nein wählen.');
      next.license_has = body.license_has === null ? null : body.license_has ? 1 : 0;
    }
    if (body.license_classes !== undefined) {
      const list = body.license_classes;
      if (!Array.isArray(list) || list.some(c => !LICENSE_CLASSES.includes(c))) throw new Invalid('Unbekannte Führerscheinklasse.');
      next.license_classes = JSON.stringify(LICENSE_CLASSES.filter(c => list.includes(c)));
    }
    // Kein Führerschein: Klassen und Hinweis leeren.
    if (next.license_has === 0) { next.license_classes = '[]'; next.license_other = null; }
    let isNew;
    if (body.is_new !== undefined) {
      if (typeof body.is_new !== 'boolean') throw new Invalid('Bitte wählen: Neu im Team oder Schon länger dabei.');
      isNew = body.is_new ? 1 : 0;
    }
    const changed = new Set();
    for (const [k, v] of Object.entries(next)) {
      if ((before[k] ?? null) === v || k === 'werk_new') continue;
      if (k === 'license_classes' && R.classesOf(before).join() === R.classesOf(next).join()) continue;
      changed.add(TEXT_FIELDS[k] ? TEXT_FIELDS[k][0] : DATE_FIELDS[k] || (k === 'employment' ? 'Beschäftigungsart' : 'Führerschein'));
    }
    db.transaction(() => {
      db.prepare('INSERT OR IGNORE INTO personal_profiles (user_id) VALUES (?)').run(userId);
      const keys = Object.keys(next);
      if (keys.length) {
        db.prepare(`UPDATE personal_profiles SET ${keys.map(k => `${k} = @${k}`).join(', ')}, updated_at = datetime('now') WHERE user_id = @user_id`)
          .run({ ...next, user_id: userId });
      }
      if (isNew !== undefined) {
        const was = db.prepare('SELECT is_new FROM users WHERE id = ?').get(userId).is_new;
        if (was !== isNew) {
          db.prepare('UPDATE users SET is_new = ? WHERE id = ?').run(isNew, userId);
          log(userId, byName, isNew ? 'Als „Neu im Team“ markiert' : 'Als „Schon länger dabei“ markiert');
        }
      }
      if (changed.size) log(userId, byName, `Angaben geändert${self ? ' (selbst)' : ''}: ${[...changed].join(', ')}`);
    })();
    return [...changed];
  }

  // Mitarbeiter ändert eigene Angaben: nur SELF_FIELDS, andere Felder im Formular zählen nicht. Geänderte Teile kommen
  // zum Schild „Angaben geändert“ dazu (feste Reihenfolge, ohne Doppelte). Liefert die geänderten Teile.
  function saveOwn(userId, body, byName) {
    const own = {};
    for (const k of SELF_FIELDS) {
      if (body[k] === undefined) continue;
      if (body[k] !== null && typeof body[k] !== 'string') throw new Invalid('Ungültige Eingabe.');
      own[k] = body[k];
    }
    const email = (own.email || '').trim();
    if (email && !EMAIL.test(email)) throw new Invalid('E-Mail: bitte eine gültige Adresse eingeben, z. B. name@beispiel.de.');
    const zip = (own.zip || '').trim();
    if (zip && !/^\d+$/.test(zip)) throw new Invalid('PLZ: bitte nur Ziffern eingeben.');
    return db.transaction(() => {
      const changed = saveProfile(userId, own, byName, { self: true });
      if (changed.length) {
        const before = JSON.parse((profileRow(userId) || {}).self_changed || '[]');
        const fields = SELF_LABELS.filter(l => before.includes(l) || changed.includes(l));
        db.prepare("UPDATE personal_profiles SET self_changed = ?, self_changed_at = datetime('now') WHERE user_id = ?").run(JSON.stringify(fields), userId);
      }
      return changed;
    })();
  }

  // Schild „Angaben geändert“: { fields, at } oder null.
  const selfChangeOf = p => (p && p.self_changed_at ? { fields: JSON.parse(p.self_changed || '[]'), at: p.self_changed_at } : null);
  function markSelfChangeSeen(userId, byName) {
    const r = db.prepare('UPDATE personal_profiles SET self_changed = NULL, self_changed_at = NULL WHERE user_id = ? AND self_changed_at IS NOT NULL').run(userId);
    if (r.changes) log(userId, byName, 'Geänderte Angaben gesehen');
  }

  function addWage(userId, body, byName) {
    const validFrom = dateOrNull(body.valid_from, 'Gültig ab');
    if (!validFrom) throw new Invalid('Bitte angeben, ab wann der Lohn gilt.');
    const raw = typeof body.euro === 'number' ? String(body.euro) : String(body.euro || '').trim().replace(',', '.');
    if (!/^\d{1,4}(\.\d{1,2})?$/.test(raw)) throw new Invalid('Stundenlohn in Euro angeben, z. B. 14,60.');
    const cents = Math.round(Number(raw) * 100);
    if (!(cents > 0)) throw new Invalid('Stundenlohn in Euro angeben, z. B. 14,60.');
    const id = db.transaction(() => {
      const r = db.prepare('INSERT INTO personal_wages (user_id, valid_from, cents, by_name) VALUES (?, ?, ?, ?)').run(userId, validFrom, cents, byName);
      log(userId, byName, `Lohn ab ${R.de(validFrom)}: ${R.euro(cents)}`);
      return Number(r.lastInsertRowid);
    })();
    return id;
  }

  function deleteWage(userId, wageId, byName) {
    const w = db.prepare('SELECT * FROM personal_wages WHERE id = ? AND user_id = ?').get(wageId, userId);
    if (!w) return false;
    db.transaction(() => {
      db.prepare('DELETE FROM personal_wages WHERE id = ?').run(w.id);
      log(userId, byName, `Lohn ab ${R.de(w.valid_from)} (${R.euro(w.cents)}) gelöscht`);
    })();
    return true;
  }

  // Angaben zu einem Dokument: Art, Bezeichnung (Pflicht bei Sonstiges), Datum (Pflicht bei Hygiene), gültig bis
  // (Pflicht bei Immatrikulation).
  function docFields(body, kinds = R.UPLOAD_KINDS) {
    const kind = body.kind;
    if (!Object.hasOwn(kinds, kind)) throw new Invalid('Bitte die Art des Dokuments wählen.');
    const title = String(body.title || '').trim();
    if (title.length > 200) throw new Invalid('Bezeichnung zu lang.');
    if (kind === 'sonstiges' && !title) throw new Invalid('Bitte eine Bezeichnung angeben.');
    const docDate = dateOrNull(body.doc_date, 'Datum');
    const validUntil = dateOrNull(body.valid_until, 'Gültig bis');
    if (kind === 'hygiene' && !docDate) throw new Invalid('Bitte das Datum der Belehrung angeben.');
    if (kind === 'immatrikulation' && !validUntil) throw new Invalid('Bitte angeben, bis wann die Bescheinigung gilt.');
    return { kind, title: title || null, doc_date: docDate, valid_until: validUntil };
  }

  const removeFile = name => { try { fs.unlinkSync(path.join(uploadsDir, path.basename(name))); } catch { /* schon weg */ } };

  // Speichert eine hochgeladene Datei (schon im Ordner) als Dokument. Bei Fehlern wird die Datei gelöscht.
  function addDoc(userId, file, body, byName, bySelf) {
    try {
      if (!file) throw new Invalid('Bitte eine Datei wählen (PDF oder Foto).');
      const f = docFields(body);
      return db.transaction(() => {
        const r = db.prepare(`INSERT INTO personal_docs (user_id, kind, title, doc_date, valid_until, stored_name, original_name, size, by_name, by_self)
          VALUES (@user_id, @kind, @title, @doc_date, @valid_until, @stored_name, @original_name, @size, @by_name, @by_self)`)
          .run({ ...f, user_id: userId, stored_name: file.filename, original_name: repairName(file.originalname), size: file.size, by_name: byName, by_self: bySelf ? 1 : 0 });
        log(userId, byName, `${f.title && f.kind === 'sonstiges' ? f.title : R.KINDS[f.kind]} hochgeladen${bySelf ? ' (selbst)' : ''}`);
        return Number(r.lastInsertRowid);
      })();
    } catch (err) {
      if (file) removeFile(file.filename);
      throw err;
    }
  }

  function updateDoc(userId, docId, body, byName) {
    const d = db.prepare('SELECT * FROM personal_docs WHERE id = ? AND user_id = ?').get(docId, userId);
    if (!d) return false;
    // Alte Führerschein-Kopien behalten ihre Art beim Ändern; neu wählen lässt sie sich nicht mehr.
    const f = docFields(body, d.kind === 'fuehrerschein' ? R.KINDS : R.UPLOAD_KINDS);
    db.transaction(() => {
      db.prepare(`UPDATE personal_docs SET kind = @kind, title = @title, doc_date = @doc_date, valid_until = @valid_until,
        seen_at = COALESCE(seen_at, datetime('now')) WHERE id = @id`).run({ ...f, id: d.id });
      log(userId, byName, `${R.KINDS[f.kind]} geändert`);
    })();
    return true;
  }

  function deleteDoc(userId, docId, byName) {
    const d = db.prepare('SELECT * FROM personal_docs WHERE id = ? AND user_id = ?').get(docId, userId);
    if (!d) return false;
    db.transaction(() => {
      db.prepare('DELETE FROM personal_docs WHERE id = ?').run(d.id);
      log(userId, byName, `${d.kind === 'sonstiges' && d.title ? d.title : R.KINDS[d.kind]} gelöscht`);
    })();
    removeFile(d.stored_name);
    return true;
  }

  const docFile = (userId, docId) => db.prepare('SELECT * FROM personal_docs WHERE id = ? AND user_id = ?').get(docId, userId) || null;

  // Alles einer Person löschen (endgültiges Löschen eines ausgeschiedenen Mitarbeiters).
  function deleteAll(userId) {
    const files = db.prepare('SELECT stored_name FROM personal_docs WHERE user_id = ?').all(userId).map(d => d.stored_name);
    for (const t of ['personal_profiles', 'personal_wages', 'personal_docs', 'personal_log', 'personal_push']) {
      db.prepare(`DELETE FROM ${t} WHERE user_id = ?`).run(userId);
    }
    return () => files.forEach(removeFile);
  }

  // Upload: zufälliger Dateiname, nur erlaubte Endungen (andere werden gar nicht gespeichert).
  const upload = multer({
    storage: multer.diskStorage({
      destination: uploadsDir,
      filename: (req, file, cb) => cb(null, crypto.randomBytes(16).toString('hex') + path.extname(file.originalname).toLowerCase()),
    }),
    limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 },
    fileFilter: (req, file, cb) => {
      const ok = FILE_TYPES.includes(path.extname(file.originalname).toLowerCase());
      if (!ok) req.personalBadType = true;
      cb(null, ok);
    },
  });
  // Middleware: Datei annehmen; Fehler (zu groß, falsche Art) als 400 mit Text.
  const receive = (req, res, next) => upload.single('file')(req, res, err => {
    if (err) return res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'Die Datei ist zu groß (höchstens 50 MB).' : 'Die Datei konnte nicht hochgeladen werden.' });
    if (req.personalBadType) return res.status(400).json({ error: 'Bitte ein PDF oder Foto hochladen (PDF, JPG, PNG, WEBP, HEIC).' });
    next();
  });

  return { userRow, profileRow, wagesOf, docsOf, logOf, log, hints, publicDoc, publicProfile, hasLicense, saveProfile, saveOwn, selfChangeOf, markSelfChangeSeen, addWage, deleteWage,
    addDoc, updateDoc, deleteDoc, docFile, deleteAll, receive, removeFile };
}

module.exports = { createStore, Invalid, validDate, EMPLOYMENTS, LICENSE_CLASSES, FILE_TYPES };
