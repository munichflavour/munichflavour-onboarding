// Rentman-Schreibzugang für Anfragen. Einziger Ort im Modul, der mit der Rentman-API spricht.
// Erlaubt sind nur GET, POST und PUT, es wird nie etwas entfernt. Der Token (RENTMAN_API) steht
// nie in Fehlermeldungen. Schreibende Aufrufe werden nicht wiederholt (Gefahr doppelter Anlage).
const { RentmanError, token } = require('../catering/rentman');

const API = 'https://api.rentman.net';
const APP = 'https://munichflavour.rentmanapp.com';
const ALLOWED_METHODS = ['GET', 'POST', 'PUT'];
const CACHE_TTL_MS = 10 * 60 * 1000;
const MAX_RESULTS = 10;
const LIMIT = 1500;
const CONTACT_FIELDS = 'id,displayname,type,email_1,phone_1,visit_street,visit_number,visit_postalcode,visit_city,folder';

let sleep = ms => new Promise(r => setTimeout(r, ms));
let templatesCache = null;
let contactsCache = null;

// Nach einer 2xx-Antwort auf einen Schreibaufruf ist der Datensatz evtl. schon angelegt: dann "unsicher".
function unsure(message, isRead) {
  const err = new RentmanError(message, 502);
  if (!isRead) err.unsicher = true;
  return err;
}
// Pflichtwert aus der Antwort eines Schreibaufrufs
function need(res, key) {
  const v = res && res.data && res.data[key];
  if (v === undefined || v === null || v === '') throw unsure('Rentman lieferte eine unvollständige Antwort', false);
  return v;
}

// Einziger Zugang zur API. Pfade wie /projects/:createFromTemplate sind erlaubt.
// Rentmans Fehlermeldung kurz und ohne Schlüssel, damit man im Log und in der Anfrage sieht, was fehlt.
function errorDetail(text, auth) {
  let out = String(text || '');
  try {
    const j = JSON.parse(out);
    const parts = [];
    const msg = j.message || j.error || j.errors_message;
    if (msg && typeof msg === 'string') parts.push(msg);
    const errs = j.errors || (j.data && j.data.errors);
    if (Array.isArray(errs)) errs.forEach(e => parts.push(typeof e === 'string' ? e : [e.field || e.property, e.message || e.error].filter(Boolean).join(': ')));
    else if (errs && typeof errs === 'object') Object.entries(errs).forEach(([k, v]) => parts.push(`${k}: ${Array.isArray(v) ? v.join(', ') : typeof v === 'string' ? v : JSON.stringify(v)}`));
    if (parts.length) out = parts.join('; ');
  } catch { /* kein JSON: Text so nehmen */ }
  if (auth) out = out.split(auth).join('***');
  return out.replace(/\s+/g, ' ').trim().slice(0, 300);
}

async function request(method, path, body, query = {}) {
  if (!ALLOWED_METHODS.includes(method)) throw new RentmanError('Methode nicht erlaubt', 405);
  const auth = token();
  if (!auth) throw new RentmanError('Rentman-Token (RENTMAN_API) ist nicht konfiguriert', 503);
  let url;
  if (/^https:\/\/api\.rentman\.net\/[a-z0-9/_:?&=%.,\-\[\]]*$/i.test(path)) url = new URL(path);   // next_page_url
  else {
    if (!/^\/[a-z0-9/_:-]*$/i.test(path)) throw new RentmanError('Ungültiger Pfad', 400);
    url = new URL(API + path);
  }
  Object.entries(query).forEach(([k, v]) => url.searchParams.set(k, String(v)));
  const headers = { Authorization: `Bearer ${auth}` };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const isRead = method === 'GET';
  for (let attempt = 0; attempt < 4; attempt++) {
    let res;
    try {
      res = await fetch(url, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(60000) });
    } catch (e) {
      if (isRead && attempt < 2) { await sleep(1000); continue; }
      const err = new RentmanError('Rentman nicht erreichbar', 502);
      if (!isRead) err.unsicher = true;   // unklar, ob der Schreibaufruf angekommen ist
      throw err;
    }
    if (res.status === 429 && isRead && attempt < 3) { await sleep(1500 * (attempt + 1)); continue; }
    if (!res.ok) {
      const err = new RentmanError(`Rentman antwortet mit Fehler ${res.status}`, res.status);
      err.detail = errorDetail(await res.text().catch(() => ''), auth);
      if (!isRead && res.status >= 500) err.unsicher = true;   // Serverfehler: Schreibaufruf evtl. doch ausgeführt
      throw err;
    }
    try { return await res.json(); } catch { throw unsure('Rentman lieferte keine gültige Antwort', isRead); }
  }
  throw new RentmanError('Rentman nicht erreichbar', 502);
}

// Alle Zeilen einer Liste, der Cursor next_page_url wird bis zum Ende verfolgt.
async function getAll(path, query) {
  const rows = [];
  let body = await request('GET', path, undefined, { ...query, limit: LIMIT });
  for (let pages = 0; ; pages++) {
    rows.push(...(body.data || []));
    if (!body.next_page_url || pages > 200) return rows;
    body = await request('GET', body.next_page_url);
  }
}

const idOf = ref => (typeof ref === 'string' ? Number(ref.split('/').pop()) : null);
const num = v => { const n = Number(v); if (!Number.isInteger(n) || n <= 0) throw new RentmanError('Ungültige ID', 400); return n; };

