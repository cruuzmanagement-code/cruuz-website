"""Render genuine page previews and mockups from the product PDFs.
Usage: python3 -I tools/make_previews.py <Customer_Products dir> <repo root>"""
import sys, os, subprocess, tempfile
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from products import PRODUCTS
from PIL import Image, ImageFilter, ImageDraw

SRC, ROOT = sys.argv[1], sys.argv[2]
CREAM=(247,247,242); MINT=(223,239,235); TEAL=(0,107,96)

def render(pdf, page, dpi):
    with tempfile.TemporaryDirectory() as d:
        subprocess.run(["pdftoppm","-r",str(dpi),"-png","-f",str(page),"-l",str(page),"-singlefile",pdf,d+"/p"],check=True)
        return Image.open(d+"/p.png").convert("RGB")

def shadowed(img, radius=18, offset=(0,10), opacity=70):
    w,h=img.size; pad=radius*3
    canvas=Image.new("RGBA",(w+pad*2,h+pad*2),(0,0,0,0))
    sh=Image.new("RGBA",(w,h),(21,38,55,opacity))
    canvas.paste(sh,(pad+offset[0],pad+offset[1]))
    canvas=canvas.filter(ImageFilter.GaussianBlur(radius))
    canvas.paste(img.convert("RGBA"),(pad,pad))
    return canvas

def mockup(pages, size=(1200,900), bg=MINT):
    W,H=size
    base=Image.new("RGBA",size,bg+(255,))
    d=ImageDraw.Draw(base); d.ellipse((W-360,-200,W+160,320),fill=(247,247,242,255))
    ph=int(H*0.78); 
    imgs=[p.resize((int(p.width*ph/p.height),ph),Image.LANCZOS) for p in pages]
    # back pages rotated, cover in front
    spots=[(-7,int(W*0.30)),(6,int(W*0.70)),(0,int(W*0.5))]
    order=[imgs[1],imgs[2],imgs[0]] if len(imgs)>=3 else imgs
    for (ang,cx),im in zip(spots,order):
        s=shadowed(im).rotate(ang,resample=Image.BICUBIC,expand=True)
        base.alpha_composite(s,(cx-s.width//2,(H-s.height)//2+10))
    return base.convert("RGB")

for p in PRODUCTS:
    folder=os.path.join(SRC,p["folder"])
    pdf=[os.path.join(folder,f) for f in os.listdir(folder) if f.endswith("_Fillable.pdf")][0]
    out=os.path.join(ROOT,"assets/img/products",p["slug"]); os.makedirs(out,exist_ok=True)
    cover=render(pdf,1,110)
    inner=[render(pdf,n,110) for n in p["preview_pages"]]
    for i,im in enumerate([cover]+inner):
        im.resize((850,1100),Image.LANCZOS).save(f"{out}/page-{i}.webp","WEBP",quality=82)
    m=mockup([cover]+inner[:2])
    m.save(f"{out}/mockup.webp","WEBP",quality=84)
    m.resize((600,450),Image.LANCZOS).save(f"{out}/card.webp","WEBP",quality=82)
    og=Image.new("RGB",(1200,630),MINT); mm=m.resize((840,630),Image.LANCZOS); og.paste(mm,(180,0))
    og.save(f"{out}/og.jpg","JPEG",quality=85)
    print("ok",p["slug"])
