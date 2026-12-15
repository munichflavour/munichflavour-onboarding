// Projekt in Rentman anlegen: Kunde, Ansprechpartner, Projekt aus Vorlage, Name, Kunde und Ort setzen.
// Nie doppelt: Sperre über den Status in der Datenbank, nach jedem Schritt wird der Fortschritt gespeichert
// und beim Fortsetzen werden erledigte Schritte übersprungen. Es wird nie etwas in Rentman entfernt.
// Inhalte der Anfrage und der Token werden nie geloggt.
const parse = require('./parse');
const { token } = require('../catering/rentman');

const KUNDEN_ORDNER = '/folders/33';
const ORTE_ORDNER = '/folders/35';
const GESPERRT = 'Wird gerade angelegt oder ist schon angelegt';
const ORT_ARTEN = ['keiner', 'kunde', 'vorhanden', 'neu'];
const ID_SCHRITTE = ['kundeId', 'ansprechpartnerId', 'projektId', 'ortId'];
// Was im Hinweis bei einem unsicheren Schritt zu prüfen ist
const SCHRITT_PRUEFEN = { kundeId: 'ob ‚Kunde‘ angelegt wurde', ansprechpartnerId: 'ob ‚Ansprechpartner‘ angelegt wurde',
  projektId: 'ob ‚Projekt‘ angelegt wurde', name: 'ob der Projektname gesetzt wurde', kunde: 'ob der Kunde am Projekt gesetzt wurde',
  ortId: 'ob ‚Ort‘ angelegt wurde', ort: 'ob der Ort am Projekt gesetzt wurde' };
const NICHT_LESBAR = 'Fortschritt nicht lesbar. Bitte in Rentman prüfen, was schon angelegt ist.';

// Anfragen, die in diesem Prozess gerade laufen. Schützt das Fortsetzen (Status bleibt in_arbeit) vor einem zweiten Lauf.
const laufend = new Set();

const text = v => (typeof v === 'string' ? v.trim() : '');
const opt = v => (text(v) || undefined);
const posInt = v => (typeof v === 'number' || (typeof v === 'string' && /^\d+$/.test(v))) && Number.isInteger(Number(v)) && Number(v) > 0;
function isoDate(v) {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}
const deDate = iso => iso.split('-').reverse().join('.');
const hinweis = schritt => `Bitte in Rentman prüfen, ${SCHRITT_PRUEFEN[schritt] || 'was schon angelegt ist'}, bevor du es erneut versuchst.`;
const fail = (status, error, extra = {}) => ({ status, body: { error, ...extra } });

function validate(input) {
  if (!text(input.projektname)) return 'Bitte einen Projektnamen eingeben.';
  if (!isoDate(input.start)) return 'Bitte ein gültiges Startdatum wählen.';
  if (input.end != null && input.end !== '' && !isoDate(input.end)) return 'Bitte ein gültiges Enddatum wählen.';
  if (!posInt(input.vorlageId)) return 'Bitte eine Vorlage wählen.';
  const k = input.kunde;
  if (!k || typeof k !== 'object') return 'Bitte einen Kunden wählen oder anlegen.';
  if (k.id != null) { if (!posInt(k.id)) return 'Bitte einen Kunden wählen oder anlegen.'; }
  else if (!k.neu || typeof k.neu !== 'object' || !text(k.neu.name)) return 'Bitte einen Namen für den neuen Kunden eingeben.';
  else if (k.neu.type != null && !['company', 'private'].includes(k.neu.type)) return 'Bitte Firma oder Privatperson wählen.';
  else if (k.neu.adresse != null && (typeof k.neu.adresse !== 'object' || Array.isArray(k.neu.adresse))) return 'Die Adresse des Kunden ist ungültig.';
  const a = input.ansprechpartner;
  if (k.id == null && (k.neu.type || 'company') === 'company' && a == null) return 'Bitte einen Ansprechpartner für den Firmenkunden eingeben.';
  if (a != null) {
    if (typeof a !== 'object') return 'Ansprechpartner ist ungültig.';
    if (a.id != null) { if (!posInt(a.id)) return 'Ansprechpartner ist ungültig.'; }
    else if (!a.neu || typeof a.neu !== 'object' || !(text(a.neu.firstname) || text(a.neu.lastname))) return 'Bitte einen Namen für den Ansprechpartner eingeben.';
  }
  const o = input.ort;
  if (!o || !ORT_ARTEN.includes(o.art)) return 'Bitte angeben, wo die Veranstaltung stattfindet.';
  if (o.art === 'neu' && !text(o.name)) return 'Bitte einen Namen für den neuen Ort eingeben.';
  if (o.art === 'vorhanden' && !posInt(o.id)) return 'Bitte einen vorhandenen Ort wählen.';
  const b = input.bestaetigt;
  if (b != null && (typeof b !== 'object' || !SCHRITT_PRUEFEN[b.schritt] || !(b.vorhandeneId === null || b.vorhandeneId === undefined || posInt(b.vorhandeneId)))) {
    return 'Bestätigung ist ungültig.';
  }
  return null;
}

