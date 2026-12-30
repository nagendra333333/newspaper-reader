# draws the app icon: a folded page with one story marked, and its popup
from PIL import Image, ImageDraw
def draw(n):
    s=8; N=n*s; im=Image.new('RGBA',(N,N),(0,0,0,0)); d=ImageDraw.Draw(im); u=N/64; r=lambda a,b,c,e,rad,f:d.rounded_rectangle([a*u,b*u,c*u,e*u],rad*u,fill=f)
    r(2,2,62,62,13,(22,24,22,255)); r(11,10,53,54,3,(255,255,255,255))
    r(15,14,49,20,1,(22,24,22,255))
    r(13.5,23,36,42,1.5,(255,223,61,255))
    r(16,25.5,33.5,29,.8,(22,24,22,255))
    for y in (32,36): r(16,y,33.5,y+2,.6,(22,24,22,255))
    if n>=32:
        for y in (24,28,32,36,40): r(39,y,49,y+1.8,.6,(150,156,148,255))
        for y in (45,49): r(15,y,49,y+1.8,.6,(150,156,148,255))
    else: r(39,24,49,42,1,(170,176,168,255)); r(15,46,49,50,1,(170,176,168,255))
    return im.resize((n,n),Image.LANCZOS)
ims=[draw(n) for n in (256,128,64,48,32,24,16)]
ims[0].save('app/app.ico',sizes=[(i.width,i.width) for i in ims],append_images=ims[1:]); ims[0].save('icon.png')
