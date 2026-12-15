'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  parseNetlifyPayload, normalize, parseDateRange, splitStreet, guessKind,
  splitPersonName, suggestProjectName, suggestTemplate, splitFirmaPerson, noteText,
  sameAsAddress, parseLocationText, eventLocation,
} = require('../modules/anfragen/parse');

function beispiel(extra = []) {
  const list = [
    ['Subject', 'subject', 'Neue Anfrage'],
    ['Name', 'name', 'TESTANFRAGE bitte ignorieren'],
    ['Email', 'email', 'test@example.com'],
    ['Datum', 'datum', '12.6.2027 – 13.6.2027'],
    ['Gäste', 'gaeste', '150'],
    ['Anlass', 'anlass', 'Firmenfeier'],
    ['Straße Und Hausnummer', 'strasse', 'Hauptstr. 11b'],
    ['Plz', 'plz', '85586'],
    ['Ort', 'ort', 'Poing'],
    ['Bar', 'bar', 'Schwarze Bar, Chrombar'],
    ['Getränke', 'getraenke', 'Cocktails, Kaffee'],
    ['Branding', 'branding', 'ja'],
    ['Budget', 'budget', '500'],
    ...extra,
  ];
  return {
    id: 'abc123',
    form_name: 'anfrage',
    created_at: '2026-12-09T18:06:52.000Z',
    data: { ip: '1.2.3.4', user_agent: 'x', referrer: 'y' },
    ordered_human_fields: list.map(([title, name, value]) => ({ title, name, value })),
  };
}

test('parseNetlifyPayload liest Kopfdaten und Felder in Reihenfolge', () => {
  const p = parseNetlifyPayload(beispiel());
  assert.equal(p.netlifyId, 'abc123');
  assert.equal(p.formName, 'anfrage');
  assert.equal(p.receivedAt, '2026-12-09T18:06:52.000Z');
  assert.deepEqual(p.fields[0], { key: 'subject', label: 'Subject', value: 'Neue Anfrage' });
  assert.equal(p.fields[1].label, 'Name');
});

test('parseNetlifyPayload lässt ip, user_agent, referrer weg', () => {
  const b = beispiel([['IP', 'ip', '1.2.3.4'], ['Referrer', 'referrer', 'x']]);
  const p = parseNetlifyPayload(b);
  assert.ok(!p.fields.some((f) => ['ip', 'user_agent', 'referrer'].includes(f.key)));
});

test('parseNetlifyPayload kürzt Werte auf 5000 und Felder auf 60', () => {
  const p = parseNetlifyPayload(beispiel([['Nachricht', 'nachricht', 'x'.repeat(6000)]]));
  assert.equal(p.fields.find((f) => f.key === 'nachricht').value.length, 5000);
  const viele = beispiel(Array.from({ length: 100 }, (_, i) => [`F${i}`, `f${i}`, 'a']));
  assert.equal(parseNetlifyPayload(viele).fields.length, 60);
});

test('parseNetlifyPayload Rückfall auf data und tolerant bei fehlenden Teilen', () => {
  const p = parseNetlifyPayload({ id: 'z', data: { name: 'Anna', plz: 85586, ip: '1' } });
  assert.deepEqual(p.fields, [
    { key: 'name', label: 'name', value: 'Anna' },
    { key: 'plz', label: 'plz', value: '85586' },
  ]);
  assert.ok(!Number.isNaN(Date.parse(p.receivedAt)));
  assert.doesNotThrow(() => parseNetlifyPayload({}));
  assert.doesNotThrow(() => parseNetlifyPayload(null));
  assert.deepEqual(parseNetlifyPayload({}).fields, []);
});

