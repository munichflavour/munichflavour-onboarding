// ===== BUCHHALTUNG (eigener Railway-Dienst, erreichbar nur über /buchhaltung) =====
// Die Buchhaltungs-App hat keine öffentliche Adresse. Das Portal prüft die Anmeldung und reicht die Anfrage weiter
// (Reverse Proxy nach dem Muster von /karten). Die App vertraut den Kopfzeilen x-buchhaltung-user/-name/-role nur mit
// dem gemeinsamen Token. Die Rolle (admin oder scanner) bestimmt das Portal aus seinen Freigaben; PORTAL_ADMIN_USERS der
// App gilt nur noch ohne diese Kopfzeile.
//   BUCHHALTUNG_URL    Adresse des Dienstes, z. B. http://buchhaltung.railway.internal:8080 (privates Netz)
//   BUCHHALTUNG_TOKEN  gemeinsames Geheimnis (in der App: PORTAL_TOKEN)
// Mitarbeiter (Rolle employee) erreichen nur die Scan-Seite und die Scanner-API, Admins alles.
// Der Proxy muss vor jedem Body-Parser eingebunden sein, damit Uploads (bis 20 Dateien je 25 MB) durchstreamen.
const http = require('http');

const USERNAME_RE = /^[A-Za-z0-9._-]{1,64}$/;          // nach Kleinschreibung wie in der App: ^[a-z0-9._-]{1,64}$
const MAX_NAME = 80;
const EMPLOYEE_PAGES = new Set(['/scan', '/scan.js', '/style.css', '/amount.js', '/theme.js', '/auth/me']);   // nur GET/HEAD
const EMPLOYEE_PREFIX = '/api/scanner/';
const UNSAFE = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const SYSTEM_USER = 'portal-system';                    // Benutzer, mit dem auslagenPush.js die Buchhaltung abfragt

const text = (res, status, msg) => res.status(status).type('text/plain; charset=utf-8').send(msg);

// Pfad zuerst decodieren, dann Punkte und doppelte Schrägstriche auflösen. Geprüft und weitergeleitet wird
// derselbe neu codierte Pfad, damit die App genau das sieht, was hier erlaubt wurde. null = ungültig.
function canonicalize(rawUrl) {
  const q = rawUrl.indexOf('?');
  const rawPath = q === -1 ? rawUrl : rawUrl.slice(0, q);
  let decoded;
  try { decoded = decodeURIComponent(rawPath); } catch { return null; }
  if (/[\0\\]/.test(decoded)) return null;
  const out = [];
  for (const seg of decoded.split('/')) {
    if (seg === '' || seg === '.') continue;
    if (seg === '..') out.pop();
    else out.push(seg);
  }
  const trailing = out.length > 0 && /\/\.{0,2}$/.test(decoded) ? '/' : '';
  return { path: '/' + out.map(encodeURIComponent).join('/') + trailing, query: q === -1 ? '' : rawUrl.slice(q) };
}

function employeeAllowed(method, p) {
  if ((method === 'GET' || method === 'HEAD') && EMPLOYEE_PAGES.has(p)) return true;
  return p.startsWith(EMPLOYEE_PREFIX) && p.length > EMPLOYEE_PREFIX.length;
}

// Buchhaltung und Finanzen sind dieselbe App, werden Admins aber einzeln freigegeben (adminMayUse). Geprüft wird
// der kleingeschriebene Pfad, denn die App unterscheidet Groß/Klein nicht.
// Nur Finanzen: die Seite /finanzen und ihre Schnittstellen. "Nachtragen" steht in den Einstellungen der Buchhaltung.
function finanzenOnly(p) {
  if (p === '/finanzen' || p === '/finanzen/') return true;
  if (p === '/api/finanzen' || (p.startsWith('/api/finanzen/') && !p.startsWith('/api/finanzen/nachtragen'))) return true;
  return /^\/api\/documents\/\d+\/finance-exclude$/.test(p);
}
// Was die Finanzen-Seite aus dem gemeinsamen Teil braucht: Dateien der App, Anmeldestatus, einzelne Belege, Aufträge.
function finanzenShared(method, p) {
  if (p === '/auth/me' || p.startsWith('/api/jobs/')) return true;
  if (/^\/api\/documents\/\d+\/(file|fill|category|vat)$/.test(p)) return true;
  return (method === 'GET' || method === 'HEAD') && !/^\/(api|auth|internal)(\/|$)/.test(p) && p !== '/' && p !== '/index.html';
}

const first = v => String(v || '').split(',')[0].trim();

