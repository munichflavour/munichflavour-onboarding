const express = require('express');
const session = require('express-session');
const SQLiteStore = require('connect-sqlite3')(session);
const bcrypt = require('bcryptjs');
const Database = require('better-sqlite3');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const http = require('http');
const { spawn } = require('child_process');
const webpush = require('web-push');
const contentDisposition = require('content-disposition');
const { repairName } = require('./lib/dateiname');
const inhaber = require('./lib/inhaber');
const { entferneBetriebAltlasten } = require('./lib/altlasten');

const app = express();

// PORTAL_DATA_DIR nur für Tests (eigener Ordner je Testlauf); im Betrieb bleibt es ./db
const dbDir = process.env.PORTAL_DATA_DIR || path.join(__dirname, 'db');
const uploadsDir = path.join(dbDir, 'uploads', 'documents');
// Anhänge von Ankündigungen (hochgeladen direkt in der Ankündigung, werden mit ihr gelöscht)
const annUploadsDir = path.join(dbDir, 'uploads', 'announcements');
// Personalakte: eigene Ablage, nie in uploads/documents (modules/personal).
const personalUploadsDir = path.join(dbDir, 'uploads', 'personal');
[dbDir, uploadsDir, annUploadsDir, personalUploadsDir].forEach(d => { if (!fs.existsSync(d)) fs.mkdirSync(d, { recursive: true }); });

const db = new Database(path.join(dbDir, 'onboarding.db'));

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    full_name TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'employee',
    created_at TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS document_folders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    parent_id INTEGER,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY (parent_id) REFERENCES document_folders(id)
  );

  CREATE TABLE IF NOT EXISTS documents (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    folder_id INTEGER,
    original_name TEXT NOT NULL,
    stored_name TEXT NOT NULL,
    description TEXT,
    uploaded_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY (folder_id) REFERENCES document_folders(id)
  );

  CREATE TABLE IF NOT EXISTS push_subscriptions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    endpoint TEXT NOT NULL UNIQUE,
    p256dh TEXT NOT NULL,
    auth TEXT NOT NULL,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY (user_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS announcements (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    body TEXT,
    created_at TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS overtime_balances (
    user_id INTEGER PRIMARY KEY,
    hours REAL NOT NULL DEFAULT 0,
    updated_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY (user_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS overtime_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    hours REAL NOT NULL,
    note TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY (user_id) REFERENCES users(id)
  );

  -- Anhang einer Ankündigung: entweder eine hochgeladene Datei (stored_name in uploads/announcements)
  -- oder ein Verweis auf ein vorhandenes Dokument (document_id).
  CREATE TABLE IF NOT EXISTS announcement_attachments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    announcement_id INTEGER NOT NULL,
    original_name TEXT,
    stored_name TEXT,
    document_id INTEGER,
    position INTEGER NOT NULL DEFAULT 0,
    FOREIGN KEY (announcement_id) REFERENCES announcements(id)
  );

  CREATE TABLE IF NOT EXISTS announcement_reads (
    announcement_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    seen_at TEXT DEFAULT (datetime('now')),
    confirmed_at TEXT,
    PRIMARY KEY (announcement_id, user_id),
    FOREIGN KEY (announcement_id) REFERENCES announcements(id),
    FOREIGN KEY (user_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS access_codes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    label TEXT NOT NULL,
    code TEXT NOT NULL,
    note TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now'))
  );
`);

// Schema-Ergänzungen an bestehenden Tabellen (idempotent, sicher für vorhandene Daten).
function ensureColumn(table, column, ddl) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all().map(c => c.name);
  if (!cols.includes(column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${ddl}`);
}
ensureColumn('announcements', 'requires_confirmation', 'requires_confirmation INTEGER NOT NULL DEFAULT 0');
ensureColumn('users', 'last_login_at', 'last_login_at TEXT');
// Einmalige Reparatur: Namen, die vor dieser Version beim Hochladen verstümmelt wurden (siehe lib/dateiname.js).
for (const d of db.prepare('SELECT id, original_name FROM documents').all()) {
  const fixed = repairName(d.original_name);
  if (fixed !== d.original_name) db.prepare('UPDATE documents SET original_name = ? WHERE id = ?').run(fixed, d.id);
}
// Wird bei jeder Passwortänderung hochgezählt; Sitzungen mit älterem Stand gelten danach als abgemeldet.
ensureColumn('users', 'auth_version', 'auth_version INTEGER NOT NULL DEFAULT 0');
// Darstellung pro Person: dark (Standard), light oder auto (wie das Gerät). Gilt für Portal und alle Programme.
ensureColumn('users', 'theme', "theme TEXT NOT NULL DEFAULT 'dark'");
// 0 = noch kein eigenes Passwort (neu angelegt oder vom Admin zurückgesetzt, Anmeldung nur über den Einladungslink).
ensureColumn('users', 'password_set', 'password_set INTEGER NOT NULL DEFAULT 1');
// Programme, die ein Admin sehen darf (JSON-Liste aus ADMIN_PROGRAMS). NULL = alle; so behalten bestehende Admins alles.
ensureColumn('users', 'admin_programs', 'admin_programs TEXT');
// „Neu in der App“: größte id aus lib/neuigkeiten.js, die die Person weggetippt hat (0 = noch keine).
ensureColumn('users', 'news_seen_id', 'news_seen_id INTEGER NOT NULL DEFAULT 0');
// Einmaliger Pflichtwechsel: Mitarbeiter, die es beim Einführen dieser Spalte schon gab, hatten Passwörter nach
// einem bekannten Schema und müssen beim nächsten Login ein eigenes vergeben. Spätere Konten sind nicht betroffen.
{
  const hadColumn = db.prepare('PRAGMA table_info(users)').all().some(c => c.name === 'must_change_password');
  ensureColumn('users', 'must_change_password', 'must_change_password INTEGER NOT NULL DEFAULT 0');
  if (!hadColumn) db.prepare("UPDATE users SET must_change_password = 1 WHERE role = 'employee' AND password_set = 1").run();
}
// Reste von „Projekte (Test)“ (Tabellen bt_*, Spalte users.is_test) einmalig löschen, siehe lib/altlasten.js.
{
  const weg = entferneBetriebAltlasten(db);
  if (weg.tabellen || weg.spalte) console.log(`Altlasten „Projekte (Test)“ gelöscht: ${weg.tabellen} Tabellen${weg.spalte ? ', Spalte users.is_test' : ''}`);
}
// Personalakte: Tabellen personal_* und Spalten users.is_new / users.left_at (modules/personal/schema.js).
require('./modules/personal/schema').migrate(db);
// Einladungslinks: einmal nutzbar, 7 Tage gültig. Gespeichert wird nur der SHA-256 des Tokens.
db.exec(`CREATE TABLE IF NOT EXISTS invites (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  token_hash TEXT UNIQUE NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at TEXT NOT NULL,
  used_at TEXT
)`);
// Programm-Freigaben: einzelne Mitarbeiter dürfen bestimmte Programme nutzen, ohne Admin zu sein.
db.exec(`CREATE TABLE IF NOT EXISTS user_programs (
  user_id INTEGER NOT NULL,
  program TEXT NOT NULL,
  PRIMARY KEY (user_id, program)
)`);

// ===== VAPID =====
let vapidPublicKey, vapidPrivateKey;
const storedPublic = db.prepare("SELECT value FROM settings WHERE key = 'vapid_public'").get();
const storedPrivate = db.prepare("SELECT value FROM settings WHERE key = 'vapid_private'").get();
if (storedPublic && storedPrivate) {
  vapidPublicKey = storedPublic.value;
  vapidPrivateKey = storedPrivate.value;
} else {
  const keys = webpush.generateVAPIDKeys();
  vapidPublicKey = keys.publicKey;
  vapidPrivateKey = keys.privateKey;
  db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('vapid_public', ?)").run(vapidPublicKey);
  db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('vapid_private', ?)").run(vapidPrivateKey);
}
webpush.setVapidDetails('mailto:admin@munichflavour.de', vapidPublicKey, vapidPrivateKey);

// ===== SESSION SECRET =====
// Bevorzugt aus Umgebungsvariable (empfohlen für Produktivbetrieb). Falls nicht gesetzt,
// wird einmalig ein zufälliges Secret erzeugt und in der DB gespeichert (wie die VAPID-Keys),
// damit es nicht im Code steht und Sessions nicht bei jedem Neustart ungültig werden.
let sessionSecret = process.env.SESSION_SECRET;
if (!sessionSecret) {
  const stored = db.prepare("SELECT value FROM settings WHERE key = 'session_secret'").get();
  if (stored) {
    sessionSecret = stored.value;
  } else {
    sessionSecret = crypto.randomBytes(32).toString('hex');
    db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('session_secret', ?)").run(sessionSecret);
  }
}

// Master switch so the admin can pause pushes (e.g. while bulk-uploading test documents)
// without touching anyone's individual subscription.
function isPushEnabled() {
  const row = db.prepare("SELECT value FROM settings WHERE key = 'push_enabled'").get();
  return !row || row.value !== 'false';
}

// Versand an alle Geräte gleichzeitig, jedes mit Zeitlimit: ein Push-Dienst, der nicht antwortet, hält die anderen
// nicht auf. Abos, die es beim Push-Dienst nicht mehr gibt (404, 410), werden gelöscht; andere Fehler kommen ins
// Log, nur mit Statuscode (ohne Adresse und Inhalt). 401/403 meinen meist ein Problem auf Portal-Seite (z. B.
// VAPID-Signatur wegen Uhrzeit abgelehnt): dann würde Löschen alle Abos auf einmal kosten. Ergebnis: { gesendet, fehler }.
const PUSH_TIMEOUT_MS = 10000;
const PUSH_GONE = new Set([404, 410]);
async function sendToSubscriptions(subs, payload) {
  const results = await Promise.allSettled(subs.map(sub =>
    Promise.resolve().then(() => webpush.sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, payload, { timeout: PUSH_TIMEOUT_MS }))
      .catch(err => {
        if (PUSH_GONE.has(err.statusCode)) db.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?').run(sub.endpoint);
        else console.error('Mitteilung nicht zugestellt:', err.statusCode || err.code || 'unbekannter Fehler');
        throw err;
      })));
  const gesendet = results.filter(r => r.status === 'fulfilled').length;
  return { gesendet, fehler: results.length - gesendet };
}

// Push-Dienste nehmen nur etwa 4 KB an: Titel und Text höchstens 200 Zeichen, der volle Text steht im Portal.
const PUSH_MAX_CHARS = 200;
const shorten = text => {
  const chars = [...String(text)];
  return chars.length <= PUSH_MAX_CHARS ? String(text) : chars.slice(0, PUSH_MAX_CHARS - 1).join('').trimEnd() + '…';
};
const pushPayload = (title, body, url) => JSON.stringify({ title: shorten(title), body: shorten(body), url });

