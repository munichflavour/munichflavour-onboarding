// Rentman-Zugang für die Admin-Übersicht „Verfügbarkeiten“: nur lesen (Einladungen, Funktion, Projekt).
// Jeder andere Pfad und jede andere Methode wird abgelehnt. Der Token (RENTMAN_API) steht nie in Fehlermeldungen.
const { RentmanError, token } = require('../catering/rentman');

const API = 'https://api.rentman.net';
const PAGE = 300;
const ID = /^\d+$/;
const ALLOWED = [
  ['GET', /^\/invitations$/],
  ['GET', /^\/projectfunctions\/\d+$/],
  ['GET', /^\/projects\/\d+$/],
];
let sleep = ms => new Promise(r => setTimeout(r, ms));

function detailOf(text, auth) {
  let out = String(text || '');
  try {
    const j = JSON.parse(out);
    const msg = j.message || j.error || j.errors_message;
    if (typeof msg === 'string') out = msg;
  } catch { /* kein JSON */ }
  if (auth) out = out.split(auth).join('***');
  return out.replace(/\s+/g, ' ').trim().slice(0, 300);
}

async function request(method, path, query = {}) {
  if (!ALLOWED.some(([m, re]) => m === method && re.test(path))) throw new RentmanError('Aufruf nicht erlaubt', 405);
  const auth = token();
  if (!auth) throw new RentmanError('Rentman-Token (RENTMAN_API) ist nicht konfiguriert', 503);
  const url = new URL(API + path);
  Object.entries(query).forEach(([k, v]) => url.searchParams.set(k, String(v)));
  const headers = { Authorization: `Bearer ${auth}` };
  for (let attempt = 0; attempt < 4; attempt++) {
    let res;
    try {
      res = await fetch(url, { method, headers, signal: AbortSignal.timeout(60000) });
    } catch {
      if (attempt < 2) { await sleep(1000); continue; }
      throw new RentmanError('Rentman nicht erreichbar', 502);
    }
    if (res.status === 429 && attempt < 3) { await sleep(1500 * (attempt + 1)); continue; }
    if (!res.ok) {
      const err = new RentmanError(`Rentman antwortet mit Fehler ${res.status}`, res.status);
      err.detail = detailOf(await res.text().catch(() => ''), auth);
      throw err;
    }
    try { return await res.json(); } catch { throw new RentmanError('Rentman lieferte keine gültige Antwort', 502); }
  }
  throw new RentmanError('Rentman nicht erreichbar', 502);
}

async function getAll(path, query = {}) {
  const rows = [];
  for (let offset = 0; ; offset += PAGE) {
    const body = await request('GET', path, { ...query, limit: PAGE, offset });
    const data = (body && body.data) || [];
    rows.push(...data);
    if (data.length < PAGE) return rows;
  }
}
const need = id => { if (!ID.test(String(id))) throw new RentmanError('Ungültige Id', 400); return String(id); };
const idOf = ref => (ref === null || ref === undefined ? null : String(ref).split('/').pop() || null);

const fetchInvitations = () => getAll('/invitations');
async function fetchFunction(id) {
  const d = (await request('GET', `/projectfunctions/${need(id)}`)).data;
  return d ? { projectId: idOf(d.project), name: String(d.name || '').trim() || null } : null;
}
async function fetchProject(id) {
  const d = (await request('GET', `/projects/${need(id)}`, { fields: 'id,number,name' })).data;
  return d ? { name: String(d.name || '').trim() || null, number: d.number === null || d.number === undefined ? null : String(d.number) } : null;
}
module.exports = { request, fetchInvitations, fetchFunction, fetchProject, idOf, _setSleep: fn => { sleep = fn; } };
