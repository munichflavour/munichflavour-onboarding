import base64, io, re, subprocess, sys, json
from PIL import Image
import os
S=os.path.dirname(os.path.abspath(__file__))
R=os.path.dirname(os.path.dirname(S))
B=S+'/bilder/'
m='-mobil-dunkel.png'
IM={ 'einladung':('portal-einladung'+m,None), 'passwort':('portal-neues-passwort'+m,None),
 'ios':('mock-ios.png',None), 'android':('mock-android.png',None),
 'scan':('portal-a-scan'+m,(0,0,780,1300)), 'vorschau':('portal-a-scan-vorschau'+m,None), 'bezahlt':('portal-a-scan-bezahlt'+m,None),
 'uploads':('portal-a-uploads'+m,None), 'start':('portal-a-viewport'+m,None), 'kopf':('portal-a-kopf'+m,None),
 'pflicht':('portal-a-pflicht'+m,None), 'ankuendigungen':('portal-a-ankuendigungen'+m,None),
 'ueberstunden':('portal-a-ueberstunden'+m,None), 'neu':('portal-a-neu'+m,None), 'ordner':('portal-mitarbeiter-ordner'+m,(0,330,780,830)),
 'suche':('portal-a-suche'+m,(0,0,780,860)), 'codes':('portal-a-codes'+m,None), 'programme':('portal-a-programme'+m,None),
 'eaoffen':('portal-a-events-offen'+m,None), 'eawoche':('portal-a-events-woche'+m,None),
 'eaform':('portal-a-abschluss'+m,None), 'eazeit':('portal-a-abschluss-zeit'+m,None), 'eabesonders':('portal-a-abschluss-besonders'+m,None),
 'darstellung':('portal-a-darstellung'+m,(0,0,780,820)), 'glocke':('portal-a-glocke'+m,(0,0,780,360)), 'pushhinweis':('portal-a-push-hinweis'+m,None),
 'unterlagen':('portal-a-unterlagen'+m,None), 'unterlagenhoch':('portal-a-unterlagen-hochladen'+m,None),
 'angaben':('portal-a-unterlagen-angaben'+m,None) }
def uri(name):
  if name=='logo':
    return 'data:image/png;base64,'+base64.b64encode(open(R+'/assets/logo-white.png','rb').read()).decode()
  f,crop=IM[name]; im=Image.open(B+f).convert('RGB')
  if crop: im=im.crop(crop)
  if im.width>720: im=im.resize((720,round(im.height*720/im.width)),Image.LANCZOS)
  buf=io.BytesIO(); im.save(buf,'JPEG',quality=84,optimize=True)
  return 'data:image/jpeg;base64,'+base64.b64encode(buf.getvalue()).decode()
html=open(S+'/src.html').read()
html=re.sub(r'IMG:([a-z]+)',lambda mo: uri(mo.group(1)),html)
html=re.sub(r'url\(FONT:([^)]+)\)',lambda mo:'url(data:font/woff2;base64,'+base64.b64encode(open(R+'/public/fonts/'+mo.group(1),'rb').read()).decode()+')',html)
if len(sys.argv)>1: # Seitenzahlen
  pages=json.loads(sys.argv[1])
  for k,v in pages.items(): html=html.replace(f'<span class="pg" data-for="{k}"></span>',f'<span class="pg" data-for="{k}">{v}</span>')
assert '—' not in html and '–' not in html
open(R+'/Anleitung Mitarbeiter/Munich_Flavour_Anleitung.html','w').write(html)
print(len(html))
