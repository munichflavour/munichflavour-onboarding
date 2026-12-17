// PDF der Stunden eines Monats (DIN A4): je Person ein Abschnitt mit Einträgen und Summen. Nie mit Stundenlohn oder Euro-Beträgen.
const PDFDocument = require('pdfkit');
const { fmtMin } = require('./rules');
const { monthName } = require('./store');

const M = 40;
const COLOR = { text: '#000', gray: '#666', line: '#ccc' };
const COLS = [['Tag', 58], ['Art / Event', 190], ['Beginn', 50], ['Ende', 50], ['Pause', 50], ['Dauer', 50]];

const dayDe = day => `${day.slice(8, 10)}.${day.slice(5, 7)}.`;
const berlinDate = iso => new Date(iso).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Europe/Berlin' });

function statusLine(data) {
  const a = data.approved;
  if (data.probe) return 'Probe: ' + (a ? `freigegeben am ${berlinDate(a.at)}${a.byName ? ' von ' + a.byName : ''}` : 'nicht freigegeben');
  return a ? `freigegeben am ${berlinDate(a.at)}${a.byName ? ' von ' + a.byName : ''}` : 'nicht freigegeben';
}

// Zeilen unter der Tabelle je Art.
function sumLines(r) {
  const out = [`Gearbeitet: ${fmtMin(r.workedMin)} h`];
  if (r.mode === 'konto') {
    out.push(`Grenze: ${r.limitMin === null ? '-' : fmtMin(r.limitMin) + ' h'}`);
    out.push(`Auszahlen: ${r.paidMin === null ? 'offen' : fmtMin(r.paidMin) + ' h'}`);
    if (r.deltaMin !== null) out.push(`Konto: ${r.deltaMin > 0 ? '+' : ''}${fmtMin(r.deltaMin)} h, Stand ${fmtMin(r.balanceAfterMin)} h`);
  } else if (r.mode === 'aushilfe') out.push(`Auszahlen: ${r.paidMin === null ? 'offen' : fmtMin(r.paidMin) + ' h'}`);
  else if (r.mode === 'fest') out.push('Nur erfasst, kein Konto');
  else out.push(r.missing === 'lohn' ? 'Stundenlohn fehlt' : 'Beschäftigungsart fehlt');
  return out;
}

// data: { month, approved: { at, byName } | null, probe,
//   people: [{ row, entries: [{ day, start, end, pauseMin, minutes, kind, eventName, label }], notes: [{ at, byName, note, text }] }] }
function monthPdf(data) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: M, bufferPages: true, info: { Title: `Stunden ${monthName(data.month)}`, Author: 'Stundenerfassung' } });
    const chunks = [];
    doc.on('data', c => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    const W = doc.page.width - 2 * M;
    const bottom = () => doc.page.height - M - 20;
    const need = h => { if (doc.y + h > bottom()) doc.addPage(); };

    doc.fillColor(COLOR.text).font('Helvetica-Bold').fontSize(18).text(`Stunden ${monthName(data.month)}`, M, M);
    doc.font('Helvetica').fontSize(10).fillColor(COLOR.gray).text(statusLine(data), M, doc.y + 2, { width: W });
    doc.moveDown(1);

    const head = () => {
      let x = M; const y = doc.y;
      doc.font('Helvetica-Bold').fontSize(8.5).fillColor(COLOR.gray);
      for (const [t, w] of COLS) { doc.text(t, x, y, { width: w - 4, lineBreak: false }); x += w; }
      doc.y = y + 13;
      doc.moveTo(M, doc.y).lineTo(M + W, doc.y).lineWidth(0.5).strokeColor(COLOR.line).stroke();
      doc.y += 3;
    };

    for (const { row, entries, notes } of data.people) {
      need(70);
      doc.fillColor(COLOR.text).font('Helvetica-Bold').fontSize(12).text(row.name, M, doc.y, { width: W });
      doc.moveDown(0.3);
      if (!entries.length) { doc.font('Helvetica').fontSize(9).fillColor(COLOR.gray).text('Keine Einträge', M, doc.y); }
      else {
        head();
        for (const e of entries) {
          if (doc.y + 14 > bottom()) { doc.addPage(); head(); }
          const art = e.kind === 'event' ? (e.eventName || 'Event') : (e.label || 'Sonstiges');
          const cells = [dayDe(e.day), art, e.start, e.end, e.pauseMin ? `${e.pauseMin} min` : '-', fmtMin(e.minutes)];
          let x = M; const y = doc.y;
          doc.font('Helvetica').fontSize(9).fillColor(COLOR.text);
          cells.forEach((c, i) => { doc.text(c, x, y, { width: COLS[i][1] - 4, lineBreak: false, ellipsis: true }); x += COLS[i][1]; });
          doc.y = y + 13;
        }
      }
      doc.moveDown(0.4);
      doc.font('Helvetica-Bold').fontSize(9.5).fillColor(COLOR.text);
      const lines = sumLines(row);
      need(lines.length * 13);
      for (const l of lines) doc.text(l, M, doc.y, { width: W });
      // Vermerke der Admins (Verlauf mit Vermerk) unter den Summen.
      if (notes && notes.length) {
        doc.moveDown(0.4);
        need(13 + 12);
        doc.font('Helvetica-Bold').fontSize(9).fillColor(COLOR.text).text('Vermerke', M, doc.y, { width: W });
        doc.font('Helvetica').fontSize(8.5).fillColor(COLOR.text);
        for (const n of notes) {
          const line = `${berlinDate(n.at)}, ${n.byName}: ${n.note} (${n.text})`;
          need(doc.heightOfString(line, { width: W }) + 2);
          doc.text(line, M, doc.y, { width: W });
        }
      }
      doc.moveDown(1.2);
    }

    const range = doc.bufferedPageRange();
    for (let i = 0; i < range.count; i++) {
      doc.switchToPage(range.start + i);
      // Die Fußzeile steht im unteren Rand: ohne Rand dort beginnt pdfkit keine neue Seite.
      doc.page.margins.bottom = 0;
      doc.font('Helvetica').fontSize(8).fillColor(COLOR.gray).text(`Seite ${i + 1} von ${range.count}`, M, doc.page.height - M - 8, { width: W, align: 'right', lineBreak: false });
    }
    doc.end();
  });
}

module.exports = { monthPdf };
