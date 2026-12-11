// T8: Rauchtest für den Kartengenerator (Python) im Webbetrieb, wie ihn das Portal startet (KARTEN_WEB=1,
// KARTEN_TOKEN, KARTEN_PORT, KARTEN_HOST, DATEN_ORDNER aus tools/cocktailkarte/app.py und cocktailkarte.py).
// Ohne Token 403, mit Token 200 auf der Startseite. Läuft nur, wenn python3 und PyMuPDF vorhanden sind.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const net = require('node:net');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');

const DIR = path.join(__dirname, '..', 'tools', 'cocktailkarte');
const python = process.env.PYTHON || 'python3';
const hasPython = spawnSync(python, ['--version']).status === 0;
const hasPakete = hasPython && spawnSync(python, ['-c', 'import pymupdf']).status === 0;
const skip = !hasPython ? 'python3 fehlt' : !hasPakete ? 'Python-Paket pymupdf fehlt (tools/cocktailkarte/requirements.txt)' : false;

const TOKEN = 'test-karten-token-abcdef0123456789';
const freePort = () => new Promise(r => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });

test('Webbetrieb: ohne Token 403, mit Token 200 auf die Startseite', { skip, timeout: 30000 }, async () => {
  const port = await freePort();
  const daten = fs.mkdtempSync(path.join(os.tmpdir(), 'karten-test-'));
  const env = { ...process.env, KARTEN_WEB: '1', KARTEN_TOKEN: TOKEN, KARTEN_PORT: String(port), KARTEN_HOST: '127.0.0.1',
    DATEN_ORDNER: daten, PYTHONUNBUFFERED: '1' };
  const child = spawn(python, ['app.py'], { cwd: DIR, env, stdio: ['ignore', 'pipe', 'pipe'] });
  let output = '';
  child.stdout.on('data', c => { output += c; });
  child.stderr.on('data', c => { output += c; });
  const exited = new Promise(r => child.on('exit', code => r(code)));
  try {
    const base = `http://127.0.0.1:${port}`;
    let up = false;
    for (let i = 0; i < 100 && !up && child.exitCode === null; i++) {
      try { await fetch(base + '/'); up = true; } catch { await new Promise(r => setTimeout(r, 100)); }
    }
    assert.ok(up, `Kartengenerator startet nicht:\n${output}`);
    assert.equal((await fetch(base + '/')).status, 403);
    assert.equal((await fetch(base + '/', { headers: { 'x-karten-token': 'falsch' } })).status, 403);
    const ok = await fetch(base + '/', { headers: { 'x-karten-token': TOKEN } });
    assert.equal(ok.status, 200);
    assert.match(ok.headers.get('content-type'), /text\/html/);
  } finally {
    child.kill();
    await exited;
    fs.rmSync(daten, { recursive: true, force: true });
  }
});
