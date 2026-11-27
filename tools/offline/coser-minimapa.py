# Cose los recortes del minimapa de una grabación en un mapa del Campamento.
#
# Uso (en el ordenador, no en el móvil):
#   python3 -I tools/offline/coser-minimapa.py <carpeta> [patrón] [salida.png]
#   - De la sonda exploradora: <carpeta> con m000.jpg, m001.jpg… (patrón m*.jpg).
#   - De un vídeo: primero
#       ffmpeg -i video.mp4 -vf "fps=10,crop=W:H:X:Y" carpeta/m%03d.png
#     (en un vídeo de 1030x480 el minimapa es crop=115:113:52:18).
# Escribe el mapa cosido con la trayectoria (inicio verde, fin rojo) y imprime
# el cierre: posición final encadenada frente a la directa primero↔último.
#
# Método, validado el 2026-11-27 con un vídeo de 18 s del owner: correlación de
# fase entre cada recorte y un fotograma CLAVE (no el anterior: encadenar uno a
# uno acumuló 8 px de error), con subpíxel; la flecha del jugador, que está
# siempre en el centro, se tapa. Error acumulado medido: 0,3–0,5 px de vídeo en
# 178 fotogramas. Ver docs/research/campamento-minimapa.md.
import glob, numpy as np
from PIL import Image
import os, sys