test('normalize ordnet Felder zu', () => {
  const n = normalize(parseNetlifyPayload(beispiel()).fields);
  assert.equal(n.name, 'TESTANFRAGE bitte ignorieren');
  assert.equal(n.email, 'test@example.com');
  assert.equal(n.datumText, '12.6.2027 – 13.6.2027');
  assert.equal(n.gaeste, 150);
  assert.equal(n.anlass, 'Firmenfeier');
  assert.equal(n.strasseHausnr, 'Hauptstr. 11b');
  assert.equal(n.plz, '85586');
  assert.equal(n.ort, 'Poing');
  assert.deepEqual(n.bars, ['Schwarze Bar', 'Chrombar']);
  assert.deepEqual(n.getraenke, ['Cocktails', 'Kaffee']);
  assert.equal(n.branding, 'ja');
  assert.deepEqual(n.weitere, [{ label: 'Budget', value: '500' }]);
});

test('normalize: ältere Bezeichnungen, Groß-/Kleinschreibung, leere Werte', () => {
  const n = normalize([
    { key: 'a', label: 'name oder firma', value: 'Kalb Media GmbH' },
    { key: 'b', label: 'E Mail', value: 'a@b.de' },
    { key: 'c', label: 'VERANSTALTUNGSADRESSE', value: 'Am Messesee 1, Riem' },
    { key: 'd', label: 'Telefon', value: '–' },
    { key: 'e', label: 'Gäste', value: 'ca. 80' },
    { key: 'f', label: 'Bar', value: '' },
    { key: 'g', label: 'Sprache', value: 'de' },
  ]);
  assert.equal(n.name, 'Kalb Media GmbH');
  assert.equal(n.email, 'a@b.de');
  assert.equal(n.adresseFreitext, 'Am Messesee 1, Riem');
  assert.equal(n.telefon, '');
  assert.equal(n.gaeste, 80);
  assert.deepEqual(n.bars, []);
  assert.equal(n.sprache, 'de');
  assert.deepEqual(n.weitere, []);
  assert.equal(normalize([]).gaeste, null);
  assert.doesNotThrow(() => normalize(undefined));
});

test('parseDateRange', () => {
  assert.deepEqual(parseDateRange('19.12.2026'), { start: '2026-12-19', end: null });
  assert.deepEqual(parseDateRange('29.1.2027 – 31.1.2027'), { start: '2027-01-29', end: '2027-01-31' });
  assert.deepEqual(parseDateRange('29.1.2027 - 31.1.2027'), { start: '2027-01-29', end: '2027-01-31' });
  for (const t of ['12.-13.6.2027', '12. - 13.6.2027', '12.–13.6.2027', '12. – 13.6.2027', '12.-13.06.2027']) {
    assert.deepEqual(parseDateRange(t), { start: '2027-06-12', end: '2027-06-13' }, t);
  }
  assert.deepEqual(parseDateRange('28.-30.12.2026'), { start: '2026-12-28', end: '2026-12-30' });
  assert.deepEqual(parseDateRange('2026-11-23'), { start: '2026-11-23', end: null });
  for (const t of ['–', 'bald', '31.02.2027', '', null]) {
    assert.deepEqual(parseDateRange(t), { start: null, end: null });
  }
});

test('splitStreet', () => {
  assert.deepEqual(splitStreet('Hauptstr. 11b'), { strasse: 'Hauptstr.', hausnummer: '11b' });
  assert.deepEqual(splitStreet('Maffeistraße 6 - 8'), { strasse: 'Maffeistraße', hausnummer: '6 - 8' });
  assert.deepEqual(splitStreet('Dieselstraße 6/8'), { strasse: 'Dieselstraße', hausnummer: '6/8' });
  assert.deepEqual(splitStreet('Edenholzhausen 1'), { strasse: 'Edenholzhausen', hausnummer: '1' });
  assert.deepEqual(splitStreet('Am Messesee'), { strasse: 'Am Messesee', hausnummer: '' });
  assert.deepEqual(splitStreet(''), { strasse: '', hausnummer: '' });
});

test('guessKind', () => {
  for (const n of ['Garrett Leight B.V.', 'Kalb Media GmbH', 'AIL Leasing München AG', 'Markt e.V.']) {
    assert.equal(guessKind(n), 'company', n);
  }
  assert.equal(guessKind('Willy Gottbehüt'), 'private');
  assert.equal(guessKind(''), 'private');
});

