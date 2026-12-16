import base64, io, re, sys, json, os
from PIL import Image
S=os.path.dirname(os.path.abspath(__file__))
R=os.path.dirname(os.path.dirname(S))
B=S+'/bilder/'
NAME='Munich_Flavour_Rentman_Anleitung'
# Bilder: Screenshots der Rentman App, Namen, E-Mail und Adresse sind bereits durch Beispielangaben ersetzt.
IM={k:('rentman-'+k.replace('k','k-',1).replace('e','e-',1)+'.png',None) for k in
    ['k000','k001','k003','k004','k005','k007','k008','k009','e000','e001','e002','e003','e004','e005','e006','e007']}
def uri(name):
  if name=='logo':
    return 'data:image/png;base64,'+base64.b64encode(open(R+'/assets/logo-white.png','rb').read()).decode()
  f,crop=IM[name]; im=Image.open(B+f).convert('RGB')
  if crop: im=im.crop(crop)
  if im.width>720: im=im.resize((720,round(im.height*720/im.width)),Image.LANCZOS)
  buf=io.BytesIO(); im.save(buf,'JPEG',quality=86,optimize=True)
  return 'data:image/jpeg;base64,'+base64.b64encode(buf.getvalue()).decode()
html=open(S+'/src.html').read()
html=re.sub(r'IMG:([a-z0-9]+)',lambda mo: uri(mo.group(1)),html)
html=re.sub(r'url\(FONT:([^)]+)\)',lambda mo:'url(data:font/woff2;base64,'+base64.b64encode(open(R+'/public/fonts/'+mo.group(1),'rb').read()).decode()+')',html)
if len(sys.argv)>1: # Seitenzahlen
  pages=json.loads(sys.argv[1])
  for k,v in pages.items(): html=html.replace(f'<span class="pg" data-for="{k}"></span>',f'<span class="pg" data-for="{k}">{v}</span>')
assert '—' not in html and '–' not in html, 'Gedankenstrich im Text'
open(R+'/Anleitung Rentman/'+NAME+'.html','w').write(html)
print(len(html))