const subscriptionsOfRole = role => db.prepare(`SELECT ps.endpoint, ps.p256dh, ps.auth FROM push_subscriptions ps JOIN users u ON u.id = ps.user_id WHERE u.role = ?`).all(role);
const sendPush = (subs, title, body, url) => sendToSubscriptions(subs, pushPayload(title, body, url));

// Ohne Pause-Prüfung: die Pause in der Glocke gilt nur für Mitarbeiter, Admins bekommen neue Anfragen und Auslagen immer.
// Mit program nur an Admins, die dieses Programm sehen dürfen.
async function sendPushToAdmins(title, body, url = '/admin.html', program = null) {
  const subs = db.prepare(`SELECT ps.user_id, ps.endpoint, ps.p256dh, ps.auth FROM push_subscriptions ps JOIN users u ON u.id = ps.user_id WHERE u.role = 'admin'`).all()
    .filter(s => !program || adminMayUse(s.user_id, program));
  return sendPush(subs, title, body, url);
}

// Nur an den Inhaber (Entwickler-Admin). Gibt es kein Inhaber-Konto, an alle Admins (wie canManageAdmins).
async function sendPushToOwner(title, body, url = '/admin.html') {
  const subs = db.prepare(`SELECT ps.user_id, ps.endpoint, ps.p256dh, ps.auth FROM push_subscriptions ps JOIN users u ON u.id = ps.user_id WHERE u.role = 'admin'`).all()
    .filter(s => canManageAdmins(s.user_id));
  return sendPush(subs, title, body, url);
}

async function sendPushToAllEmployees(title, body, url = '/employee.html') {
  if (!isPushEnabled()) return { gesendet: 0, fehler: 0 };
  return sendPush(subscriptionsOfRole('employee'), title, body, url);
}

async function sendPushToUser(userId, title, body, url = '/employee.html') {
  if (!isPushEnabled()) return { gesendet: 0, fehler: 0 };
  return sendPush(db.prepare('SELECT endpoint, p256dh, auth FROM push_subscriptions WHERE user_id = ?').all(userId), title, body, url);
}

// ===== MULTER =====
// Gespeichert wird unter Zeit-Zufall-Endung, der Originalname steht nur in der Datenbank.
const storedFilename = (req, file, cb) => cb(null, Date.now() + '-' + Math.round(Math.random()*1e6) + path.extname(file.originalname));
const MAX_UPLOAD_BYTES = 50*1024*1024;
const upload = multer({ storage: multer.diskStorage({ destination: uploadsDir, filename: storedFilename }), limits: { fileSize: MAX_UPLOAD_BYTES } });
const annUpload = multer({
  storage: multer.diskStorage({ destination: annUploadsDir, filename: storedFilename }),
  limits: { fileSize: MAX_UPLOAD_BYTES, files: 10 },
});

// "Secure"-Cookies (nur per HTTPS gültig) sind nur sicher aktivierbar, wenn die App
// tatsächlich über HTTPS erreichbar ist. Diese App wird oft direkt per HTTP im lokalen
// Netz betrieben (siehe README), daher NICHT automatisch an NODE_ENV koppeln – sonst
// wirft der Browser das Session-Cookie sofort weg und niemand kann sich mehr einloggen.
// Nur setzen, wenn explizit per Env-Var bestätigt, dass HTTPS vorliegt.
const cookieSecure = process.env.COOKIE_SECURE === 'true' || process.env.COOKIE_SECURE === '1';
// Hinter einem Reverse Proxy (z.B. nginx, Heroku, Render) nötig, damit Express req.secure
// korrekt erkennt und "secure" Cookies gesetzt werden. Per Env-Var aktivierbar.
// Railway steht immer als Proxy davor: ohne trust proxy hätten alle dieselbe IP und teilten sich die Anmeldesperre.
if (process.env.TRUST_PROXY) app.set('trust proxy', 1);
else if (process.env.RAILWAY_ENVIRONMENT) {
  app.set('trust proxy', 1);
  console.log('Railway erkannt: trust proxy ist eingeschaltet (TRUST_PROXY nicht gesetzt).');
}

const sessionMiddleware = session({
  store: new SQLiteStore({ db: 'sessions.db', dir: dbDir }),
  secret: sessionSecret,
  resave: false,
  saveUninitialized: false,
  cookie: { maxAge: 7*24*60*60*1000, sameSite: 'lax', secure: cookieSecure }
});
// Jede Sitzung wird bei jeder Anfrage gegen die Datenbank geprüft: Ein gelöschter Benutzer oder ein
// geändertes Passwort beendet bestehende Sitzungen sofort (nicht erst nach 7 Tagen). Die Rolle kommt
// immer aus der Datenbank, nicht aus dem Stand beim Anmelden.
const findSessionUser = db.prepare('SELECT role, auth_version, must_change_password, left_at FROM users WHERE id = ?');
// Solange ein neues Passwort fällig ist, bleiben nur die Konto-Funktionen erreichbar.
// /api/login gehört dazu: Wer die Seite verlassen hat und sich erneut anmeldet, muss wieder hineinkommen.
const MUST_CHANGE_ALLOWED = new Set(['/api/login', '/api/me', '/api/me/password', '/api/me/theme', '/api/logout']);
const MUST_CHANGE_PAGE = '/neues-passwort.html';
function checkSessionUser(req, res, next) {
  if (!req.session || !req.session.userId) return next();
  const user = findSessionUser.get(req.session.userId);
  if (!user || user.left_at || user.auth_version !== (req.session.authVersion || 0)) {
    delete req.session.userId;
    delete req.session.role;
    return next();
  }
  req.session.role = user.role;
  // Auch eine Sitzung, die schon vor der Markierung mit dem Startpasswort lief (weakPassword), muss sofort wechseln.
  if (user.must_change_password || req.session.weakPassword) {
    // Kleinschreibung: Express unterscheidet bei Adressen keine Groß- und Kleinschreibung, die Sperre also auch nicht.
    const p = req.originalUrl.split('?')[0].toLowerCase();
    const guarded = p.startsWith('/api/') || /^\/(buchhaltung|karten|catering|anfragen)(\/|$)/.test(p);
    if (guarded && !MUST_CHANGE_ALLOWED.has(p) && !p.startsWith('/api/invite/')) {
      // Seitenaufrufe (nicht die APIs der Programme) landen auf der Seite zum Passwort ändern.
      if (req.method === 'GET' && !p.includes('/api/')) return res.redirect(MUST_CHANGE_PAGE);
      return res.status(403).json({ error: 'Bitte vergib zuerst ein neues Passwort.', mustChangePassword: true });
    }
  }
  next();
}

// Anfragen von der Website (Netlify-Webhook): signiert, ohne Cookie und Origin, daher vor Body-Parsern und CSRF.
const pushNeueAnfrage = (a) => sendPushToAdmins(a.title, a.body, a.url, 'anfragen');
require('./modules/anfragen/incoming').mountIncoming(app, db, {
  secret: () => process.env.ANFRAGEN_WEBHOOK_SECRET,
  notify: a => (app.locals.anfragenNotify || pushNeueAnfrage)(a),
  formName: process.env.ANFRAGEN_FORM_NAME || 'anfrage',
  rueckrufFormName: process.env.ANFRAGEN_RUECKRUF_FORM_NAME || 'rueckruf',
});

// Buchhaltung (eigener Dienst, modules/buchhaltung/proxy.js): vor den Body-Parsern, damit Uploads durchstreamen
const createBuchhaltungProxy = require('./modules/buchhaltung/proxy');
const BUCHHALTUNG_SYSTEM_USER = createBuchhaltungProxy.SYSTEM_USER;
app.use('/buchhaltung', sessionMiddleware, checkSessionUser, createBuchhaltungProxy({ db, adminMayUse: (id, program) => adminMayUse(id, program) }));

app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));
// Einladungslink: Messenger wie WhatsApp brauchen für das Vorschaubild (og:image) eine absolute Adresse.
const PASSWORT_HTML = path.join(__dirname, 'public', 'passwort.html');
app.get('/passwort.html', (req, res, next) => {
  fs.readFile(PASSWORT_HTML, 'utf8', (err, html) => {
    if (err) return next();
    const host = req.get('host') || '';
    const origin = /^[a-z0-9.\-]+(:\d+)?$/i.test(host) ? `${req.protocol}://${host}` : '';
    res.type('html').set('Cache-Control', 'no-cache').send(html.split('__ORIGIN__').join(origin));
  });
});
app.use(express.static(path.join(__dirname, 'public')));
app.use('/assets', express.static(path.join(__dirname, 'assets')));

// CSRF-Schutz: Für alle Anfragen, die Daten ändern, muss Origin/Referer auf denselben Host
// zeigen. Das Frontend ruft die API ausschließlich same-origin per fetch() auf, sodass
// Browser diesen Header automatisch mitschicken; eine Cross-Site-Anfrage (z.B. von einer
// bösartigen Seite) hat einen abweichenden Origin und wird abgelehnt.
function csrfProtection(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const source = req.get('origin') || req.get('referer');
  if (!source) return res.status(403).json({ error: 'Anfrage abgelehnt' });
  try {
    if (new URL(source).host !== req.get('host')) return res.status(403).json({ error: 'Anfrage abgelehnt' });
  } catch {
    return res.status(403).json({ error: 'Anfrage abgelehnt' });
  }
  next();
}
app.use(csrfProtection);

app.use(sessionMiddleware);
app.use(checkSessionUser);