function visitOf(o) {
  const v = { street: opt(o.strasse), number: opt(o.hausnummer), postalcode: opt(o.plz), city: opt(o.ort) };
  return Object.values(v).some(Boolean) ? v : undefined;
}

// Was schon in Rentman steht, als Satz für die Fehlermeldung
function bestand(f, rw) {
  const teile = [];
  if (f.kundeId) teile.push(`Kunde (ID ${f.kundeId})`);
  if (f.ansprechpartnerId) teile.push(`Ansprechpartner (ID ${f.ansprechpartnerId})`);
  if (f.projektId) {
    let url = '';
    try { url = rw.projectUrl(f.projektId); } catch { /* ohne Link */ }
    teile.push(`Projekt ${f.projektNummer != null ? f.projektNummer : `(ID ${f.projektId})`}${url ? ` (${url})` : ''}`);
  }
  if (f.ortId) teile.push(`Ort (ID ${f.ortId})`);
  return teile.length ? `Schon in Rentman: ${teile.join(', ')}.` : 'In Rentman wurde noch nichts angelegt.';
}

function todoOf(input, row) {
  const todo = ['Notiz im Projekt ausfüllen'];
  let end = isoDate(input.end) ? input.end : null;
  if (!end) {
    let felder = [];
    try { felder = JSON.parse(row.felder); } catch { /* leer */ }
    end = parse.parseDateRange(parse.normalize(felder).datumText).end;
  }
  if (end && end !== input.start) todo.push(`Zeitraum bis ${deDate(end)} anpassen`);
  if (input.ort.art === 'keiner') todo.push('Ort setzen');
  return todo;
}

