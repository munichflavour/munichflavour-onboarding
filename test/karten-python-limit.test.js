// S10: Der Kartengenerator (Python) liest höchstens 12 MB je Anfrage und antwortet sonst 413, ohne den Body zu lesen.
// Läuft nur, wenn python3 vorhanden ist. PyMuPDF und das Kartenmodul werden durch Platzhalter ersetzt.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const DIR = path.join(__dirname, '..', 'tools', 'cocktailkarte');
const python = process.env.PYTHON || 'python3';
const hasPython = spawnSync(python, ['--version']).status === 0;

const HARNESS = `
import json, socket, sys, threading, types
sys.path.insert(0, sys.argv[1])
sys.modules['pymupdf'] = types.ModuleType('pymupdf')
ck = types.ModuleType('cocktailkarte')
class KartenFehler(Exception): pass
ck.KartenFehler = KartenFehler
ck.KARTENARTEN = {}
ck.alle_projekte = lambda: []
sys.modules['cocktailkarte'] = ck
import app
server = app.Server(('127.0.0.1', 0), app.Handler)
threading.Thread(target=server.serve_forever, daemon=True).start()
port = server.server_address[1]
def post(length):
    s = socket.create_connection(('127.0.0.1', port), timeout=3)
    s.sendall(f'POST /api/entwurf HTTP/1.1\\r\\nHost: x\\r\\nContent-Type: application/json\\r\\nContent-Length: {length}\\r\\n\\r\\n'.encode())
    try:
        data = s.recv(200).decode('latin-1')
        return int(data.split(' ')[1]) if data else 'leer'
    except socket.timeout:
        return 'wartet'
    finally:
        s.close()
print(json.dumps({'gross': post(13 * 1024 * 1024), 'negativ': post(-1)}))
server.shutdown()
`;

test('Body über 12 MB: 413 ohne zu lesen, negative Länge: 400', { skip: !hasPython && 'python3 fehlt' }, () => {
  const r = spawnSync(python, ['-c', HARNESS, DIR], { encoding: 'utf8', timeout: 30000 });
  assert.equal(r.status, 0, r.stderr);
  const out = JSON.parse(r.stdout.trim().split('\n').pop());
  assert.equal(out.gross, 413);
  assert.equal(out.negativ, 400);
});
