// Einheiten mit Anzeigenamen und Decimal für alle Mengen (nie Float).
// Umgerechnet wird nicht: Speisen und Bestellungen rechnen in der Einheit, die bei der Speise steht.
const Decimal = require('decimal.js');

Decimal.set({ precision: 28, rounding: Decimal.ROUND_HALF_UP });

const UNITS = {
  g:        { label: 'g' },
  kg:       { label: 'kg' },
  ml:       { label: 'ml' },
  l:        { label: 'l' },
  stk:      { label: 'Stück' },
  pkg:      { label: 'Packung' },
  bund:     { label: 'Bund' },
  hscheibe: { label: 'halbe Scheibe' },
};

const D = v => (Decimal.isDecimal(v) ? v : new Decimal(v));

module.exports = { Decimal, UNITS, D };