def autoprueba(carpeta):
    # Espiral sintética con la verdad conocida (como la de sonda-explorar: pasos
    # de ~19 px sobre recortes de 277x273 con una flecha fija en el centro).
    from PIL import ImageFilter
    rng=np.random.default_rng(1)
    a=np.asarray(Image.fromarray((rng.random((900,900))*255).astype('uint8')).filter(ImageFilter.GaussianBlur(6))).astype(float)
    a=(a-a.mean())*6+110
    for _ in range(60):
        cx,cy=rng.integers(60,840,2); a[cy-8:cy+8,cx-8:cx+8]=rng.integers(180,255)
    mapa=Image.fromarray(a.clip(0,255).astype('uint8'))
    x,y=450.,450.; verdad=[]
    def guardar(n):
        c=np.asarray(mapa.crop((int(round(x))-138,int(round(y))-136,int(round(x))+139,int(round(y))+137)).convert('RGB')).copy()
        c[126:146,128:148]=255
        Image.fromarray(c).save(os.path.join(carpeta,'m%03d.jpg'%n),quality=95); verdad.append((round(x)-450,round(y)-450))
    guardar(0); n=1
    for t in range(16):
        for k in range(t//2+1):
            dx,dy=[(0,-1),(1,0),(0,1),(-1,0)][t%4]
            x+=dx*19+rng.normal(0,2); y+=dy*19+rng.normal(0,2); guardar(n); n+=1
    return np.array(verdad[-1],dtype=float)

AUTOPRUEBA = len(sys.argv) > 1 and sys.argv[1] == '--autoprueba'
if AUTOPRUEBA:
    import tempfile
    _tmp = tempfile.mkdtemp()
    VERDAD = autoprueba(_tmp)
    sys.argv = [sys.argv[0], _tmp, 'm*.jpg', os.path.join(_tmp, 'mapa.png')]
if len(sys.argv) < 2:
    sys.exit('uso: coser-minimapa.py <carpeta> [patrón=m*.*] [salida=mapa-cosido.png]')
CARPETA = sys.argv[1]
PATRON = sys.argv[2] if len(sys.argv) > 2 else 'm*.*'
SALIDA = sys.argv[3] if len(sys.argv) > 3 else os.path.join(CARPETA, 'mapa-cosido.png')
FICHEROS = sorted(glob.glob(os.path.join(CARPETA, PATRON)))
if len(FICHEROS) < 2:
    sys.exit('hacen falta al menos dos recortes en ' + os.path.join(CARPETA, PATRON))
imgs=[np.asarray(Image.open(f).convert('L'),dtype=float) for f in FICHEROS]
h,w=imgs[0].shape
win=np.outer(np.hanning(h),np.hanning(w))
def prep(a):
    a=a.copy(); cy,cx=h//2,w//2; m=max(6,h//10); a[cy-m:cy+m,cx-m:cx+m]=a.mean(); a-=a.mean(); return a*win
F=[np.fft.fft2(prep(a)) for a in imgs]
def pc(i,j):
    R=F[i]*np.conj(F[j]); R/=np.abs(R)+1e-9
    r=np.fft.fftshift(np.fft.ifft2(R).real)  # fftshift: el cero queda en n//2 también con tamaños impares
    y,x=np.unravel_index(np.argmax(r),r.shape)
    def sub(v0,v1,v2):
        d=v0-2*v1+v2; return 0 if d==0 else 0.5*(v0-v2)/d
    sx=sub(r[y,x-1],r[y,x],r[y,(x+1)%w]); sy=sub(r[y-1,x],r[y,x],r[(y+1)%h,x])
    return x+sx-w//2, y+sy-h//2, r.max()/(np.abs(r).mean()+1e-9)
key=0; keypos=np.array([0.0,0.0]); pos=[keypos.copy()]
for i in range(1,len(imgs)):
    dx,dy,pk=pc(key,i)
    p=keypos+np.array([dx,dy]); pos.append(p)
    if np.hypot(dx,dy)>20 or pk<40:
        key=i; keypos=p
pos=np.array(pos)
# Cierre: el último recorte contra el recorte ANTERIOR más cercano en el mapa
# (el primero puede quedar lejos y la medida directa no valdría). Si la costura
# es buena, la posición encadenada y la medida directa coinciden.
n=len(imgs)
candidatos=range(0,max(1,n-10))
j=min(candidatos,key=lambda k: np.hypot(*(pos[k]-pos[-1])))
dx,dy,pk=pc(j,n-1)
directo=pos[j]+np.array([dx,dy])
error=pos[-1]-directo
print('cierre: último recorte frente al', j, '(el anterior más cercano) · encadenado',pos[-1].round(1),' directo',directo.round(1),'pico',round(pk))
print('error acumulado (encadenado - directo), px:',error.round(1))
if AUTOPRUEBA:
    fallo=np.abs(pos[-1]-VERDAD).max()
    print('autoprueba: final',pos[-1].round(1),'verdad',VERDAD,'error',round(float(fallo),1))
    sys.exit(0 if fallo<=1.5 else 1)
print('extensión px: x',pos[:,0].min().round(),pos[:,0].max().round(),' y',pos[:,1].min().round(),pos[:,1].max().round())
xs,ys=pos[:,0],pos[:,1]
W=int(w+xs.max()-xs.min()+2); H=int(h+ys.max()-ys.min()+2)
rgb=[np.asarray(Image.open(f).convert('RGB'),dtype=float) for f in FICHEROS]
acc=np.zeros((H,W,3)); cnt=np.zeros((H,W,1))
for im,(x,y) in zip(rgb,pos):
    ox=int(round(x-xs.min())); oy=int(round(y-ys.min()))
    acc[oy:oy+h,ox:ox+w]+=im; cnt[oy:oy+h,ox:ox+w]+=1
mos=(acc/np.maximum(cnt,1)).clip(0,255).astype('uint8')
im=Image.fromarray(mos).resize((W*4,H*4),Image.NEAREST)
# trayectoria
from PIL import ImageDraw
d=ImageDraw.Draw(im)
pts=[((x-xs.min()+w/2)*4,(y-ys.min()+h/2)*4) for x,y in pos]
d.line(pts,fill=(255,0,255),width=3); d.ellipse([pts[0][0]-8,pts[0][1]-8,pts[0][0]+8,pts[0][1]+8],outline=(0,255,0),width=4); d.ellipse([pts[-1][0]-8,pts[-1][1]-8,pts[-1][0]+8,pts[-1][1]+8],outline=(255,0,0),width=4)
im.save(SALIDA); print('mapa cosido',W,'x',H,'px ->',SALIDA)
