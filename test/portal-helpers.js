// Startet das echte Portal (server.js) mit eigener Datenbank in einem Temp-Ordner.
// Pro Testdatei genau einmal aufrufen: server.js liest PORTAL_DATA_DIR beim ersten require.
const fs = require('fs');
const os = require('os');
const path = require('path');
const bcrypt = require('bcryptjs');

async function startPortal() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'portal-test-'));
  process.env.PORTAL_DATA_DIR = dir;
  const { app, db, push } = require('../server');
  const server = await new Promise(r => { const s = app.listen(0, () => r(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const addUser = (username, password, role = 'employee', fullName = username) =>
    Number(db.prepare('INSERT INTO users (username, password_hash, full_name, role) VALUES (?, ?, ?, ?)')
      .run(username, bcrypt.hashSync(password, 4), fullName, role).lastInsertRowid);
  // Kleiner Browser-Ersatz: merkt sich das Sitzungs-Cookie, schickt Origin wie ein echter Browser.
  // extra.origin: anderer Origin als Text, oder null für eine Anfrage ganz ohne Origin.
  const client = () => {
    let cookie = '';
    const call = async (method, p, body, extra = {}) => {
      const origin = extra.origin === undefined ? base : extra.origin;
      const headers = { ...(origin === null ? {} : { origin }), ...(cookie ? { cookie } : {}), ...extra.headers };
      let payload;
      if (body instanceof FormData) payload = body;
      else if (body !== undefined) { payload = JSON.stringify(body); headers['content-type'] = 'application/json'; }
      const res = await fetch(base + p, { method, headers, body: payload, redirect: 'manual' });
      const set = res.headers.get('set-cookie');
      if (set) cookie = set.split(';')[0];
      const text = await res.text();
      let json = null; try { json = JSON.parse(text); } catch { /* keine JSON-Antwort */ }
      return { status: res.status, json, text, headers: res.headers };
    };
    const login = (u, pw) => call('POST', '/api/login', { username: u, password: pw });
    return { call, login, get cookie() { return cookie; } };
  };
  const close = () => new Promise(r => server.close(() => r()));
  return { app, db, push, base, addUser, client, close, dir };
}

module.exports = { startPortal };