test('splitPersonName', () => {
  assert.deepEqual(splitPersonName('Dr. Katharina-Lisette Brunner'), { vorname: 'Dr. Katharina-Lisette', nachname: 'Brunner' });
  assert.deepEqual(splitPersonName('Willy'), { vorname: '', nachname: 'Willy' });
});

test('suggestProjectName', () => {
  assert.equal(suggestProjectName('Garrett Leight B.V.', 'Messe'), 'Garrett Leight B.V. - Messe');
  assert.equal(suggestProjectName('Willy', ''), 'Willy');
});

const VORLAGEN = [
  { id: 199, name: 'Schwarze Bar' }, { id: 200, name: 'WohnBar' }, { id: 196, name: 'HolzBar urban' },
  { id: 194, name: 'HolzBar groß' }, { id: 195, name: 'HolzBar klein' }, { id: 197, name: 'Kaffee' },
  { id: 300, name: 'Chrombar' },
];

test('suggestTemplate', () => {
  const s = (bars, getraenke = [], gaeste = null, t = VORLAGEN) => suggestTemplate({ bars, getraenke, gaeste }, t);
  assert.equal(s(['Schwarze Bar']), 199);
  assert.equal(s(['Wohnbar']), 200);
  assert.equal(s(['Holzbar Urban']), 196);
  assert.equal(s(['Holzbar Rustikal'], [], 100), 194);
  assert.equal(s(['Holzbar Rustikal'], [], 99), 195);
  assert.equal(s(['Holzbar Rustikal']), null);
  assert.equal(s([], ['Kaffee']), 197);
  assert.equal(s(['Chrombar']), 300);
  assert.equal(s(['Chrombar'], [], null, VORLAGEN.filter((v) => v.id !== 300)), null);
  assert.equal(s(['Schwarze Bar', 'Wohnbar']), null);
  assert.equal(s(['Schwarze Bar'], [], null, VORLAGEN.filter((v) => v.id !== 199)), null);
  assert.equal(s(['Schwarze Bar'], ['Kaffee']), 199);
  assert.equal(s([], ['Cocktails']), null);
});

test('splitFirmaPerson trennt Firma und Person im Namensfeld', () => {
  assert.deepEqual(splitFirmaPerson('Beispiel Technik GmbH (TEST), Anna Muster'), { firma: 'Beispiel Technik GmbH (TEST)', person: 'Anna Muster' });
  assert.deepEqual(splitFirmaPerson('Anna Muster, Beispiel Technik GmbH'), { firma: 'Beispiel Technik GmbH', person: 'Anna Muster' });
  assert.deepEqual(splitFirmaPerson('Muster AG / Max Mustermann'), { firma: 'Muster AG', person: 'Max Mustermann' });
  assert.deepEqual(splitFirmaPerson('Muster KG - Max Mustermann'), { firma: 'Muster KG', person: 'Max Mustermann' });
  // nichts zu trennen
  for (const n of ['Muster GmbH', 'Erika Muster', 'Muster, Erika', 'Müller-Lüdenscheidt GmbH', 'A GmbH, B GmbH', '', 'Muster GmbH, ']) {
    assert.equal(splitFirmaPerson(n), null, n);
  }
});

test('noteText: Notiz im Aufbau der Vorlage, leere Angaben entfallen', () => {
  const n = normalize([
    { label: 'Name', value: 'Beispiel Technik GmbH, Anna Muster' }, { label: 'Anlass', value: 'Sommerfest' },
    { label: 'Datum', value: '12.06.2027' }, { label: 'Uhrzeit', value: '18:00' }, { label: 'Gäste', value: '150' },
    { label: 'Straße und Hausnummer', value: 'Musterstraße 12' }, { label: 'PLZ', value: '80331' }, { label: 'Ort', value: 'München' },
    { label: 'Bar', value: 'Schwarze Bar' }, { label: 'Getränke', value: 'Cocktails, Kaffee' }, { label: 'Branding', value: 'ja' },
    { label: 'Nachricht', value: 'Bitte alkoholfrei.\nDanke' }, { label: 'Budget', value: '500' },
  ]);
  assert.equal(noteText(n), [
    'Personenanzahl ca.', '150', '',
    'Event', 'Sommerfest', '12.06.2027, 18:00', 'Musterstraße 12, 80331 München', '',
    'Hinweise', 'Bar: Schwarze Bar', 'Getränke: Cocktails, Kaffee', 'Branding: ja', 'Budget: 500',
    'Nachricht des Kunden:', 'Bitte alkoholfrei.', 'Danke',
  ].join('\n'));
  const leer = noteText(normalize([{ label: 'Name', value: 'Erika' }]));
  assert.equal(leer, 'Personenanzahl ca.\n\nEvent\n\nHinweise');
});

