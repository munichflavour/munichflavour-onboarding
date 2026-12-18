// Rentman-Zugang der Stundenerfassung: nur lesen, nur Zeiteinträge und Abwesenheitsarten.
// Jeder andere Pfad wird abgelehnt. Der Token (RENTMAN_API) steht nie in Fehlermeldungen.
const { RentmanError, token } = require('../catering/rentman');

const API = 'https://api.rentman.net';
const PAGE = 300;
const ALLOWED = [/^\/timeregistration$/, /^\/leavetypes$/];
let sleep = ms => new Promise(r => setTimeout(r, ms));

async function get(path, query = {}) {
  if (!ALLOWED.some(re => re.test(path))) throw new RentmanError('Aufruf nicht erlaubt', 405);
  const auth = token();
  if (!auth) throw new RentmanError('Rentman-Token (RENTMAN_API) ist nicht konfiguriert', 503);
  const url = new URL(API + path);
  Object.entries(query).forEach(([k, v]) => url.searchParams.set(k, String(v)));
  for (let attempt = 0; attempt < 4; attempt++) {
    let res;
    try {
      res = await fetch(url, { headers: { Authorization: `Bearer ${auth}` }, signal: AbortSignal.timeout(60000) });
    } catch {
      if (attempt < 2) { await sleep(1000); continue; }
      throw new RentmanError('Rentman nicht erreichbar', 502);
    }
    if (res.status === 429 && attempt < 3) { await sleep(1500 * (attempt + 1)); continue; }
    if (!res.ok) throw new RentmanError(`Rentman antwortet mit Fehler ${res.status}`, res.status);
    try { return await res.json(); } catch { throw new RentmanError('Rentman lieferte keine gültige Antwort', 502); }
  }
  throw new RentmanError('Rentman nicht erreichbar', 502);
}

async function getAll(path, query = {}) {
  const rows = [];
  for (let offset = 0; ; offset += PAGE) {
    const body = await get(path, { ...query, limit: PAGE, offset });
    const data = (body && Array.isArray(body.data)) ? body.data : [];
    rows.push(...data);
    if (data.length < PAGE) return rows;
  }
}

// Zeiteinträge mit Beginn ab fromDay (einschließlich) bis toDay (ausschließlich), Tage als JJJJ-MM-TT.
const fetchTimes = (fromDay, toDay) => getAll('/timeregistration', { 'start[gte]': `${fromDay}T00:00:00`, 'start[lt]': `${toDay}T00:00:00` });
// Ids der Abwesenheitsarten, die echte Arbeit sind (Rentman-Typ „G“, Gearbeitet). Korrekturen, Urlaub, Krankheit zählen nicht.
async function fetchWorkTypes() {
  return new Set((await getAll('/leavetypes')).filter(t => t && t.type === 'G').map(t => String(t.id)));
}

module.exports = { fetchTimes, fetchWorkTypes, _setSleep: fn => { sleep = fn; } };