const shape = c => ({ id: c.id, name: c.displayname || '', type: c.type || null, email: c.email_1 || null, phone: c.phone_1 || null,
  visit: { street: c.visit_street || '', number: c.visit_number || '', postalcode: c.visit_postalcode || '', city: c.visit_city || '' } });

async function allContacts() {
  if (contactsCache && Date.now() - contactsCache.at < CACHE_TTL_MS) return contactsCache.data;
  const data = await getAll('/contacts', { fields: CONTACT_FIELDS });
  contactsCache = { data, at: Date.now() };
  return data;
}

async function listTemplates() {
  if (templatesCache && Date.now() - templatesCache.at < CACHE_TTL_MS) return templatesCache.data;
  const rows = await getAll('/projecttemplates', { fields: 'id,name' });
  const data = rows.map(t => ({ id: t.id, name: t.name }));
  templatesCache = { data, at: Date.now() };
  return data;
}

const lower = s => String(s || '').trim().toLowerCase();
async function findContacts({ email, name } = {}) {
  if (email && String(email).trim()) {
    const hit = await getAll('/contacts', { email_1: String(email).trim(), fields: CONTACT_FIELDS });
    if (hit.length) return hit.slice(0, MAX_RESULTS).map(shape);
    const e = lower(email);   // der exakte Filter kann Groß und Klein unterscheiden
    const same = (await allContacts()).filter(c => lower(c.email_1) === e);
    if (same.length) return same.slice(0, MAX_RESULTS).map(shape);
  }
  const words = lower(name).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  return (await allContacts()).filter(c => { const n = lower(c.displayname).replace(/\s+/g, ' '); return words.every(w => n.includes(w)); })
    .slice(0, MAX_RESULTS).map(shape);
}

// Straßen vergleichen ohne Groß/Klein, Leerzeichen und die Varianten "str." und "straße"
const normStreet = s => lower(s).replace(/\s+/g, '').replace(/stra(ß|ss)e/g, 'str').replace(/str\./g, 'str').replace(/\./g, '');
async function findLocations({ street, postalcode, query } = {}) {
  const q = lower(query), st = normStreet(street), plz = String(postalcode || '').trim();
  const list = await allContacts();
  const out = list.filter(c => (st && plz && String(c.visit_postalcode || '').trim() === plz && normStreet(c.visit_street) === st)
    || (q && lower(c.displayname).includes(q)));
  return out.slice(0, MAX_RESULTS).map(shape);
}

async function listContactPersons(contactId) {
  const rows = await getAll(`/contacts/${num(contactId)}/contactpersons`, {});
  return rows.map(p => ({ id: p.id, firstname: p.firstname, lastname: p.lastname, email: p.email }));
}

async function createContact({ type, name, firstname, surname, email, phone, folder, visit } = {}) {
  const v = visit || {};
  const body = { type, name, firstname, surname, email_1: email, phone_1: phone, folder };
  // Besuchs-, Post- und Rechnungsadresse sind beim Anlegen immer gleich.
  for (const art of ['visit', 'mailing', 'invoice']) {
    Object.assign(body, { [`${art}_street`]: v.street, [`${art}_number`]: v.number, [`${art}_postalcode`]: v.postalcode, [`${art}_city`]: v.city });
  }
  Object.keys(body).forEach(k => body[k] === undefined && delete body[k]);
  const res = await request('POST', '/contacts', body);
  contactsCache = null;
  return need(res, 'id');
}

async function createContactPerson(contactId, { firstname, lastname, email, phone } = {}) {
  const body = { firstname, lastname, email, phone };
  Object.keys(body).forEach(k => body[k] === undefined && delete body[k]);
  return need(await request('POST', `/contacts/${num(contactId)}/contactpersons`, body), 'id');
}

async function createProjectFromTemplate(templateId, startDate) {
  const res = await request('POST', '/projects/:createFromTemplate', { template: num(templateId), start_date: startDate });
  const id = idOf(need(res, 'path'));
  if (!id) throw unsure('Rentman lieferte keine Projekt-ID', false);
  return id;
}

async function renameProject(projectId, name) {
  const res = await request('PUT', `/projects/${num(projectId)}`, { name });
  return { number: need(res, 'number') };
}

async function setClient(projectId, contactId, contactPersonId) {
  // Rentmans Aktionen (:setClient, :setLocation) wollen die reine Nummer, ein Pfad wie /contacts/12 ergibt 400.
  const body = { client: num(contactId), copy_data: true };
  if (contactPersonId) body.contact_person = num(contactPersonId);
  await request('POST', `/projects/${num(projectId)}/:setClient`, body);
}

async function setLocation(projectId, contactId) {
  await request('POST', `/projects/${num(projectId)}/:setLocation`, { location: num(contactId), copy_data: false, apply_distances: true });   // Strecke und Fahrzeit vom Lager berechnen
}

const projectUrl = projectId => `${APP}/#/projects/${num(projectId)}/details`;

module.exports = { listTemplates, findContacts, findLocations, listContactPersons, createContact, createContactPerson,
  createProjectFromTemplate, renameProject, setClient, setLocation, projectUrl, _request: request,
  _reset() { templatesCache = null; contactsCache = null; },
  _setSleep(fn) { sleep = fn; } };