// ===== LOGIN RATE LIMITING =====
// Einfacher In-Memory-Limiter: pro IP max. 5 Fehlversuche, danach 15 Minuten Sperre.
// Reicht für den Einsatzzweck (kleines internes Team); kein zusätzlicher Dienst nötig.
const loginLimiter = require('./lib/limiter').createLimiter(req => req.ip);
function loginRateLimit(req, res, next) {
  const waitMin = loginLimiter.blockedMinutes(req);
  if (waitMin) return res.status(429).json({ error: `Zu viele Fehlversuche. Bitte in ${waitMin} Minute(n) erneut versuchen.` });
  next();
}
// Zusätzlich je Benutzername (Groß/Klein egal): höchstens 100 Fehlversuche je Stunde, egal von welcher Adresse.
// Schützt ein Konto auch dann, wenn jemand von vielen Adressen aus probiert. Bewusst hoch: Bei 5 Versuchen je
// Adresse und 15 Minuten bräuchte jemand mindestens 5 Adressen gleichzeitig, um z. B. den Admin auszusperren.
const nameAttempts = new Map();
const NAME_MAX_ATTEMPTS = 100;
const NAME_WINDOW_MS = 60 * 60 * 1000;
const nameKey = username => String(username).trim().toLowerCase();
function nameLockedMinutes(username) {
  const entry = nameAttempts.get(nameKey(username));
  const now = Date.now();
  if (!entry || entry.windowStart + NAME_WINDOW_MS < now || entry.count < NAME_MAX_ATTEMPTS) return 0;
  return Math.ceil((entry.windowStart + NAME_WINDOW_MS - now) / 60000);
}
function recordNameFailure(username) {
  const key = nameKey(username);
  const now = Date.now();
  const entry = nameAttempts.get(key);
  if (!entry || entry.windowStart + NAME_WINDOW_MS < now) nameAttempts.set(key, { count: 1, windowStart: now });
  else if (++entry.count === NAME_MAX_ATTEMPTS) {
    // Einmal je Sperre, ohne Passwort; der Name gekürzt, damit das Log nicht volläuft.
    console.warn(`Anmeldung für Benutzername "${key.slice(0, 64)}" nach ${NAME_MAX_ATTEMPTS} Fehlversuchen für eine Stunde gesperrt.`);
  }
}
setInterval(() => {
  const now = Date.now();
  loginLimiter.prune(now);
  for (const [key, entry] of nameAttempts) {
    if (entry.windowStart + NAME_WINDOW_MS < now) nameAttempts.delete(key);
  }
}, 60 * 60 * 1000).unref();
// Unbekannte Benutzernamen werden gegen diesen Prüfwert verglichen, damit die Antwort gleich lange dauert
// wie bei einem falschen Passwort (sonst ließe sich an der Zeit erkennen, welche Namen es gibt).
const DUMMY_PASSWORD_HASH = bcrypt.hashSync(crypto.randomBytes(16).toString('hex'), 10);

function requireAuth(req, res, next) {
  if (!req.session.userId) return res.status(401).json({ error: 'Nicht angemeldet' });
  next();
}
function requireAdmin(req, res, next) {
  if (!req.session.userId || req.session.role !== 'admin') return res.status(403).json({ error: 'Kein Zugriff' });
  next();
}

// Programme, die Admins einzelnen Mitarbeitern freigeben können (Schlüssel = Wert in user_programs).
const PROGRAMS = { karten: 'Kartengenerator', catering: 'Catering-Kalkulator' };
// Nur bekannte Programme (alte Einträge wie „einsatz“ aus der Testphase bleiben in der Tabelle, zählen aber nicht).
const programsOf = userId => db.prepare('SELECT program FROM user_programs WHERE user_id = ? ORDER BY program').all(userId)
  .map(r => r.program).filter(p => Object.hasOwn(PROGRAMS, p));
// Programme, die der Inhaber (Entwickler-Admin aus PORTAL_ENTWICKLER) anderen Admins einzeln freigibt. Der Inhaber
// selbst sieht immer alles. Geprüft wird bei jedem Aufruf, damit ein Entzug sofort gilt.
const ADMIN_PROGRAMS = { anfragen: 'Anfragen', catering: 'Catering-Kalkulator', karten: 'Kartengenerator', buchhaltung: 'Buchhaltung', finanzen: 'Finanzen', personal: 'Personal' };
// Personal (Personalakte) gibt es nur ausdrücklich: Admins mit NULL („alle“) bekommen es nicht automatisch. Ohne
// Inhaber-Konto verwaltet jeder Admin die Admins (canManageAdmins) und sieht dann auch Personal.
const NUR_AUSDRUECKLICH = ['personal'];
function adminProgramsOf(userId) {
  const all = Object.keys(ADMIN_PROGRAMS);
  if (inhaber.isDeveloper(db, userId)) return all;
  const row = db.prepare("SELECT admin_programs FROM users WHERE id = ? AND role = 'admin'").get(userId);
  if (!row) return [];
  if (row.admin_programs === null) return all.filter(k => !NUR_AUSDRUECKLICH.includes(k) || canManageAdmins(userId));
  let list = [];
  try { list = JSON.parse(row.admin_programs); } catch { /* kaputter Eintrag: nichts freigeben */ }
  return all.filter(k => Array.isArray(list) && list.includes(k));
}
const adminMayUse = (userId, program) => adminProgramsOf(userId).includes(program);
// Admin-Konten verwaltet nur der Inhaber. Gibt es noch kein Inhaber-Konto (Variable leer oder Konto noch nicht angelegt),
// darf es jeder Admin, sonst ließe sich der Inhaber selbst nie anlegen.
function canManageAdmins(userId) {
  if (inhaber.isDeveloper(db, userId)) return true;
  const names = inhaber.developerNames();
  const present = names.length && db.prepare(`SELECT 1 FROM users WHERE role = 'admin' AND username IN (${names.map(() => '?').join(',')})`).get(...names);
  return !present;
}
const validAdminPrograms = list => Array.isArray(list) && list.every(p => Object.hasOwn(ADMIN_PROGRAMS, p));
// Admins dürfen alles; Mitarbeiter nur mit Freigabe. Wird bei jedem Aufruf aus der Datenbank gelesen,
// damit ein Entzug sofort gilt.
function mayUseProgram(req, program) {
  if (!req.session.userId) return false;
  if (req.session.role === 'admin') return adminMayUse(req.session.userId, program);
  return !!db.prepare('SELECT 1 FROM user_programs WHERE user_id = ? AND program = ?').get(req.session.userId, program);
}
// Seitenaufruf ohne Berechtigung: nicht angemeldet → Login, angemeldet ohne Freigabe → kurzer Hinweis.
function denyProgramPage(req, res, program) {
  if (!req.session.userId) return res.redirect('/login.html');
  res.status(403).type('text/html; charset=utf-8').send(`<!DOCTYPE html><html lang="de"><head><meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>Kein Zugriff</title><link rel="stylesheet" href="/css/style.css"></head>
<body><main style="padding:40px 20px;text-align:center;"><h1 style="font-size:20px;margin-bottom:8px;">Kein Zugriff</h1>
<p style="color:var(--text-secondary);margin-bottom:20px;">Für „${ADMIN_PROGRAMS[program]}“ hast du keine Freigabe. Bitte wende dich an die Geschäftsleitung.</p>
<a class="btn btn-primary" href="/">Zur Startseite</a></main></body></html>`);
}

// ===== KARTENGENERATOR (Python, tools/cocktailkarte) =====
// Der Kartengenerator läuft als eigener Dienst (eigener Railway-Service) und ist ausschließlich über /karten erreichbar,
// und dort nur für angemeldete Admins und freigegebene Mitarbeiter (mayUseProgram). Das Portal reicht die Anfragen weiter (Reverse Proxy):
//   KARTEN_URL    Adresse des Dienstes, z. B. http://karten.railway.internal:8765 (privates Netz)
//   KARTEN_TOKEN  gemeinsames Geheimnis; der Kartengenerator lehnt Anfragen ohne dieses Token ab
// Lokal ohne eigenen Dienst: KARTEN_LOKAL=1 startet den Generator als Kindprozess (Python + PyMuPDF nötig).
const KARTEN_DIR = path.join(__dirname, 'tools', 'cocktailkarte');
const KARTEN_TOKEN = process.env.KARTEN_TOKEN || crypto.randomBytes(24).toString('hex');
let kartenZiel = null;
try { if (process.env.KARTEN_URL) { const u = new URL(process.env.KARTEN_URL); kartenZiel = { host: u.hostname, port: Number(u.port) || 80 }; } }
catch (e) { console.error('KARTEN_URL ungültig:', e.message); }
let kartenProzess = null, kartenNeustarts = 0;
function starteKarten() {
  const port = Number(process.env.KARTEN_PORT) || 8765;
  const python = process.env.PYTHON || 'python3';
  const startZeit = Date.now();
  kartenProzess = spawn(python, ['app.py'], {
    cwd: KARTEN_DIR, stdio: 'inherit',
    env: { ...process.env, KARTEN_WEB: '1', KARTEN_PORT: String(port), KARTEN_TOKEN, PYTHONUNBUFFERED: '1',
           DATEN_ORDNER: process.env.KARTEN_DATEN || path.join(dbDir, 'karten') }
  });
  kartenProzess.on('error', err => { console.error('Kartengenerator konnte nicht gestartet werden:', err.message); kartenProzess = null; });
  kartenProzess.on('exit', code => {
    kartenProzess = null;
    if (Date.now() - startZeit > 60000) kartenNeustarts = 0;
    if (++kartenNeustarts <= 5) { console.error(`Kartengenerator beendet (Code ${code}), Neustart ...`); setTimeout(starteKarten, 2000); }
  });
  kartenZiel = { host: '127.0.0.1', port };
  process.on('exit', () => { if (kartenProzess) kartenProzess.kill(); });
}
if (!kartenZiel && process.env.KARTEN_LOKAL === '1') starteKarten();

const KARTEN_MAX_BODY = 10 * 1024 * 1024;
app.use('/karten', (req, res) => {
  if (!mayUseProgram(req, 'karten')) {
    if (req.method === 'GET' && !req.path.startsWith('/api/')) return denyProgramPage(req, res, 'karten');
    return res.status(403).json({ fehler: 'Kein Zugriff' });
  }
  if (!kartenZiel) return res.status(503).type('text/plain; charset=utf-8').send('Der Kartengenerator ist nicht eingerichtet (Variable KARTEN_URL fehlt).');
  if (req.originalUrl === '/karten') return res.redirect('/karten/');
  const header = { ...req.headers, host: `${kartenZiel.host}:${kartenZiel.port}`, 'x-karten-token': KARTEN_TOKEN };
  delete header.cookie; delete header.origin; delete header.referer;
  let body = null;
  if (req.is('application/json') && req.body !== undefined) {        // vom Portal schon gelesen: neu serialisieren
    body = Buffer.from(JSON.stringify(req.body));
    header['content-length'] = String(body.length);
  }
  // Durchgereichte Bodies (andere Inhaltstypen) höchstens 10 MB, wie beim JSON-Parser des Portals.
  const zuGross = () => res.status(413).set('Connection', 'close').json({ fehler: 'Die Datei ist zu groß (höchstens 10 MB).' });
  if (!body && !req._body && Number(req.headers['content-length']) > KARTEN_MAX_BODY) return zuGross();
  // Fehler kommen ins Log (nur der Fehlercode). Bricht der Dienst mitten in der Antwort ab, wird auch die Antwort
  // an den Browser abgebrochen, damit ein Download nicht hängen bleibt.
  let gemeldet = false, selbstAbgebrochen = false;
  const fehler = err => {
    if (selbstAbgebrochen) return;                                   // vom Portal selbst beendet (zu groß, Inhaltstyp)
    if (!gemeldet) console.error('Kartengenerator: Weiterleitung fehlgeschlagen,', err.code || 'ohne Fehlercode');
    gemeldet = true;
    if (res.headersSent) return res.destroy();
    res.status(503).json({ fehler: 'Der Kartengenerator ist nicht erreichbar. Bitte in einer Minute erneut versuchen.' });
  };
  const pr = http.request({ host: kartenZiel.host, port: kartenZiel.port, path: req.url, method: req.method, headers: header }, r => {
    res.writeHead(r.statusCode, r.headers);
    r.on('error', fehler);
    r.pipe(res);
  });
  pr.on('error', err => { if (!res.writableEnded && !res.destroyed) fehler(err); });
  const abbrechen = () => { selbstAbgebrochen = true; pr.destroy(); };
  if (body) pr.end(body);
  else if (req._body) { abbrechen(); res.status(415).json({ fehler: 'Inhaltstyp nicht unterstützt.' }); }   // Portal hat den Body schon gelesen
  else {
    let bytes = 0;
    req.on('data', chunk => {
      bytes += chunk.length;
      if (bytes <= KARTEN_MAX_BODY) return;
      req.unpipe(pr);
      if (!res.headersSent) { zuGross(); res.on('finish', () => req.destroy()); } else req.destroy();
      abbrechen();
    });
    req.pipe(pr);
  }
});

