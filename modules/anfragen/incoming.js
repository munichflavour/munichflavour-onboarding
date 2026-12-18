// Eingang der Website-Anfragen von Netlify (Outgoing Webhook, signiert mit JWS).
// Läuft vor den Body-Parsern und vor dem CSRF-Schutz, weil Netlify weder Cookie noch Origin schickt.
const express = require('express');
const { migrate } = require('./schema');
const { verifyNetlifySignature } = require('./signature');
const { parseNetlifyPayload, normalize, parseDateRange } = require('./parse');

function formatDate(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '');
  return m ? `${m[3]}.${m[2]}.${m[1]}` : '';
}

// Text der Push-Nachricht: Anlass · Datum · N Gäste · Name, leere Teile entfallen.
function pushBody(fields) {
  const n = normalize(fields);
  const { start } = parseDateRange(n.datumText);
  const datum = start ? formatDate(start) : n.datumText;
  return [n.anlass, datum, n.gaeste != null ? `${n.gaeste} Gäste` : '', n.name]
    .filter(Boolean).join(' · ');
}

// Rückruf: Name · Grund
function rueckrufBody(fields) {
  const n = normalize(fields);
  return [n.name, n.grund].filter(Boolean).join(' · ');
}

function mountIncoming(app, db, { secret, notify, formName = 'anfrage', rueckrufFormName = 'rueckruf' }) {
  migrate(db);
  const find = db.prepare('SELECT id FROM anfragen WHERE netlify_id = ?');
  const insert = db.prepare(`INSERT INTO anfragen (netlify_id, quelle, form_name, art, eingang_at, felder)
    VALUES (?, 'netlify', ?, ?, ?, ?)`);

  app.post('/api/anfragen/eingang', express.raw({ type: '*/*', limit: '256kb' }), (req, res) => {
    const key = secret();
    if (!key) return res.status(503).json({ error: 'Eingang nicht eingerichtet.' });
    const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    if (!verifyNetlifySignature(raw, req.get('x-webhook-signature'), key)) {
      return res.status(401).json({ error: 'Signatur ungültig.' });
    }
    let body;
    try { body = JSON.parse(raw.toString('utf8')); } catch { return res.status(400).json({ error: 'Kein gültiges JSON.' }); }
    if (!body || typeof body !== 'object' || Array.isArray(body)) return res.status(400).json({ error: 'Kein gültiges JSON.' });

    const p = parseNetlifyPayload(body);
    // Ohne Formularnamen gilt die Meldung als Anfrage (ältere Webhooks).
    const art = p.formName && p.formName === rueckrufFormName ? 'rueckruf' : 'anfrage';
    if (p.formName && art === 'anfrage' && p.formName !== formName) return res.json({ ignoriert: true });
    if (p.netlifyId && find.get(p.netlifyId)) return res.json({ ok: true, doppelt: true });

    let id;
    try {
      id = Number(insert.run(p.netlifyId || null, p.formName || null, art, p.receivedAt, JSON.stringify(p.fields)).lastInsertRowid);
    } catch (err) {
      if (err && /UNIQUE/.test(err.message)) return res.json({ ok: true, doppelt: true });
      console.error('Anfrage speichern fehlgeschlagen:', err && err.code);
      return res.status(500).json({ error: 'Speichern fehlgeschlagen.' });
    }
    res.json({ ok: true, id });
    try {
      const push = art === 'rueckruf'
        ? { id, title: 'Rückruf erbeten', body: rueckrufBody(p.fields), url: `/anfragen/#${id}` }
        : { id, title: 'Neue Anfrage', body: pushBody(p.fields), url: `/anfragen/#${id}` };
      Promise.resolve(notify(push))
        .catch((err) => console.error('Anfragen-Push fehlgeschlagen:', err && err.name));
    } catch (err) {
      console.error('Anfragen-Push fehlgeschlagen:', err && err.name);
    }
  });
}

module.exports = { mountIncoming };
