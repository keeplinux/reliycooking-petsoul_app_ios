"""Deterministic, periodic material maps; these are new procedural textures."""
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
import hashlib
import json

ROOT=next(p for p in Path(__file__).resolve().parents if (p/'package.json').exists())
OUT=ROOT/'public/planet-preview';OUT.mkdir(exist_ok=True)
rng=np.random.default_rng(20261125)
n=512
y,x=np.mgrid[0:n,0:n]/n
height=np.zeros((n,n),dtype=np.float64)
freq=np.fft.fftfreq(n);fy,fx=np.meshgrid(freq,freq,indexing='ij')
for sigma,amplitude in [(2,.09),(6,.07),(14,.03)]:
    smooth=np.fft.ifft2(np.fft.fft2(rng.normal(size=(n,n)))*np.exp(-2*np.pi*np.pi*sigma*sigma*(fx*fx+fy*fy))).real
    height+=smooth/(smooth.std()+1e-8)*amplitude
fibers=Image.new('L',(n,n),80);draw=ImageDraw.Draw(fibers)
for _ in range(11000):
    cx,cy=rng.uniform(0,n,2);angle=rng.uniform(0,2*np.pi);length=rng.uniform(3,10)
    points=[(cx+np.cos(angle+t*.8)*length*t,cy+np.sin(angle+t*.8)*length*t) for t in np.linspace(0,1,5)]
    shade=int(rng.integers(110,230))
    for ox in [-n,0,n]:
        for oy in [-n,0,n]:draw.line([(px+ox,py+oy) for px,py in points],fill=shade,width=1)
fibers=fibers.filter(ImageFilter.GaussianBlur(.45))
height+=(np.asarray(fibers,dtype=float)/255-.45)*.48
dx=(np.roll(height,-1,1)-np.roll(height,1,1))*3
dy=(np.roll(height,-1,0)-np.roll(height,1,0))*3
normal=np.dstack([-dx,-dy,np.ones_like(height)])
normal/=np.linalg.norm(normal,axis=2,keepdims=True)
normal=np.uint8(np.clip((normal*.5+.5)*255,0,255))
shade=np.clip(.94+height*.15,0,1)
color=np.uint8(np.dstack([shade,shade,shade])*255)
rough=np.uint8(np.clip(.88+height*.12,0,1)*255)
for name,data in [('felt-color.png',color),('felt-normal.png',normal),('felt-roughness.png',rough)]:
    Image.fromarray(data).save(OUT/name,optimize=True)
report={'seed':20261125,'size':[n,n],'source':'periodic synthetic fiber height field; no edits to approved reference PNGs',
        'maps':[{'file':p.name,'sha256':hashlib.sha256(p.read_bytes()).hexdigest(),'bytes':p.stat().st_size} for p in OUT.glob('felt-*.png')]}
(ROOT/'素材/星球/技术规划/阶段1交付/reports/texture-source.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n')
print('Generated three periodic 512px felt material maps.')
