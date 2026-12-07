// multer liest Dateinamen aus dem Upload als Latin-1, Browser schicken aber UTF-8. Dadurch wurde
// "Cocktail – Mule.pdf" zu "Cocktail â\x80\x93 Mule.pdf". repairName macht das rückgängig, aber nur,
// wenn das Ergebnis gültiges UTF-8 ist: Ein richtig gespeicherter Name bleibt unverändert.
function repairName(name) {
  const s = String(name);
  if (!/[\u0080-ÿ]/.test(s) || /[^\u0000-ÿ]/.test(s)) return s;
  const decoded = Buffer.from(s, 'latin1').toString('utf8');
  return decoded.includes('�') ? s : decoded;
}

module.exports = { repairName };