// Q6: Start ohne Jahr, Ende mit Jahr („12.6. - 13.6.2027“): Jahr vom Enddatum.
test('parseDateRange: Starttag mit Monat, aber ohne Jahr', () => {
  for (const t of ['12.6. - 13.6.2027', '12.6.-13.6.2027', '12.6. – 13.6.2027', '12.06.–13.06.2027']) {
    assert.deepEqual(parseDateRange(t), { start: '2027-06-12', end: '2027-06-13' }, t);
  }
  assert.deepEqual(parseDateRange('30.6. - 2.7.2027'), { start: '2027-06-30', end: '2027-07-02' });
  assert.deepEqual(parseDateRange('30.12. - 2.1.2028'), { start: '2027-12-30', end: '2028-01-02' }, 'über Silvester');
});

// Q9: Tausenderpunkte bei der Gästezahl.
test('normalize: Gästezahl mit Tausenderpunkt', () => {
  const g = value => normalize([{ key: 'g', label: 'Gäste', value }]).gaeste;
  assert.equal(g('ca. 1.000'), 1000);
  assert.equal(g('1.500 Gäste'), 1500);
  assert.equal(g('150-200'), 150);
  assert.equal(g('ca. 80'), 80);
  assert.equal(g('12.000'), 12000);
});

// Neues freiwilliges Feld „Veranstaltungsort“ (Dezember 2026): Die Adressfelder sind die Kundenadresse.
test('normalize: Veranstaltungsort als eigenes Feld', () => {
  const n = normalize([{ label: 'Veranstaltungsort', value: 'Schloss Beispiel, Am Park 3, 82000 Musterdorf' }]);
  assert.equal(n.veranstaltungsort, 'Schloss Beispiel, Am Park 3, 82000 Musterdorf');
  assert.deepEqual(n.weitere, []);
  assert.equal(normalize([{ label: 'Veranstaltungsort', value: '' }]).veranstaltungsort, '');
});

test('sameAsAddress: „gleich wie Adresse“ und ähnliche Angaben', () => {
  for (const t of ['gleich wie Adresse', 'Gleiche Adresse', 'selbe Adresse', 'Dieselbe Adresse', 'siehe oben', 'wie oben', 's.o.',
    'Siehe Adresse', 'wie angegeben', 'wie Kundenadresse', 'identisch', 'Adresse oben', 'bei uns', 'Bei mir zu Hause', 'zuhause',
    'bei uns im Büro', 'Firmengelände', 'gleiche Adresse wie oben', 'Gleiche Adresse wie oben.', 'unser Büro', 'Same as above', '=', 'dito', 'ditto', 's. Adresse', 'gleich']) {
    assert.equal(sameAsAddress(t), true, t);
  }
  for (const t of ['', 'Schloss Beispiel', 'Gleich neben dem Bahnhof Musterdorf 5', 'Am Park 3, 82000 Musterdorf', 'Biergarten am See', 'Messe']) {
    assert.equal(sameAsAddress(t), false, t);
  }
});