// ===== CATERING-KALKULATOR (modules/catering, Admins und freigegebene Mitarbeiter) =====
require('./modules/catering').mount(app, db, {
  requireAdmin,
  mayUse: req => mayUseProgram(req, 'catering'),
  denyPage: (req, res) => denyProgramPage(req, res, 'catering'),
});

// ===== ANFRAGEN (modules/anfragen, nur Admins mit Freigabe) =====
// Nur angemeldete Admins ohne Freigabe werden hier abgewiesen; alles andere (auch der Eingang von der Website)
// entscheidet das Modul selbst.
app.use(['/anfragen', '/api/anfragen'], (req, res, next) => {
  if (req.session.role !== 'admin' || adminMayUse(req.session.userId, 'anfragen')) return next();
  if (req.method === 'GET' && !req.originalUrl.toLowerCase().startsWith('/api/')) return denyProgramPage(req, res, 'anfragen');
  res.status(403).json({ error: 'Kein Zugriff' });
});
require('./modules/anfragen').mount(app, db, { requireAdmin });

// ===== EVENTABSCHLUSS (modules/eventabschluss: Abschlussliste nach dem Event, Einteilung aus Rentman) =====
const eventabschluss = require('./modules/eventabschluss').mount(app, db, {
  requireAuth, requireAdmin, isOwner: userId => canManageAdmins(userId),
  push: {
    admins: (title, body, url) => sendPushToAdmins(title, body, url),
    owner: (title, body, url) => sendPushToOwner(title, body, url),
    user: (userId, title, body, url) => sendPushToUser(userId, title, body, url),
  },
});

// ===== VERFÜGBARKEITEN (modules/einsatz: Anfragen aus Rentman, nur Übersicht für Admins) =====
const einsatz = require('./modules/einsatz').mount(app, db, { requireAdmin, isOwner: userId => inhaber.isDeveloper(db, userId) });

// ===== PERSONALAKTE (modules/personal: Bereich „Personal“ für Admins mit Freigabe, „Meine Unterlagen“ für Mitarbeiter) =====
const personal = require('./modules/personal').mount(app, db, {
  requireAuth, requireAdmin, mayPersonal: userId => adminMayUse(userId, 'personal'), uploadsDir: personalUploadsDir, sendInline,
  programs: { list: PROGRAMS, of: programsOf },
  push: {
    admins: (title, body, url) => sendPushToAdmins(title, body, url, 'personal'),
    user: (userId, title, body, url) => sendPushToUser(userId, title, body, url),
  },
});

// ===== STUNDENERFASSUNG (modules/stunden: Arbeitszeiten der Mitarbeiter, hinter dem Schalter stunden_aktiv) =====
const stunden = require('./modules/stunden').mount(app, db, {
  requireAuth, requireAdmin, mayPersonal: userId => adminMayUse(userId, 'personal'), isOwner: userId => inhaber.isDeveloper(db, userId),
  push: { user: (userId, title, body, url) => sendPushToUser(userId, title, body, url) },
});

// ===== PUSH =====
app.get('/api/push/vapid-public-key', (req, res) => res.json({ key: vapidPublicKey }));
// Nur Adressen der Push-Dienste von Chrome/Android, Firefox, Windows und Apple; so kann niemand eine eigene
// Adresse eintragen, an die das Portal dann Anfragen schickt.
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /\.push\.services\.mozilla\.com$/, /\.notify\.windows\.com$/, /^web\.push\.apple\.com$/];
const MAX_PUSH_SUBS_PER_USER = 5;
function isPushEndpoint(endpoint) {
  if (typeof endpoint !== 'string') return false;
  try {
    const u = new URL(endpoint);
    return u.protocol === 'https:' && PUSH_HOSTS.some(re => re.test(u.hostname));
  } catch { return false; }
}
app.post('/api/push/subscribe', requireAuth, (req, res) => {
  const { endpoint, keys } = req.body || {};
  if (!isPushEndpoint(endpoint) || typeof keys?.p256dh !== 'string' || typeof keys?.auth !== 'string' || !keys.p256dh || !keys.auth) {
    return res.status(400).json({ error: 'Ungültige Subscription' });
  }
  db.transaction(() => {
    db.prepare('INSERT OR REPLACE INTO push_subscriptions (user_id, endpoint, p256dh, auth) VALUES (?, ?, ?, ?)').run(req.session.userId, endpoint, keys.p256dh, keys.auth);
    // Höchstens 5 Geräte je Person: das älteste Abo fällt weg.
    db.prepare(`DELETE FROM push_subscriptions WHERE user_id = ? AND id NOT IN
      (SELECT id FROM push_subscriptions WHERE user_id = ? ORDER BY id DESC LIMIT ?)`).run(req.session.userId, req.session.userId, MAX_PUSH_SUBS_PER_USER);
  })();
  res.json({ ok: true });
});
app.delete('/api/push/subscribe', requireAuth, (req, res) => {
  const { endpoint } = req.body;
  if (endpoint) db.prepare('DELETE FROM push_subscriptions WHERE user_id = ? AND endpoint = ?').run(req.session.userId, endpoint);
  res.json({ ok: true });
});

// Master on/off switch for outgoing push notifications (e.g. pause during bulk uploads)
app.get('/api/admin/settings', requireAdmin, (req, res) => {
  res.json({ pushEnabled: isPushEnabled() });
});
app.put('/api/admin/settings', requireAdmin, (req, res) => {
  const { pushEnabled } = req.body;
  db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('push_enabled', ?)").run(pushEnabled ? 'true' : 'false');
  res.json({ ok: true, pushEnabled: !!pushEnabled });
});

// ===== AUTH =====
// Obergrenzen für Anmeldedaten. bcrypt liest ohnehin nur die ersten 72 Bytes eines Passworts.
const MAX_USERNAME = 64;
const MAX_PASSWORD = 200;
const PASSWORD_TOO_LONG = `Das Passwort darf höchstens ${MAX_PASSWORD} Zeichen haben.`;
app.post('/api/login', loginRateLimit, (req, res) => {
  const { username, password } = req.body || {};
  if (typeof username !== 'string' || typeof password !== 'string') return res.status(400).json({ error: 'Benutzername und Passwort erforderlich' });
  if (!username || !password) return res.status(400).json({ error: 'Benutzername und Passwort erforderlich' });
  // Überlange Eingaben sofort abweisen: weder zählen (der Name bliebe eine Stunde im Speicher) noch bcrypt.
  if (username.length > MAX_USERNAME || password.length > MAX_PASSWORD) return res.status(400).json({ error: 'Benutzername oder Passwort zu lang.' });
  const nameWait = nameLockedMinutes(username);
  if (nameWait) return res.status(429).json({ error: `Zu viele Fehlversuche. Bitte in ${nameWait} Minute(n) erneut versuchen.` });
  const user = db.prepare('SELECT * FROM users WHERE username = ?').get(username);
  const passwordOk = bcrypt.compareSync(password, user ? user.password_hash : DUMMY_PASSWORD_HASH);
  if (!user || !passwordOk) {
    loginLimiter.fail(req);
    recordNameFailure(username);
    return res.status(401).json({ error: 'Ungültige Anmeldedaten' });
  }
  loginLimiter.clear(req);
  nameAttempts.delete(nameKey(username));
  // Ausgeschieden (Personalakte): Konto gesperrt, die Akte bleibt.
  if (user.left_at) return res.status(403).json({ error: 'Dein Zugang zur App ist beendet. Bei Fragen wende dich an die Geschäftsleitung.' });
  // Neue Sitzungs-ID beim Anmelden, damit eine vorher untergeschobene Sitzung nicht weiterlebt.
  req.session.regenerate(err => {
    if (err) return res.status(500).json({ error: 'Anmeldung fehlgeschlagen' });
    req.session.userId = user.id;
    req.session.role = user.role;
    req.session.authVersion = user.auth_version;
    // Gilt noch das Startpasswort aus seed.js, muss es sofort geändert werden (auch bei Admins).
    req.session.weakPassword = password === 'admin123';
    const mustChange = !!user.must_change_password || req.session.weakPassword;
    if (mustChange && !user.must_change_password) db.prepare('UPDATE users SET must_change_password = 1 WHERE id = ?').run(user.id);
    db.prepare('UPDATE users SET last_login_at = datetime(\'now\') WHERE id = ?').run(user.id);
    res.json({ role: user.role, fullName: user.full_name, mustChangePassword: mustChange });
  });
});
app.post('/api/logout', (req, res) => { req.session.destroy(() => res.json({ ok: true })); });
app.get('/api/me', requireAuth, (req, res) => {
  const me = db.prepare('SELECT id, username, full_name, role, theme, must_change_password FROM users WHERE id = ?').get(req.session.userId);
  const { must_change_password: mustChange, ...rest } = me || {};
  res.json({ ...rest, mustChangePassword: !!mustChange || !!req.session.weakPassword, weakPassword: !!req.session.weakPassword,
    programs: me && me.role === 'admin' ? adminProgramsOf(me.id) : programsOf(req.session.userId),
    manageAdmins: !!me && me.role === 'admin' && canManageAdmins(me.id),
    // Stundenerfassung sichtbar (Mitarbeiter mit Schalter an oder Testkonto), sonst ruft die Startseite nichts ab.
    stunden: !!me && stunden.visible(me.id) });
});
// Eigene Darstellung. Der Browser legt sie zusätzlich ins Cookie mf_theme (public/js/theme.js), das alle
// Programme unter dieser Adresse lesen.
const THEMES = ['dark', 'light', 'auto'];
app.put('/api/me/theme', requireAuth, (req, res) => {
  const theme = req.body && req.body.theme;
  if (!THEMES.includes(theme)) return res.status(400).json({ error: 'Unbekannte Darstellung.' });
  db.prepare('UPDATE users SET theme = ? WHERE id = ?').run(theme, req.session.userId);
  res.json({ theme });
});
// „Neu in der App“ (nur Mitarbeiter): ungesehene und alle Einträge; „gesehen“ merkt die größte weggetippte id,
// nie rückwärts und nie über die größte vorhandene.
const neuigkeiten = require('./lib/neuigkeiten');
const employeeOnly = (req, res, next) => (req.session.role === 'employee' ? next() : res.status(403).json({ error: 'Kein Zugriff' }));
app.get('/api/me/neuigkeiten', requireAuth, employeeOnly, (req, res) => {
  const user = db.prepare('SELECT news_seen_id, created_at FROM users WHERE id = ?').get(req.session.userId);
  res.set('Cache-Control', 'no-store');
  res.json({ unseen: neuigkeiten.unseenFor(user), all: neuigkeiten.newestFirst(neuigkeiten.NEUIGKEITEN) });
});
app.post('/api/me/neuigkeiten/gesehen', requireAuth, employeeOnly, (req, res) => {
  const upTo = req.body && req.body.upTo;
  if (!Number.isInteger(upTo) || upTo < 0) return res.status(400).json({ error: 'Ungültige Angabe.' });
  db.prepare('UPDATE users SET news_seen_id = MAX(news_seen_id, MIN(?, ?)) WHERE id = ?').run(upTo, neuigkeiten.maxId(), req.session.userId);
  const { news_seen_id } = db.prepare('SELECT news_seen_id FROM users WHERE id = ?').get(req.session.userId);
  res.set('Cache-Control', 'no-store');
  res.json({ ok: true, seen: news_seen_id });
});
// Eigenes Passwort ändern (mit dem bisherigen Passwort). Andere Sitzungen dieses Benutzers enden, diese bleibt.
const MIN_PASSWORD = 10;
app.put('/api/me/password', requireAuth, (req, res) => {
  const { current, password } = req.body || {};
  if ((typeof current === 'string' && current.length > MAX_PASSWORD) || (typeof password === 'string' && password.length > MAX_PASSWORD)) {
    return res.status(400).json({ error: PASSWORD_TOO_LONG });
  }
  const user = db.prepare('SELECT id, password_hash FROM users WHERE id = ?').get(req.session.userId);
  if (!user || typeof current !== 'string' || !bcrypt.compareSync(current, user.password_hash)) {
    return res.status(403).json({ error: 'Das bisherige Passwort stimmt nicht.' });
  }
  if (typeof password !== 'string' || password.length < MIN_PASSWORD) {
    return res.status(400).json({ error: `Das neue Passwort muss mindestens ${MIN_PASSWORD} Zeichen haben.` });
  }
  if (password === current) return res.status(400).json({ error: 'Das neue Passwort muss sich vom bisherigen unterscheiden.' });
  db.prepare('UPDATE users SET password_hash = ?, must_change_password = 0, auth_version = auth_version + 1 WHERE id = ?').run(bcrypt.hashSync(password, 10), user.id);
  req.session.authVersion = db.prepare('SELECT auth_version FROM users WHERE id = ?').get(user.id).auth_version;
  req.session.weakPassword = false;
  res.json({ ok: true });
});

