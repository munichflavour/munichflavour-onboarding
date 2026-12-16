import pypdf, json, os
r=pypdf.PdfReader(os.path.join(os.path.dirname(os.path.abspath(__file__)),'..','Munich_Flavour_Anleitung.pdf'))
heads={'anmelden':'ANMELDEN UND PASSWORT','installieren':'ALS APP AUFS HANDY','belege':'BELEGE SCANNEN','abschluss':'NACH DEM EVENT','startseite':'DIE STARTSEITE IM','ankuendigungen':'ANKÜNDIGUNGEN','ueberstunden':'ÜBERSTUNDEN','unterlagen':'MEINE UNTERLAGEN','dokumente':'DOKUMENTE','suche':'SUCHE','codes':'CODES','programme':'FÜR DICH FREIGESCHALTETE','einstellungen':'BENACHRICHTIGUNGEN, DARSTELLUNG','kurz':'DAS WICHTIGSTE IN KÜRZE'}
out={}; texts=[pg.extract_text() or '' for pg in r.pages]
for k,h in heads.items():
  for i,t in enumerate(texts[2:],start=3):
    first=' '.join(t.split('\n')[:3]).upper()
    if h in first: out[k]=i; break
print(json.dumps(out)); import sys; print(len(r.pages),file=sys.stderr)