// Gibt { status, body } zurück. Alles bis zum ersten await läuft synchron (Sperre ohne Wettlauf).
async function runCreate(db, id, input, userId, rw) {
  input = input && typeof input === 'object' ? input : {};
  const fehler = validate(input);
  if (fehler) return fail(400, fehler);
  const row = db.prepare('SELECT * FROM anfragen WHERE id = ? AND geloescht_at IS NULL').get(id);
  if (!row) return fail(404, 'Anfrage nicht gefunden.');

  if (!token()) return fail(503, 'Rentman ist nicht eingerichtet.');

  const fortsetzen = input.fortsetzen === true;
  if (laufend.has(id) || row.status !== (fortsetzen ? 'in_arbeit' : 'neu')) return fail(409, GESPERRT);
  // Gespeicherter Fortschritt gilt immer, auch nach Ablehnen und Wieder-Öffnen: nie von vorn, wenn schon etwas existiert.
  let f = {};
  if (row.fortschritt) {
    try { f = JSON.parse(row.fortschritt); } catch { f = null; }
    if (!f || typeof f !== 'object' || Array.isArray(f)) return fail(409, NICHT_LESBAR);
  }
  if (f.unsicher) {
    const b = input.bestaetigt;
    if (!b || b.schritt !== f.unsicher.schritt) return fail(409, hinweis(f.unsicher.schritt), { fortschritt: f });
  }
  const now = new Date().toISOString();
  const lock = db.prepare('UPDATE anfragen SET status = \'in_arbeit\', status_by = ?, status_at = ? WHERE id = ? AND status = ?')
    .run(userId, now, id, fortsetzen ? 'in_arbeit' : 'neu');
  if (lock.changes !== 1) return fail(409, GESPERRT);

  const save = () => db.prepare('UPDATE anfragen SET fortschritt = ? WHERE id = ?').run(JSON.stringify(f), id);
  if (f.unsicher) {
    const { schritt } = f.unsicher;
    const vorhanden = input.bestaetigt.vorhandeneId;
    if (ID_SCHRITTE.includes(schritt) && vorhanden != null) {
      f[schritt] = Number(vorhanden);
      if (schritt === 'projektId') delete f.projektNummer;
    }
    delete f.unsicher;
  }
  save();
  laufend.add(id);   // noch synchron, also ohne Lücke nach der Sperre

  // Ein Schritt: übersprungen, wenn schon erledigt. Vor dem Aufruf wird er als unsicher gespeichert, damit ein Absturz
  // mitten im Schritt beim Fortsetzen eine Bestätigung verlangt; nach Erfolg zusammen mit der neuen ID wieder entfernt.
  let aktuell = null;
  const step = async (key, fn) => {
    if (f[key] !== undefined && f[key] !== null && f[key] !== false) return;
    aktuell = key;
    f.unsicher = { schritt: key };
    save();
    f[key] = await fn();
    delete f.unsicher;
    save();
  };

  try {
    const kunde = input.kunde;
    const ort = input.ort;
    await step('kundeId', async () => {
      if (kunde.id != null) return Number(kunde.id);
      const n = kunde.neu;
      return rw.createContact({ type: n.type || 'company', name: text(n.name), firstname: opt(n.firstname), surname: opt(n.surname),
        email: opt(n.email), phone: opt(n.phone), folder: KUNDEN_ORDNER,
        // Die Adresse aus der Anfrage ist die Kundenadresse (ältere Oberfläche: nur bei Ort „Wie Kunde“).
        visit: n.adresse ? visitOf(n.adresse) : ort.art === 'kunde' ? visitOf(ort) : undefined });
    });
    const ap = input.ansprechpartner;
    if (ap) {
      await step('ansprechpartnerId', async () => {
        if (ap.id != null) return Number(ap.id);
        return rw.createContactPerson(f.kundeId, { firstname: opt(ap.neu.firstname), lastname: opt(ap.neu.lastname),
          email: opt(ap.neu.email), phone: opt(ap.neu.phone) });
      });
    }
    await step('projektId', () => rw.createProjectFromTemplate(Number(input.vorlageId), input.start));
    await step('name', async () => {
      const { number } = await rw.renameProject(f.projektId, text(input.projektname));
      f.projektNummer = number;
      return true;
    });
    await step('kunde', async () => { await rw.setClient(f.projektId, f.kundeId, f.ansprechpartnerId || null); return true; });
    if (ort.art === 'neu') {
      await step('ortId', () => rw.createContact({ type: 'company', name: text(ort.name), folder: ORTE_ORDNER, visit: visitOf(ort) }));
    }
    if (ort.art !== 'keiner') {
      const ortKontakt = ort.art === 'neu' ? f.ortId : ort.art === 'vorhanden' ? Number(ort.id) : f.kundeId;
      await step('ort', async () => { await rw.setLocation(f.projektId, ortKontakt); return true; });
    }
  } catch (err) {
    let error = `Rentman hat das Anlegen nicht abgeschlossen. ${bestand(f, rw)} Du kannst es später fortsetzen.`;
    if (err && err.unsicher === true && aktuell) {
      f.unsicher = { schritt: aktuell };
      error = `${error} ${hinweis(aktuell)}`;
    } else delete f.unsicher;   // sicher nicht ausgeführt
    const detail = err && typeof err.detail === 'string' ? err.detail : '';
    if (detail && err.status >= 400 && err.status < 500) error = `${error} Rentman meldet: ${detail}`;
    try { save(); } finally { laufend.delete(id); }
    console.error('[anfragen] Anlegen in Rentman fehlgeschlagen', { id, schritt: aktuell, status: err && err.status, detail });
    return fail(502, error, { fortschritt: f });
  }

  try {
    delete f.unsicher;
    f.todo = todoOf(input, row);   // für später geöffnete Anfragen
    db.prepare(`UPDATE anfragen SET status = 'angelegt', status_by = ?, status_at = ?, rentman_project_id = ?,
      rentman_project_number = ?, fortschritt = ? WHERE id = ?`)
      .run(userId, new Date().toISOString(), f.projektId, f.projektNummer == null ? null : String(f.projektNummer), JSON.stringify(f), id);
  } finally { laufend.delete(id); }
  return { status: 200, body: { projektId: f.projektId, projektNummer: f.projektNummer, url: rw.projectUrl(f.projektId), todo: f.todo } };
}

// Liste für eine schon angelegte Anfrage: gespeicherte, sonst (ältere Anfragen) aus den Formularfeldern abgeleitet
function todoStored(row, fortschritt) {
  if (fortschritt && Array.isArray(fortschritt.todo)) return fortschritt.todo;
  const todo = ['Notiz im Projekt ausfüllen'];
  let felder = [];
  try { felder = JSON.parse(row.felder); } catch { /* leer */ }
  const { start, end } = parse.parseDateRange(parse.normalize(felder).datumText);
  if (end && end !== start) todo.push(`Zeitraum bis ${deDate(end)} anpassen`);
  if (!(fortschritt && fortschritt.ort)) todo.push('Ort setzen');
  return todo;
}

const isRunning = id => laufend.has(Number(id));

module.exports = { runCreate, isRunning, todoStored, KUNDEN_ORDNER, ORTE_ORDNER };
