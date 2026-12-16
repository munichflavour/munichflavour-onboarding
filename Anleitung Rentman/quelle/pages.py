import pypdf, json, os
r=pypdf.PdfReader(os.path.join(os.path.dirname(os.path.abspath(__file__)),'..','Munich_Flavour_Rentman_Anleitung.pdf'))
heads={'einrichten':'APP EINRICHTEN','einladungen':'EINLADUNGEN ZU','verfuegbarkeit':'VERFÜGBARKEIT EINTRAGEN','menue':'DAS MENÜ','kalender':'MEIN KALENDER','projekte':'PROJEKTE UND FILTER','stunden':'STUNDEN ERFASSEN','kurz':'DAS WICHTIGSTE IN KÜRZE'}
out={}; texts=[pg.extract_text() or '' for pg in r.pages]
for k,h in heads.items():
  for i,t in enumerate(texts[2:],start=3):
    first=' '.join(t.split('\n')[:3]).upper()
    if h in first: out[k]=i; break
print(json.dumps(out)); import sys; print(len(r.pages),file=sys.stderr)