// ===== ADMIN: EMPLOYEES =====
app.get('/api/admin/employees', requireAdmin, (req, res) => {
  const rows = db.prepare(`
    SELECT u.id, u.username, u.full_name, u.created_at, u.last_login_at, u.password_set, u.must_change_password,
      u.role, u.rentman_crew_id, u.is_new, u.left_at, ob.hours AS overtime_hours, ob.updated_at AS overtime_updated_at,
      (SELECT MAX(i.expires_at) FROM invites i WHERE i.user_id = u.id AND i.used_at IS NULL AND i.expires_at > datetime('now')) AS invite_expires_at,
      EXISTS (SELECT 1 FROM push_subscriptions ps WHERE ps.user_id = u.id) AS push
    FROM users u LEFT JOIN overtime_balances ob ON ob.user_id = u.id
    WHERE u.role IN ('admin', 'employee') ORDER BY u.role = 'employee', u.full_name ASC
  `).all();
  // owner (Inhaber-Konto, lässt sich nicht einschränken) sieht nur, wer Admin-Konten verwaltet.
  const manage = canManageAdmins(req.session.userId);
  res.json(rows.map(u => ({ ...u, self: u.id === req.session.userId, password_set: !!u.password_set, push: !!u.push, is_new: !!u.is_new,
    must_change_password: !!u.must_change_password, programs: u.role === 'employee' ? programsOf(u.id) : adminProgramsOf(u.id),
    ...(manage && u.role === 'admin' ? { owner: inhaber.isDeveloper(db, u.id) } : {}) })));
});
// Mitarbeiter aus :id (id, full_name). Gibt es ihn nicht, antwortet die Funktion mit 404 und liefert null.
function employeeOr404(req, res) {
  const user = db.prepare(`SELECT id, full_name FROM users WHERE id = ? AND role = 'employee'`).get(req.params.id);
  if (!user) res.status(404).json({ error: 'Nicht gefunden' });
  return user || null;
}
const ADMINS_NUR_INHABER = 'Admin-Zugänge verwaltet nur der Inhaber.';
// Mitarbeiter- oder Admin-Konto aus :id (id, full_name, role), sonst 404 und null.
function accountOr404(req, res) {
  const user = db.prepare(`SELECT id, full_name, role FROM users WHERE id = ? AND role IN ('admin', 'employee')`).get(req.params.id);
  if (!user) res.status(404).json({ error: 'Nicht gefunden' });
  return user || null;
}
// Programm-Freigaben eines Mitarbeiters setzen (ersetzt die bisherigen vollständig).
app.put('/api/admin/employees/:id/programs', requireAdmin, (req, res) => {
  const user = accountOr404(req, res);
  if (!user) return;
  const { programs } = req.body || {};
  if (user.role === 'admin') {
    if (!canManageAdmins(req.session.userId)) return res.status(403).json({ error: ADMINS_NUR_INHABER });
    if (inhaber.isDeveloper(db, user.id)) return res.status(400).json({ error: 'Der Inhaber sieht immer alle Programme.' });
    if (!validAdminPrograms(programs)) return res.status(400).json({ error: 'Unbekanntes Programm' });
    db.prepare('UPDATE users SET admin_programs = ? WHERE id = ?').run(JSON.stringify(programs), user.id);
    return res.json({ ok: true, programs: adminProgramsOf(user.id) });
  }
  if (!Array.isArray(programs) || programs.some(p => !Object.hasOwn(PROGRAMS, p))) {
    return res.status(400).json({ error: 'Unbekanntes Programm' });
  }
  db.transaction(() => {
    db.prepare('DELETE FROM user_programs WHERE user_id = ?').run(user.id);
    const ins = db.prepare('INSERT OR IGNORE INTO user_programs (user_id, program) VALUES (?, ?)');
    programs.forEach(p => ins.run(user.id, p));
  })();
  res.json({ ok: true, programs: programsOf(user.id) });
});
// Neue Konten (Mitarbeiter oder Admin) vergeben ihr Passwort selbst über einen Einladungslink; der Admin kennt es nie.
app.post('/api/admin/employees', requireAdmin, (req, res) => {
  const username = String(req.body.username || '').trim();
  const full_name = String(req.body.full_name || '').trim();
  const role = req.body.role === undefined ? 'employee' : req.body.role;
  if (!username || !full_name) return res.status(400).json({ error: 'Name und Benutzername ausfüllen.' });
  if (role !== 'employee' && role !== 'admin') return res.status(400).json({ error: 'Unbekannte Kontoart' });
  if (role === 'admin' && !canManageAdmins(req.session.userId)) return res.status(403).json({ error: ADMINS_NUR_INHABER });
  // Personalakte: Neue bekommen sofort den Hinweis zur Hygienebelehrung, Bestandskräfte nicht.
  if (role === 'employee' && typeof req.body.is_new !== 'boolean') return res.status(400).json({ error: 'Bitte wählen: Neu im Team oder Schon länger dabei.' });
  const adminPrograms = role === 'admin' && req.body.programs !== undefined ? req.body.programs : null;
  if (adminPrograms !== null && !validAdminPrograms(adminPrograms)) return res.status(400).json({ error: 'Unbekanntes Programm' });
  if (db.prepare('SELECT id FROM users WHERE username = ?').get(username)) return res.status(409).json({ error: 'Benutzername vergeben' });
  // Unter diesem Namen fragt das Portal die Buchhaltung ab (modules/buchhaltung/auslagenPush.js), er bleibt reserviert.
  if (username.toLowerCase() === BUCHHALTUNG_SYSTEM_USER) return res.status(409).json({ error: 'Benutzername vergeben' });
  const id = db.transaction(() => {
    const result = db.prepare(`INSERT INTO users (username, password_hash, full_name, role, password_set, admin_programs, is_new) VALUES (?, ?, ?, ?, 0, ?, ?)`)
      .run(username, unusablePasswordHash(), full_name, role, adminPrograms === null ? null : JSON.stringify(adminPrograms), role === 'employee' && req.body.is_new ? 1 : 0);
    return Number(result.lastInsertRowid);
  })();
  res.json({ id, invite: createInvite(id) });
});
// Name ändern. Passwörter setzt der Admin nicht mehr direkt, nur noch über "Passwort zurücksetzen".
app.put('/api/admin/employees/:id', requireAdmin, (req, res) => {
  const target = db.prepare('SELECT id, role FROM users WHERE id = ?').get(req.params.id);
  if (target && target.role === 'admin' && target.id !== req.session.userId && !canManageAdmins(req.session.userId)) {
    return res.status(403).json({ error: ADMINS_NUR_INHABER });
  }
  const { full_name } = req.body;
  if (full_name) db.prepare('UPDATE users SET full_name = ? WHERE id = ?').run(full_name, req.params.id);
  res.json({ ok: true });
});
// Passwort zurücksetzen: das bisherige gilt sofort nicht mehr, alle Sitzungen enden, es gibt einen neuen Link.
// Push-Abos enden auch: ein verlorenes oder weitergegebenes Gerät soll keine Mitteilungen mehr zeigen.
// Das eigene Passwort ändert man unter "Mein Passwort"; hier würde man sich nur selbst aussperren.
app.post('/api/admin/employees/:id/reset', requireAdmin, (req, res) => {
  const user = accountOr404(req, res);
  if (!user) return;
  if (user.id === req.session.userId) return res.status(400).json({ error: 'Dein eigenes Passwort änderst du unter „Mein Passwort“.' });
  if (user.role === 'admin' && !canManageAdmins(req.session.userId)) return res.status(403).json({ error: ADMINS_NUR_INHABER });
  if (db.prepare('SELECT left_at FROM users WHERE id = ?').get(user.id).left_at) return res.status(409).json({ error: 'Ausgeschieden: erst wieder aktivieren.' });
  db.prepare('UPDATE users SET password_hash = ?, password_set = 0, auth_version = auth_version + 1 WHERE id = ?')
    .run(unusablePasswordHash(), user.id);
  db.prepare('DELETE FROM push_subscriptions WHERE user_id = ?').run(user.id);
  res.json({ invite: createInvite(user.id) });
});