// Die Buchhaltung kennt nur Namen aus a-z, Ziffern, Punkt, Unterstrich und Bindestrich (höchstens 64 Zeichen).
// Ein Portal-Name, der so nicht passt (Umlaut, ß, Leerzeichen) oder kleingeschrieben einen Namensvetter hat,
// geht als Ersatzname mit der Konto-Nummer hinüber, z. B. "Max Straßer" (Konto 6) als "max.strasser-u6".
// Der Ersatzname ist stabil, solange das Konto besteht, und kann wegen "-u<Nummer>" keinem anderen Konto gehören.
const UMLAUTE = { 'ä': 'ae', 'ö': 'oe', 'ü': 'ue', 'ß': 'ss' };
function ersatzname(lower, id) {
  const suffix = `-u${id}`;
  const slug = lower.replace(/[äöüß]/g, c => UMLAUTE[c])
    .normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, '.').replace(/[^a-z0-9._-]/g, '')
    .replace(/([._-])[._-]+/g, '$1').replace(/^[._-]+|[._-]+$/g, '');
  return (slug || 'konto').slice(0, 64 - suffix.length) + suffix;
}

// encodeURIComponent wirft bei einem einzelnen Surrogat (URIError); dann geht der Benutzername mit (URL-sicher).
function nameHeader(name, username) {
  try { return encodeURIComponent(name); } catch { return username; }
}

// Unsichere Methoden nur von der eigenen Seite. Hinter dem TLS-Proxy von Railway zählt auch die öffentliche
// Adresse aus X-Forwarded-Host/-Proto (ein Browser kann diese Kopfzeilen von fremden Seiten aus nicht setzen).
function sameOrigin(req) {
  if (req.get('sec-fetch-site') === 'same-origin') return true;
  const origin = req.get('origin');
  if (!origin || origin === 'null') return false;
  let o;
  try { o = new URL(origin); } catch { return false; }
  if (o.host === req.get('host')) return true;
  const fwdHost = first(req.get('x-forwarded-host'));
  const fwdProto = first(req.get('x-forwarded-proto'));
  return Boolean(fwdHost && fwdProto) && o.origin === `${fwdProto}://${fwdHost}`;
}

