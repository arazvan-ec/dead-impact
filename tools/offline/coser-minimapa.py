# Cose los recortes del minimapa de una grabación en un mapa del Campamento.
#
# Uso (en el ordenador, no en el móvil):
#   ffmpeg -i video.mp4 -vf "fps=10,crop=W:H:X:Y" carpeta/m%03d.png
#   python3 tools/offline/coser-minimapa.py   (ajusta S y el patrón abajo)
#
# Método, validado el 2026-11-27 con un vídeo de 18 s del owner: correlación de
# fase entre cada recorte y un fotograma CLAVE (no el anterior: encadenar uno a
# uno acumuló 8 px de error), con subpíxel; la flecha del jugador, que está
# siempre en el centro, se tapa. Error acumulado medido: 0,3–0,5 px de vídeo en
# 178 fotogramas. Ver docs/research/campamento-minimapa.md.
import glob, numpy as np
from PIL import Image
S='/tmp/claude-0/-home-user-dead-impact/78e87a6b-d108-5fcf-8a99-067a0a05337c/scratchpad/'
imgs=[np.asarray(Image.open(f).convert('L'),dtype=float) for f in sorted(glob.glob(S+'mm3/m*.png'))]
h,w=imgs[0].shape
win=np.outer(np.hanning(h),np.hanning(w))
def prep(a):
    a=a.copy(); cy,cx=h//2,w//2; a[cy-12:cy+12,cx-12:cx+12]=a.mean(); a-=a.mean(); return a*win
F=[np.fft.fft2(prep(a)) for a in imgs]
def pc(i,j):
    R=F[i]*np.conj(F[j]); R/=np.abs(R)+1e-9
    r=np.fft.ifftshift(np.fft.ifft2(R).real)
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
dx,dy,pk=pc(0,len(imgs)-1)
print('cierre encadenado (último):',pos[-1].round(1),' directo:',(round(dx,1),round(dy,1)),'pico',round(pk))
print('diferencia (error acumulado), px vídeo:',(pos[-1]-np.array([dx,dy])).round(1),' ≈ px móvil ×2.25')
print('extensión px vídeo: x',pos[:,0].min().round(),pos[:,0].max().round(),' y',pos[:,1].min().round(),pos[:,1].max().round())
np.save(S+'pos2.npy',pos)
xs,ys=pos[:,0],pos[:,1]
W=int(w+xs.max()-xs.min()+2); H=int(h+ys.max()-ys.min()+2)
rgb=[np.asarray(Image.open(f).convert('RGB'),dtype=float) for f in sorted(glob.glob(S+'mm3/m*.png'))]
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
im.save(S+'mosaico2.png'); print('mosaico',W,H)