// ===== EINLADUNGSLINKS =====
const INVITE_DAYS = 7;
const INVITE_GONE = 'Der Link ist abgelaufen oder wurde schon benutzt. Bitte frag nach einem neuen Link.';
const hashToken = token => crypto.createHash('sha256').update(String(token)).digest('hex');
// Ein zufälliges Passwort, das niemand kennt: so ist ohne Einladungslink keine Anmeldung möglich.
function unusablePasswordHash() { return bcrypt.hashSync(crypto.randomBytes(32).toString('hex'), 10); }
// Neuer Link für einen Mitarbeiter; ältere, noch offene Links verfallen dabei.
function createInvite(userId) {
  const token = crypto.randomBytes(24).toString('base64url');
  return db.transaction(() => {
    db.prepare('DELETE FROM invites WHERE user_id = ? AND used_at IS NULL').run(userId);
    const id = db.prepare(`INSERT INTO invites (user_id, token_hash, expires_at) VALUES (?, ?, datetime('now', '+${INVITE_DAYS} days'))`)
      .run(userId, hashToken(token)).lastInsertRowid;
    return { token, expiresAt: db.prepare('SELECT expires_at FROM invites WHERE id = ?').get(id).expires_at };
  })();
}
function openInvite(token) {
  if (typeof token !== 'string' || !token) return null;
  return db.prepare(`SELECT i.id, i.user_id, u.username, u.full_name, u.role, u.last_login_at FROM invites i JOIN users u ON u.id = i.user_id
    WHERE i.token_hash = ? AND i.used_at IS NULL AND i.expires_at > datetime('now')`).get(hashToken(token)) || null;
}
// Der Token steht im Link hinter dem # und kommt nur per POST: so landet er nicht in Server-Logs, und eine
// Linkvorschau im Messenger verbraucht ihn nicht.
app.post('/api/invite/info', (req, res) => {
  const inv = openInvite(req.body && req.body.token);
  if (!inv) return res.status(410).json({ error: INVITE_GONE });
  res.json({ fullName: inv.full_name, username: inv.username, reset: !!inv.last_login_at });
});
app.post('/api/invite/accept', (req, res) => {
  const { token, password } = req.body || {};
  const inv = openInvite(token);
  if (!inv) return res.status(410).json({ error: INVITE_GONE });
  if (typeof password !== 'string' || password.length < MIN_PASSWORD) {
    return res.status(400).json({ error: `Das Passwort muss mindestens ${MIN_PASSWORD} Zeichen haben.` });
  }
  if (password.length > MAX_PASSWORD) return res.status(400).json({ error: PASSWORD_TOO_LONG });
  const hash = bcrypt.hashSync(password, 10);
  const used = db.transaction(() => {
    const r = db.prepare(`UPDATE invites SET used_at = datetime('now') WHERE id = ? AND used_at IS NULL`).run(inv.id);
    if (!r.changes) return false;
    db.prepare('UPDATE users SET password_hash = ?, password_set = 1, must_change_password = 0, auth_version = auth_version + 1 WHERE id = ?').run(hash, inv.user_id);
    db.prepare('DELETE FROM invites WHERE user_id = ? AND used_at IS NULL').run(inv.user_id);
    return true;
  })();
  if (!used) return res.status(410).json({ error: INVITE_GONE });
  const user = db.prepare('SELECT id, role, full_name, auth_version FROM users WHERE id = ?').get(inv.user_id);
  req.session.regenerate(err => {
    if (err) return res.status(500).json({ error: 'Anmeldung fehlgeschlagen' });
    req.session.userId = user.id;
    req.session.role = user.role;
    req.session.authVersion = user.auth_version;
    req.session.weakPassword = false;
    db.prepare("UPDATE users SET last_login_at = datetime('now') WHERE id = ?").run(user.id);
    res.json({ role: user.role, fullName: user.full_name });
  });
});
// Mitarbeiter und Admins. Niemand löscht sich selbst: so bleibt immer mindestens ein Admin-Konto übrig.
app.delete('/api/admin/employees/:id', requireAdmin, (req, res) => {
  const user = accountOr404(req, res);
  if (!user) return;
  if (user.id === req.session.userId) return res.status(400).json({ error: 'Dein eigenes Konto kannst du nicht löschen.' });
  if (user.role === 'admin' && !canManageAdmins(req.session.userId)) return res.status(403).json({ error: ADMINS_NUR_INHABER });
  // Mitarbeiter: erst „Ausgeschieden“ (die Akte bleibt), endgültig löschen nur der Inhaber.
  if (user.role === 'employee') {
    if (!db.prepare('SELECT left_at FROM users WHERE id = ?').get(user.id).left_at) {
      return res.status(409).json({ error: 'Erst als ausgeschieden markieren. Die Personalakte bleibt dann erhalten.' });
    }
    if (!canManageAdmins(req.session.userId)) return res.status(403).json({ error: 'Endgültig löschen darf nur der Inhaber.' });
    // Stundenaufzeichnungen 2 Jahre aufbewahren (modules/stunden, keepUntil).
    const keep = stunden.keepUntil(user.id);
    if (keep) return res.status(409).json({ error: `Stundenaufzeichnungen müssen bis ${keep.slice(8, 10)}.${keep.slice(5, 7)}.${keep.slice(0, 4)} aufbewahrt werden.` });
  }
  let removeFiles = () => {};
  db.transaction(() => {
    if (user.role === 'employee') removeFiles = personal.store.deleteAll(user.id);
    stunden.deleteUser(user.id);
    db.prepare('DELETE FROM push_subscriptions WHERE user_id = ?').run(req.params.id);
    db.prepare('DELETE FROM overtime_balances WHERE user_id = ?').run(req.params.id);
    db.prepare('DELETE FROM overtime_history WHERE user_id = ?').run(req.params.id);
    db.prepare('DELETE FROM announcement_reads WHERE user_id = ?').run(req.params.id);
    db.prepare('DELETE FROM user_programs WHERE user_id = ?').run(req.params.id);
    db.prepare('DELETE FROM invites WHERE user_id = ?').run(req.params.id);
    db.prepare('DELETE FROM users WHERE id = ?').run(req.params.id);
  })();
  removeFiles();
  res.json({ ok: true });
});

// Ausgeschieden (Personalakte): Konto gesperrt (Sitzungen enden, Push-Abos und offene Einladungen weg), die Akte bleibt.
// Die Rentman-Zuordnung bleibt für vergangene Einsätze; für kommende zählt die Person als ohne App-Konto (eventabschluss). Jeder Admin darf das und das Wieder-Aktivieren.
const { validDate: personalValidDate } = require('./modules/personal/store');
const adminName = req => (db.prepare('SELECT full_name FROM users WHERE id = ?').get(req.session.userId) || {}).full_name || 'Admin';
app.post('/api/admin/employees/:id/leave', requireAdmin, (req, res) => {
  const user = employeeOr404(req, res);
  if (!user) return;
  const date = req.body && req.body.date;
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin' }).format(new Date());
  if (typeof date !== 'string' || !personalValidDate(date)) {
    return res.status(400).json({ error: 'Bitte das Datum des Austritts angeben.' });
  }
  if (date > today) return res.status(400).json({ error: 'Der Zugang endet sofort. Bitte erst am letzten Tag eintragen.' });
  db.transaction(() => {
    db.prepare('UPDATE users SET left_at = ?, auth_version = auth_version + 1 WHERE id = ?').run(date, user.id);
    db.prepare('DELETE FROM push_subscriptions WHERE user_id = ?').run(user.id);
    db.prepare('DELETE FROM invites WHERE user_id = ? AND used_at IS NULL').run(user.id);
    personal.store.log(user.id, adminName(req), `Ausgeschieden zum ${date.slice(8, 10)}.${date.slice(5, 7)}.${date.slice(0, 4)}`);
  })();
  res.json({ ok: true });
});
app.post('/api/admin/employees/:id/reactivate', requireAdmin, (req, res) => {
  const user = employeeOr404(req, res);
  if (!user) return;
  db.transaction(() => {
    db.prepare('UPDATE users SET left_at = NULL WHERE id = ?').run(user.id);
    personal.store.log(user.id, adminName(req), 'Wieder aktiv');
  })();
  res.json({ ok: true });
});