function createBuchhaltungProxy({ db, url = process.env.BUCHHALTUNG_URL, token = process.env.BUCHHALTUNG_TOKEN, timeoutMs = 15 * 60 * 1000,
  adminMayUse = () => true } = {}) {
  let ziel = null;
  try {
    if (url) {
      const u = new URL(url);
      if (u.protocol !== 'http:') throw new Error('nur http:// im privaten Netz');
      ziel = { host: u.hostname, port: Number(u.port) || 80 };
    }
  } catch (e) { console.error('BUCHHALTUNG_URL ungültig:', e.message); }
  const findUser = db.prepare('SELECT id, username, full_name, role FROM users WHERE id = ?');
  const countSame = db.prepare('SELECT COUNT(*) AS n FROM users WHERE lower(username) = ?');

  return function buchhaltungProxy(req, res) {
    const user = req.session && req.session.userId ? findUser.get(req.session.userId) : null;
    if (!user) {
      if (req.method === 'GET' && !/^\/(api|auth)\//.test(req.path)) return res.redirect('/login.html');
      return res.status(401).json({ error: 'Nicht angemeldet' });
    }
    if (!ziel || !token) return text(res, 503, 'Die Buchhaltung ist nicht eingerichtet (Variable BUCHHALTUNG_URL oder BUCHHALTUNG_TOKEN fehlt).');
    if (req.originalUrl === '/buchhaltung') return res.redirect('/buchhaltung/');

    const pfad = canonicalize(req.url);
    if (!pfad) return text(res, 400, 'Ungültige Adresse.');
    // /internal beantwortet die Buchhaltung nur dem Portal-Server selbst (Push „Neue Auslage“), nie Besuchern.
    // Groß/Klein egal, denn die Buchhaltung unterscheidet es auch nicht.
    const lowerPath = pfad.path.toLowerCase();
    if (lowerPath === '/internal' || lowerPath.startsWith('/internal/')) return text(res, 404, 'Nicht gefunden.');
    // Unter diesem Namen fragt das Portal selbst die Buchhaltung ab; ein Konto mit diesem Namen kommt nie durch.
    if (String(user.username).toLowerCase() === SYSTEM_USER) return text(res, 403, 'Kein Zugriff.');
    // Mitarbeiter dürfen nur scannen; Admins je nach Freigabe Buchhaltung, Finanzen oder beides (sonst wie Mitarbeiter).
    const darfBuch = user.role === 'admin' && adminMayUse(req.session.userId, 'buchhaltung');
    const darfFin = user.role === 'admin' && adminMayUse(req.session.userId, 'finanzen');
    const erlaubt = finanzenOnly(lowerPath) ? darfFin
      : darfBuch || employeeAllowed(req.method, pfad.path) || (darfFin && finanzenShared(req.method, lowerPath));
    if (!erlaubt) {
      // Wer über die Programmkarte kommt, landet dort, wo er hindarf: Buchhaltung, Finanzen oder Scan-Seite.
      const seiten = user.role === 'admin' ? ['/', '/index.html', '/finanzen', '/finanzen/'].includes(lowerPath) : pfad.path === '/';
      if ((req.method === 'GET' || req.method === 'HEAD') && seiten) {
        return res.redirect(302, darfBuch ? '/buchhaltung/' : darfFin ? '/buchhaltung/finanzen' : '/buchhaltung/scan');
      }
      return text(res, 403, 'Kein Zugriff.');
    }
    if (UNSAFE.has(req.method) && !sameOrigin(req)) return res.status(403).json({ error: 'Anfrage abgelehnt' });

    const username = String(user.username);
    // Gross/klein-Varianten (z. B. "ADMIN" neben "admin") dürfen nicht als derselbe Benutzer ankommen:
    // ein bereits kleingeschriebener Name gehört eindeutig sich selbst, andere nur ohne Namensvetter.
    let lower = username.toLowerCase();
    if (!USERNAME_RE.test(username) || (username !== lower && countSame.get(lower).n > 1)) {
      lower = ersatzname(lower, user.id);
      // Trägt ein anderes Konto genau diesen Namen, käme es als derselbe Benutzer an: dann lieber gar nicht.
      if (countSame.get(lower).n > 0) {
        return text(res, 403, 'Dein Benutzername kann für die Buchhaltung nicht verwendet werden. Bitte wende dich an die Verwaltung.');
      }
    }
    const name = Array.from(String(user.full_name || '')).slice(0, MAX_NAME).join('') || username;

    const header = { ...req.headers };
    for (const k of Object.keys(header)) if (k.startsWith('x-buchhaltung-')) delete header[k];
    delete header.cookie; delete header.origin; delete header.referer; delete header.authorization;
    Object.assign(header, {
      host: `${ziel.host}:${ziel.port}`,
      'x-buchhaltung-token': token,
      'x-buchhaltung-user': lower,
      'x-buchhaltung-name': nameHeader(name, lower),
      // Rolle in der App: admin nur mit Freigabe für Buchhaltung oder Finanzen (welche Seiten, prüft der Proxy oben).
      'x-buchhaltung-role': darfBuch || darfFin ? 'admin' : 'scanner',
    });

    const pr = http.request({ host: ziel.host, port: ziel.port, path: pfad.path + pfad.query, method: req.method, headers: header }, r => {
      const antwort = { ...r.headers };
      delete antwort['set-cookie'];                       // Cookies der App dürfen das Portal-Cookie nicht berühren
      res.writeHead(r.statusCode, antwort);
      r.on('error', fehler);                             // bricht mitten in der Antwort ab: Antwort an den Browser abbrechen
      r.pipe(res);
    });
    pr.setTimeout(timeoutMs, () => pr.destroy(Object.assign(new Error('Zeitüberschreitung'), { code: 'ZEIT' })));
    // Fehler kommen ins Log (nur der Fehlercode, ohne Adresse oder Inhalt), einmal je Anfrage.
    let gemeldet = false, browserWeg = false;
    function fehler(err) {
      if (browserWeg) return;                            // Browser hat abgebrochen: kein Fehler der Buchhaltung
      if (!gemeldet) console.error('Buchhaltung: Weiterleitung fehlgeschlagen,', err.code || 'ohne Fehlercode');
      gemeldet = true;
      if (res.headersSent) return res.destroy();
      if (err.code === 'ZEIT') return res.status(504).json({ error: 'Die Buchhaltung antwortet nicht. Bitte später erneut versuchen.' });
      res.status(503).json({ error: 'Die Buchhaltung ist nicht erreichbar. Bitte in einer Minute erneut versuchen.' });
    }
    pr.on('error', err => { if (!res.writableEnded && !res.destroyed) fehler(err); });
    res.on('close', () => { if (!res.writableFinished) { browserWeg = true; pr.destroy(); } });   // Browser hat abgebrochen
    req.pipe(pr);
  };
}

module.exports = createBuchhaltungProxy;
module.exports.SYSTEM_USER = SYSTEM_USER;