test('parseLocationText: Name, Straße und PLZ aus dem Freitext', () => {
  assert.deepEqual(parseLocationText('Schloss Beispiel, Am Park 3, 82000 Musterdorf'),
    { name: 'Schloss Beispiel', strasse: 'Am Park', hausnummer: '3', plz: '82000', ort: 'Musterdorf' });
  assert.deepEqual(parseLocationText('Am Park 3a 82000 Musterdorf'),
    { name: '', strasse: 'Am Park', hausnummer: '3a', plz: '82000', ort: 'Musterdorf' });
  assert.deepEqual(parseLocationText('Biergarten am See'), { name: 'Biergarten am See', strasse: '', hausnummer: '', plz: '', ort: '' });
  assert.deepEqual(parseLocationText('Halle 7, Messe Musterstadt'), { name: 'Halle 7, Messe Musterstadt', strasse: '', hausnummer: '', plz: '', ort: '' });
  // wie der Platzhalter der Website: „Location, Straße, Ort“ ohne PLZ
  assert.deepEqual(parseLocationText('Schloss Beispiel, Am Park 3, Musterdorf'),
    { name: 'Schloss Beispiel', strasse: 'Am Park', hausnummer: '3', plz: '', ort: 'Musterdorf' });
  assert.deepEqual(parseLocationText('Musterweg 12, Musterdorf'), { name: '', strasse: 'Musterweg', hausnummer: '12', plz: '', ort: 'Musterdorf' });
  assert.deepEqual(parseLocationText('Villa Sonnenschein, Musterdorf'), { name: 'Villa Sonnenschein, Musterdorf', strasse: '', hausnummer: '', plz: '', ort: '' });
});

test('eventLocation: leer oder „gleich“ ist die Kundenadresse, sonst der Freitext', () => {
  const adr = [{ label: 'Straße und Hausnummer', value: 'Musterstraße 12' }, { label: 'PLZ', value: '80331' }, { label: 'Ort', value: 'München' }];
  assert.deepEqual(eventLocation(normalize(adr)), { art: 'kunde', text: '' });
  assert.deepEqual(eventLocation(normalize([...adr, { label: 'Veranstaltungsort', value: 'selbe Adresse' }])), { art: 'kunde', text: 'selbe Adresse' });
  assert.deepEqual(eventLocation(normalize([...adr, { label: 'Veranstaltungsort', value: 'Schloss Beispiel, Am Park 3, 82000 Musterdorf' }])),
    { art: 'eigener', text: 'Schloss Beispiel, Am Park 3, 82000 Musterdorf', name: 'Schloss Beispiel', strasse: 'Am Park', hausnummer: '3', plz: '82000', ort: 'Musterdorf' });
  assert.deepEqual(eventLocation(normalize([])), { art: 'keiner', text: '' });
  assert.deepEqual(eventLocation(normalize([{ label: 'Veranstaltungsort', value: 'wie oben' }])), { art: 'keiner', text: 'wie oben' });
  assert.equal(eventLocation(normalize([{ label: 'Veranstaltungsadresse', value: 'Am Messesee 1' }])).art, 'kunde');
});

test('noteText: eigener Veranstaltungsort steht beim Event, die Kundenadresse unter Kunde', () => {
  const n = normalize([
    { label: 'Anlass', value: 'Sommerfest' }, { label: 'Datum', value: '12.06.2027' },
    { label: 'Straße und Hausnummer', value: 'Musterstraße 12' }, { label: 'PLZ', value: '80331' }, { label: 'Ort', value: 'München' },
    { label: 'Veranstaltungsort', value: 'Schloss Beispiel' },
  ]);
  assert.equal(noteText(n), [
    'Personenanzahl ca.', '',
    'Event', 'Sommerfest', '12.06.2027', 'Schloss Beispiel', '',
    'Kunde', 'Musterstraße 12, 80331 München', '',
    'Hinweise',
  ].join('\n'));
  const gleich = normalize([{ label: 'Straße und Hausnummer', value: 'Musterstraße 12' }, { label: 'Veranstaltungsort', value: 'gleich wie Adresse' }]);
  assert.match(noteText(gleich), /^Event\nMusterstraße 12$/m);
  assert.doesNotMatch(noteText(gleich), /Kunde/);
});