// ===== ÜBERSTUNDENKONTO =====
// Aktueller Stand bleibt ein einfacher Saldo (wie bisher per Excel gepflegt); zusätzlich
// wird seit Einführung des Verlaufs jede Änderung in overtime_history protokolliert, damit
// Mitarbeiter nachvollziehen können, wie der Stand zustande kam.
app.get('/api/overtime', requireAuth, (req, res) => {
  const row = db.prepare('SELECT hours, updated_at FROM overtime_balances WHERE user_id = ?').get(req.session.userId);
  if (!row) return res.json(null);
  const history = db.prepare('SELECT hours, note, created_at FROM overtime_history WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT 10').all(req.session.userId);
  res.json({ ...row, history });
});
app.put('/api/admin/employees/:id/overtime', requireAdmin, async (req, res) => {
  const user = employeeOr404(req, res);
  if (!user) return;
  // Nur Zahl oder nicht-leerer Zahl-Text: Number('') wäre sonst still 0. Bemerkung nur als Text.
  const raw = req.body.hours;
  const hours = typeof raw === 'number' || (typeof raw === 'string' && raw.trim()) ? Number(raw) : NaN;
  if (!Number.isFinite(hours)) return res.status(400).json({ error: 'Ungültiger Stundenwert' });
  const rawNote = req.body.note;
  if (rawNote != null && typeof rawNote !== 'string') return res.status(400).json({ error: 'Ungültige Bemerkung' });
  const note = (rawNote || '').trim() || null;
  db.transaction(() => {
    const old = (db.prepare('SELECT hours FROM overtime_balances WHERE user_id = ?').get(user.id) || {}).hours || 0;
    db.prepare(`
      INSERT INTO overtime_balances (user_id, hours, updated_at) VALUES (?, ?, datetime('now'))
      ON CONFLICT(user_id) DO UPDATE SET hours = excluded.hours, updated_at = excluded.updated_at
    `).run(user.id, hours);
    db.prepare('INSERT INTO overtime_history (user_id, hours, note) VALUES (?, ?, ?)').run(user.id, hours, note);
    // Bei eingeschalteter Stundenerfassung zählt die Änderung als Handbuchung im Konto (Warnungen).
    stunden.bookManual(user.id, old, hours);
  })();
  const formatted = hours.toLocaleString('de-DE', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
  sendPushToUser(user.id, 'Überstunden aktualisiert', `Dein Überstunden-Stand wurde auf ${formatted} Std. aktualisiert.`);
  res.json({ ok: true, hours });
});

// ===== DOCUMENTS =====
app.get('/api/documents', requireAuth, (req, res) => {
  res.json({
    folders: db.prepare('SELECT * FROM document_folders ORDER BY name ASC').all(),
    documents: db.prepare('SELECT * FROM documents ORDER BY uploaded_at DESC, id DESC').all()
  });
});
// Sucht Dateiname + Beschreibung. Filterung in JS statt SQL LIKE, damit Groß/Kleinschreibung
// bei Umlauten (Ä/Ö/Ü) korrekt behandelt wird (SQLite LIKE kennt das nur für ASCII).
app.get('/api/documents/search', requireAuth, (req, res) => {
  const q = (req.query.q || '').trim().toLowerCase();
  if (!q) return res.json([]);
  const docs = db.prepare('SELECT * FROM documents ORDER BY uploaded_at DESC, id DESC').all();
  const results = docs.filter(d =>
    d.original_name.toLowerCase().includes(q) ||
    (d.description || '').toLowerCase().includes(q)
  );
  res.json(results);
});
app.get('/api/documents/:id/view', requireAuth, (req, res) => {
  const doc = db.prepare('SELECT * FROM documents WHERE id = ?').get(req.params.id);
  if (!doc) return res.status(404).json({ error: 'Nicht gefunden' });
  sendInline(res, path.join(uploadsDir, doc.stored_name), doc.original_name);
});
function sendInline(res, fp, name) {
  if (!fs.existsSync(fp)) return res.status(404).json({ error: 'Datei nicht gefunden' });
  // Dateiname nach RFC 6266 (Umlaute, Gedankenstriche). Hochgeladene Dateien dürfen im Portal nie als
  // eigene Seite mit Skripten laufen: nosniff und eine Sandbox-CSP verhindern das auch bei HTML oder SVG.
  res.setHeader('Content-Disposition', contentDisposition(name, { type: 'inline' }));
  res.setHeader('X-Content-Type-Options', 'nosniff');
  // PDFs ausgenommen: Der eingebaute PDF-Betrachter von Chrome startet in einer Sandbox nicht.
  if (path.extname(name).toLowerCase() !== '.pdf') {
    res.setHeader('Content-Security-Policy', "sandbox; default-src 'none'; img-src 'self'; media-src 'self'; style-src 'unsafe-inline'");
  }
  res.sendFile(fp);
}

// ===== ADMIN: FOLDERS =====
app.post('/api/admin/folders', requireAdmin, (req, res) => {
  const { name, parent_id } = req.body;
  if (!name) return res.status(400).json({ error: 'Name erforderlich' });
  const result = db.prepare('INSERT INTO document_folders (name, parent_id) VALUES (?, ?)').run(name, parent_id||null);
  res.json({ id: result.lastInsertRowid, name, parent_id: parent_id||null });
});
app.put('/api/admin/folders/:id', requireAdmin, (req, res) => {
  const { name } = req.body;
  if (!name) return res.status(400).json({ error: 'Name erforderlich' });
  db.prepare('UPDATE document_folders SET name = ? WHERE id = ?').run(name, req.params.id);
  res.json({ ok: true });
});
app.delete('/api/admin/folders/:id', requireAdmin, (req, res) => {
  const deleteFolderRecursive = (folderId) => {
    const children = db.prepare('SELECT id FROM document_folders WHERE parent_id = ?').all(folderId);
    children.forEach(c => deleteFolderRecursive(c.id));
    const docs = db.prepare('SELECT stored_name FROM documents WHERE folder_id = ?').all(folderId);
    docs.forEach(d => { const p = path.join(uploadsDir, d.stored_name); if (fs.existsSync(p)) fs.unlinkSync(p); });
    db.prepare('DELETE FROM documents WHERE folder_id = ?').run(folderId);
    db.prepare('DELETE FROM document_folders WHERE id = ?').run(folderId);
  };
  deleteFolderRecursive(req.params.id);
  res.json({ ok: true });
});

// ===== ADMIN: DOCUMENTS =====
app.post('/api/admin/documents', requireAdmin, upload.array('files', 30), (req, res) => {
  if (!req.files || !req.files.length) return res.status(400).json({ error: 'Keine Datei' });
  const { folder_id, description } = req.body;
  const insert = db.prepare('INSERT INTO documents (folder_id, original_name, stored_name, description) VALUES (?, ?, ?, ?)');
  req.files.forEach(f => { f.originalname = repairName(f.originalname); });
  const ids = req.files.map(f => insert.run(folder_id||null, f.originalname, f.filename, description||'').lastInsertRowid);
  if (req.files.length === 1) {
    sendPushToAllEmployees('Neues Dokument', `„${req.files[0].originalname}" wurde hochgeladen.`);
  } else {
    sendPushToAllEmployees('Neue Dokumente', `${req.files.length} neue Dokumente wurden hochgeladen.`);
  }
  res.json({ ids });
});
// Dokument umbenennen, Beschreibung ändern oder verschieben, ohne neu hochzuladen (keine Push-Nachricht).
// Die Dateiendung bleibt immer erhalten, sonst erkennt die Vorschau den Dateityp nicht mehr.
app.put('/api/admin/documents/:id', requireAdmin, (req, res) => {
  const doc = db.prepare('SELECT * FROM documents WHERE id = ?').get(req.params.id);
  if (!doc) return res.status(404).json({ error: 'Nicht gefunden' });
  const body = req.body || {};
  let name = doc.original_name;
  if (body.original_name !== undefined) {
    name = String(body.original_name).trim();
    if (!name) return res.status(400).json({ error: 'Name erforderlich' });
    const ext = path.extname(doc.original_name);
    if (ext && path.extname(name).toLowerCase() !== ext.toLowerCase()) name += ext;
  }
  let folderId = doc.folder_id;
  if (body.folder_id !== undefined) {
    folderId = body.folder_id === null || body.folder_id === '' ? null : Number(body.folder_id);
    if (folderId !== null && !db.prepare('SELECT id FROM document_folders WHERE id = ?').get(folderId)) {
      return res.status(400).json({ error: 'Ordner nicht gefunden' });
    }
  }
  const description = body.description !== undefined ? String(body.description).trim() : doc.description;
  db.prepare('UPDATE documents SET original_name = ?, description = ?, folder_id = ? WHERE id = ?').run(name, description, folderId, doc.id);
  res.json({ ok: true });
});
app.delete('/api/admin/documents/:id', requireAdmin, (req, res) => {
  const doc = db.prepare('SELECT * FROM documents WHERE id = ?').get(req.params.id);
  if (!doc) return res.status(404).json({ error: 'Nicht gefunden' });
  const fp = path.join(uploadsDir, doc.stored_name);
  if (fs.existsSync(fp)) fs.unlinkSync(fp);
  db.prepare('DELETE FROM documents WHERE id = ?').run(req.params.id);
  db.prepare('DELETE FROM announcement_attachments WHERE document_id = ?').run(req.params.id);
  res.json({ ok: true });
});

// ===== ANNOUNCEMENTS =====
app.get('/api/announcements', requireAuth, (req, res) => {
  const rows = db.prepare('SELECT * FROM announcements ORDER BY created_at DESC, id DESC LIMIT 20').all();
  // Implizites "gesehen": wer eine Ankündigung abruft, hat sie gesehen. Legt pro
  // Mitarbeiter+Ankündigung höchstens einmal eine Zeile an (erster Abruf zählt).
  const markSeen = db.prepare('INSERT OR IGNORE INTO announcement_reads (announcement_id, user_id) VALUES (?, ?)');
  rows.forEach(a => markSeen.run(a.id, req.session.userId));
  const myReads = db.prepare('SELECT announcement_id, confirmed_at FROM announcement_reads WHERE user_id = ?').all(req.session.userId);
  const confirmedById = new Map(myReads.map(r => [r.announcement_id, r.confirmed_at]));
  res.json(rows.map(a => ({ ...a, confirmed: !!confirmedById.get(a.id), attachments: attachmentsOf(a.id) })));
});
// Anhänge einer Ankündigung in Reihenfolge. kind 'upload': öffnen über /api/announcements/attachments/:id/view
// (view.html?att=id), kind 'document': id ist die Dokument-id (view.html?id=id). Gelöschte Dokumente fallen weg.
const attachmentsStmt = db.prepare(`SELECT a.id, a.original_name, a.document_id, d.original_name AS doc_name
  FROM announcement_attachments a LEFT JOIN documents d ON d.id = a.document_id
  WHERE a.announcement_id = ? ORDER BY a.position, a.id`);
function attachmentsOf(annId) {
  return attachmentsStmt.all(annId).flatMap(r => {
    if (r.document_id == null) return [{ kind: 'upload', id: r.id, name: r.original_name }];
    return r.doc_name ? [{ kind: 'document', id: r.document_id, name: r.doc_name }] : [];
  });
}
app.get('/api/announcements/attachments/:id/view', requireAuth, (req, res) => {
  const att = db.prepare('SELECT * FROM announcement_attachments WHERE id = ? AND document_id IS NULL').get(req.params.id);
  if (!att) return res.status(404).json({ error: 'Nicht gefunden' });
  sendInline(res, path.join(annUploadsDir, att.stored_name), att.original_name);
});
app.post('/api/announcements/:id/confirm', requireAuth, (req, res) => {
  const ann = db.prepare('SELECT id FROM announcements WHERE id = ?').get(req.params.id);
  if (!ann) return res.status(404).json({ error: 'Nicht gefunden' });
  db.prepare('INSERT OR IGNORE INTO announcement_reads (announcement_id, user_id) VALUES (?, ?)').run(ann.id, req.session.userId);
  db.prepare('UPDATE announcement_reads SET confirmed_at = datetime(\'now\') WHERE announcement_id = ? AND user_id = ?').run(ann.id, req.session.userId);
  res.json({ ok: true });
});
// Admin-Ansicht mit Gelesen-/Bestätigt-Zahlen je Ankündigung.
app.get('/api/admin/announcements', requireAdmin, (req, res) => {
  const totalEmployees = db.prepare(`SELECT COUNT(*) AS n FROM users WHERE role = 'employee' AND left_at IS NULL`).get().n;
  const rows = db.prepare('SELECT * FROM announcements ORDER BY created_at DESC, id DESC LIMIT 20').all();
  const countStmt = db.prepare(`
    SELECT COUNT(*) AS seen, COUNT(confirmed_at) AS confirmed
    FROM announcement_reads WHERE announcement_id = ?
  `);
  // Wer eine Pflicht-Ankündigung noch nicht bestätigt hat, namentlich (nur für Ankündigungen mit Bestätigung).
  const missingStmt = db.prepare(`
    SELECT u.full_name FROM users u
    LEFT JOIN announcement_reads r ON r.user_id = u.id AND r.announcement_id = ?
    WHERE u.role = 'employee' AND u.left_at IS NULL AND r.confirmed_at IS NULL
  `);
  res.json(rows.map(a => ({
    ...a, totalEmployees, ...countStmt.get(a.id), attachments: attachmentsOf(a.id),
    missing: a.requires_confirmation ? missingStmt.all(a.id).map(u => u.full_name).sort((x, y) => x.localeCompare(y, 'de')) : [],
  })));
});
// JSON (nur Text) oder multipart mit Dateien (Feld "files") und document_ids (JSON-Liste vorhandener Dokumente).
app.post('/api/admin/announcements', requireAdmin, annUpload.array('files', 10), (req, res) => {
  const files = req.files || [];
  const fail = (status, error) => {
    files.forEach(f => fs.rmSync(f.path, { force: true }));
    return res.status(status).json({ error });
  };
  const { title, body } = req.body || {};
  const requiresConfirmation = [true, 'true', '1', 1, 'on'].includes((req.body || {}).requires_confirmation);
  if (!title || !String(title).trim()) return fail(400, 'Titel erforderlich');
  let docIds = (req.body || {}).document_ids || [];
  if (typeof docIds === 'string') { try { docIds = JSON.parse(docIds); } catch { return fail(400, 'Ungültige Dokumentliste'); } }
  if (!Array.isArray(docIds) || docIds.some(id => !Number.isInteger(Number(id)))) return fail(400, 'Ungültige Dokumentliste');
  docIds = [...new Set(docIds.map(Number))];
  const docExists = db.prepare('SELECT id FROM documents WHERE id = ?');
  if (docIds.some(id => !docExists.get(id))) return fail(400, 'Ein ausgewähltes Dokument gibt es nicht mehr. Bitte die Seite neu laden.');
  files.forEach(f => { f.originalname = repairName(f.originalname); });
  const t = String(title).trim(), b = String(body || '').trim();
  const id = db.transaction(() => {
    const annId = db.prepare('INSERT INTO announcements (title, body, requires_confirmation) VALUES (?, ?, ?)').run(t, b, requiresConfirmation ? 1 : 0).lastInsertRowid;
    const ins = db.prepare('INSERT INTO announcement_attachments (announcement_id, original_name, stored_name, document_id, position) VALUES (?, ?, ?, ?, ?)');
    let pos = 0;
    files.forEach(f => ins.run(annId, f.originalname, f.filename, null, pos++));
    docIds.forEach(d => ins.run(annId, null, null, d, pos++));
    return annId;
  })();
  const count = files.length + docIds.length;
  sendPushToAllEmployees(t, (b || 'Neue Ankündigung im Portal.') + (count ? ` (${count === 1 ? '1 Anhang' : count + ' Anhänge'})` : ''));
  res.json({ id });
});
app.delete('/api/admin/announcements/:id', requireAdmin, (req, res) => {
  const files = db.prepare('SELECT stored_name FROM announcement_attachments WHERE announcement_id = ? AND stored_name IS NOT NULL').all(req.params.id);
  files.forEach(f => fs.rmSync(path.join(annUploadsDir, f.stored_name), { force: true }));
  db.prepare('DELETE FROM announcement_attachments WHERE announcement_id = ?').run(req.params.id);
  db.prepare('DELETE FROM announcement_reads WHERE announcement_id = ?').run(req.params.id);
  db.prepare('DELETE FROM announcements WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

// ===== CODES (Türen, WLAN, Schlösser, usw.) =====
app.get('/api/access-codes', requireAuth, (req, res) => {
  const rows = db.prepare('SELECT id, label, code, note FROM access_codes ORDER BY label COLLATE NOCASE ASC').all();
  res.json(rows);
});
app.post('/api/admin/access-codes', requireAdmin, (req, res) => {
  const { label, code, note } = req.body;
  if (!label || !label.trim() || !code || !code.trim()) return res.status(400).json({ error: 'Bezeichnung und Code erforderlich' });
  const result = db.prepare('INSERT INTO access_codes (label, code, note) VALUES (?, ?, ?)').run(label.trim(), code.trim(), (note||'').trim() || null);
  res.json({ id: result.lastInsertRowid });
});
app.put('/api/admin/access-codes/:id', requireAdmin, (req, res) => {
  const { label, code, note } = req.body;
  if (!label || !label.trim() || !code || !code.trim()) return res.status(400).json({ error: 'Bezeichnung und Code erforderlich' });
  db.prepare("UPDATE access_codes SET label=?, code=?, note=?, updated_at=datetime('now') WHERE id=?").run(label.trim(), code.trim(), (note||'').trim() || null, req.params.id);
  res.json({ ok: true });
});
app.delete('/api/admin/access-codes/:id', requireAdmin, (req, res) => {
  db.prepare('DELETE FROM access_codes WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

app.get('/', (req, res) => res.redirect('/login.html'));
// Rücksprung aus den Programmen (Knopf "Start"), je nach Rolle an die passende Stelle. Der Hash #programme
// wertet admin.js nicht aus, Admins landen immer auf der Startseite (dort stehen die Programme).
app.get('/zurueck', (req, res) => {
  if (!req.session.userId) return res.redirect('/login.html');
  res.redirect(req.session.role === 'admin' ? '/admin.html#programme' : '/employee.html');
});
// Letzter Fehler-Handler: kurze Meldung als JSON, nie Stacktrace oder Programmpfade (auch ohne NODE_ENV=production).
// Fehler mit 4xx-Status (z. B. kaputtes JSON) behalten ihren Status.
// Upload-Grenzen von multer (LIMIT_*) sind kein interner Fehler: Wiederholen hilft nicht, also klare Meldung.
const UPLOAD_LIMIT_MESSAGES = {
  LIMIT_FILE_COUNT: 'Zu viele Dateien auf einmal.',
  LIMIT_UNEXPECTED_FILE: 'Zu viele Dateien auf einmal.',
};
app.use((err, req, res, next) => {
  if (err instanceof multer.MulterError && !res.headersSent) {
    if (err.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: 'Die Datei ist zu groß (höchstens 50 MB).' });
    return res.status(400).json({ error: UPLOAD_LIMIT_MESSAGES[err.code] || 'Der Upload ist zu groß oder hat zu viele Teile.' });
  }
  const status = err.status >= 400 && err.status < 500 ? err.status : 500;
  if (status === 500) console.error('Fehler bei', req.method, req.originalUrl, err.message);
  if (res.headersSent) return res.end();
  res.status(status).json({ error: status === 500 ? 'Interner Fehler. Bitte erneut versuchen.' : 'Ungültige Anfrage.' });
});

const PORT = process.env.PORT || 3000;
if (require.main === module) {
  app.listen(PORT, () => console.log(`Munich Flavour läuft auf http://localhost:${PORT}`));
  // Mitarbeiter-Anleitung aus dem Repository unter Dokumente, „Anleitungen“ ablegen bzw. ersetzen (modules/anleitung.js).
  const { syncAnleitung } = require('./modules/anleitung');
  syncAnleitung({
    db, uploadsDir, src: path.join(__dirname, 'Anleitung Mitarbeiter', 'Munich_Flavour_Anleitung.pdf'),
    send: (title, body) => sendPushToAllEmployees(title, body),
  }).then((r) => console.log(`Anleitung: ${r}`)).catch((err) => console.error('Anleitung ablegen fehlgeschlagen:', err.message));
  // Crew-Planung aus Rentman alle 15 Minuten abgleichen (modules/eventabschluss/sync.js), nur mit Rentman-Zugang.
  if (process.env.RENTMAN_API) eventabschluss.sync.start();
  // Erinnerungen zum Eventabschluss (Push am Eventende und bei überfälligen Listen), alle 5 Minuten.
  if (process.env.RENTMAN_API) eventabschluss.reminders.start();
  // Einsätze in der App: Einladungen lesen, Verfügbarkeiten schreiben, Pushes zur Einteilung, alle 5 Minuten.
  if (process.env.RENTMAN_API) einsatz.jobs.start();
  // Personalakte: Erinnerungen (Hygienebelehrung, Immatrikulation, Führerschein) alle 6 Stunden.
  personal.reminders.start();
  // Stundenerfassung: Erinnerung „Stunden eintragen“ am Tag nach der Einteilung, alle 15 Minuten.
  stunden.reminders.start();
  // Push „Neue Auslage“ an die Admins (modules/buchhaltung/auslagenPush.js), nur mit eingerichteter Buchhaltung.
  if (process.env.BUCHHALTUNG_URL && process.env.BUCHHALTUNG_TOKEN) {
    const { createAuslagenPoller } = require('./modules/buchhaltung/auslagenPush');
    const auslagen = createAuslagenPoller({ db, url: process.env.BUCHHALTUNG_URL, token: process.env.BUCHHALTUNG_TOKEN, send: (title, body, url) => sendPushToAdmins(title, body, url, 'buchhaltung') });
    setTimeout(() => auslagen.poll(), 30 * 1000).unref();
    setInterval(() => auslagen.poll(), 3 * 60 * 1000).unref();
    // Push „Postfach-Abruf gestört“ (modules/buchhaltung/postfachPush.js), einmal je Beginn einer Störung.
    const { createPostfachPoller } = require('./modules/buchhaltung/postfachPush');
    const postfach = createPostfachPoller({ db, url: process.env.BUCHHALTUNG_URL, token: process.env.BUCHHALTUNG_TOKEN, send: (title, body, url) => sendPushToAdmins(title, body, url, 'buchhaltung') });
    setTimeout(() => postfach.poll(), 45 * 1000).unref();
    setInterval(() => postfach.poll(), 5 * 60 * 1000).unref();
  }
}
module.exports = { app, db, push: { sendPushToAdmins, sendPushToAllEmployees, sendPushToUser } };
