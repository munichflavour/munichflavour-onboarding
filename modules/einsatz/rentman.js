// Rentman-Zugang für Einsätze in der App. Lesen: Einladungen, Funktion, Projekt, Verfügbarkeiten einer Person.
// Schreiben nur Verfügbarkeiten (crewavailability): anlegen, ändern, löschen. Jeder andere Pfad wird abgelehnt.
// Der Token (RENTMAN_API) steht nie in Fehlermeldungen. Schreibende Aufrufe werden nie wiederholt; bei unklarem
// Ausgang trägt der Fehler „unsicher“ (dann erst nachsehen, ob der Eintrag schon da ist).
const { RentmanError, token } = require('../catering/rentman');

const API = 'https://api.rentman.net';
const PAGE = 300;
const ID = /^\d+$/;
const ALLOWED = [
  ['GET', /^\/invitations$/],
  ['GET', /^\/projectfunctions\/\d+$/],
  ['GET', /^\/projects\/\d+$/],
  ['GET', /^\/crew\/\d+\/crewavailability$/],
  ['POST', /^\/crew\/\d+\/crewavailability$/],
  ['PUT', /^\/crewavailability\/\d+$/],
  ['DELETE', /^\/crewavailability\/\d+$/],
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

async function request(method, path, body, query = {}) {
  if (!ALLOWED.some(([m, re]) => m === method && re.test(path))) throw new RentmanError('Aufruf nicht erlaubt', 405);
  const auth = token();
  if (!auth) throw new RentmanError('Rentman-Token (RENTMAN_API) ist nicht konfiguriert', 503);
  const url = new URL(API + path);
  Object.entries(query).forEach(([k, v]) => url.searchParams.set(k, String(v)));
  const headers = { Authorization: `Bearer ${auth}` };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const isRead = method === 'GET';
  const unsure = message => { const e = new RentmanError(message, 502); if (!isRead) e.unsicher = true; return e; };
  for (let attempt = 0; attempt < 4; attempt++) {
    let res;
    try {
      res = await fetch(url, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(60000) });
    } catch {
      if (isRead && attempt < 2) { await sleep(1000); continue; }
      throw unsure('Rentman nicht erreichbar');
    }
    if (res.status === 429 && isRead && attempt < 3) { await sleep(1500 * (attempt + 1)); continue; }
    if (!res.ok) {
      const err = new RentmanError(`Rentman antwortet mit Fehler ${res.status}`, res.status);
      err.detail = detailOf(await res.text().catch(() => ''), auth);
      if (!isRead && res.status >= 500) err.unsicher = true;
      throw err;
    }
    if (method === 'DELETE') return null;
    try { return await res.json(); } catch { throw unsure('Rentman lieferte keine gültige Antwort'); }
  }
  throw unsure('Rentman nicht erreichbar');
}

async function getAll(path, query = {}) {
  const rows = [];
  for (let offset = 0; ; offset += PAGE) {
    const body = await request('GET', path, undefined, { ...query, limit: PAGE, offset });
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
  const d = (await request('GET', `/projects/${need(id)}`, undefined, { fields: 'id,number,name' })).data;
  return d ? { name: String(d.name || '').trim() || null, number: d.number === null || d.number === undefined ? null : String(d.number) } : null;
}
const listAvailability = async crewId => getAll(`/crew/${need(crewId)}/crewavailability`);
async function createAvailability(crewId, { start, end, status, remark }) {
  const res = await request('POST', `/crew/${need(crewId)}/crewavailability`, { start, end, status, remark });
  const id = res && res.data && res.data.id;
  if (id === undefined || id === null) { const e = new RentmanError('Rentman lieferte keine Id', 502); e.unsicher = true; throw e; }
  return { id: String(id) };
}
const updateAvailability = async (id, body) => request('PUT', `/crewavailability/${need(id)}`, body);
const deleteAvailability = async id => request('DELETE', `/crewavailability/${need(id)}`);

module.exports = { request, fetchInvitations, fetchFunction, fetchProject, listAvailability, createAvailability, updateAvailability, deleteAvailability, idOf, _setSleep: fn => { sleep = fn; } };
