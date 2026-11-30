"""Build felt facilities and their contact points. Blender uses Z up and -Y forward."""
import json
from math import cos, sin, tau

import bpy

from plant_asset import BASE, export_asset, finish, material


def loft(name, rings, sides, mat, tint, contour=lambda a,t:1, tone=lambda a,t:1):
    verts = []
    colors = []
    for i,(x,y,z,rx,ry) in enumerate(rings):
        for j in range(sides):
            a=j*tau/sides
            t=i/(len(rings)-1)
            d=contour(a,t)
            verts.append((x+rx*d*cos(a), y+ry*d*sin(a),z))
            colors.append(tone(a,t))
    faces=[tuple(reversed(range(sides)))]
    for i in range(1,len(rings)):
        for j in range(sides):
            a=(i-1)*sides+j
            b=(i-1)*sides+(j+1)%sides
            faces.append((a,b,b+sides,a+sides))
    faces.append(tuple(range(len(verts)-sides,len(verts))))
    mesh=bpy.data.meshes.new(name)
    mesh.from_pydata(verts,[],faces)
    mesh.update()
    part=bpy.data.objects.new(name,mesh)
    bpy.context.collection.objects.link(part)
    finish(part,mat,tint,colors)
    return part


def pillow(name, center, scales, mat, tint, angle=0, detail=.048):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=18,ring_count=10)
    part=bpy.context.object
    part.name=name
    colors=[]
    cx,cy,cz=center
    sx,sy,sz=scales
    for vertex in part.data.vertices:
        x,y,z=vertex.co
        grain=sin(x*7+z*4)*cos(y*5-z*3)
        factor=1+detail*grain
        u,v=x*sx*factor,y*sy*factor
        vertex.co=(cx+u*cos(angle)-v*sin(angle),cy+u*sin(angle)+v*cos(angle),cz+z*sz*factor)
        colors.append(.94+.08*z+.045*grain)
    finish(part,mat,tint,colors)
    return part


def board(name, center, radii, mat):
    x,y,z=center
    rx,ry,half=radii
    profile=[(-1,.88),(-.66,.98),(0,1),(.67,.98),(1,.89)]
    rings=[(x,y,z+h*half,s*rx,s*ry) for h,s in profile]
    for pct in [.77,.74,.69,.55,.52,.47,.33,.30,.25,.12,.09,.038]:
        rings.append((x,y,z+half,pct*rx,pct*ry))
    return loft(name,rings,32,mat,'edaf67',
                tone=lambda a,t: .82 if round(t*(len(rings)-1)) in [6,9,12,15] else 1.0)


def den(wood, textile):
    heights=[(-.025,.125),(-.004,.142),(.027,.121),(.061,.108),(.111,.094),(.158,.082),(.178,.080),(.185,.073)]
    rings=[(0,0,z,r,r*.88) for z,r in heights]
    root=loft('Stump with hollow interior',rings,64,wood,'b57746',
              lambda a,t:1+(.11-.06*t)*cos(7*a-t*.65)+.039*sin(4*a),
              lambda a,t:.87+.11*cos(7*a-t*.65))
    bpy.ops.mesh.primitive_uv_sphere_add(segments=48,ring_count=28,location=(0,-.090,.078))
    cutter=bpy.context.object
    cutter.scale=(.077,.136,.070)
    cut=root.modifiers.new('Hollow opening','BOOLEAN')
    cut.object=cutter
    bpy.context.view_layer.objects.active=root
    bpy.ops.object.modifier_apply(modifier=cut.name)
    bpy.data.objects.remove(cutter,do_unlink=True)
    # Darken the cut interior progressively towards the back of the chamber.
    colors=root.data.color_attributes.get('COLOR')
    for vertex,sample in zip(root.data.vertices,colors.data):
        x,y,z=vertex.co
        d=(x/.077)**2+((y+.090)/.136)**2+((z-.078)/.070)**2
        if abs(d-1)<.12:
            t=min(1,max(0,(y+.100)/.13))
            sample.color=(.34-.27*t,.135-.104*t,.052-.039*t,1)
    for i in range(6):
        a=.58+i*tau/6
        if sin(a)<-.58:
            continue
        pillow('Root flare',(.087*cos(a),.079*sin(a),.022),(.070,.037,.041),
               wood,'ac6d45',a, .035)
    board('Top end grain',(0,0,.183),(.074,.064,.009),wood)
    pillow('Branch stub',(.083,.008,.130),(.033,.027,.028),wood,'b67b4f',.14)
    board('Branch cut',(.094,.009,.149),(.026,.022,.007),wood)
    pillow('Wool bed',(0,-.053,.031),(.067,.073,.017),textile,'ead2a7')
    for i in range(5):
        pillow('Quilted tuft',((i-2)*.021,-.075,.041),(.018,.044,.011),textile,'f3ddb8')
    return root, {'entrance':(0,-.151,.021),'rest':(0,-.054,.052)}


def perch(wood):
    root=board('Round weighted base',(0,0,.012),(.168,.134,.027),wood)
    anchors={}
    for i,(x,y,top,r) in enumerate([(-.084,-.051,.117,.078),(.080,-.002,.209,.069),(-.012,.068,.306,.061)]):
        loft('Post '+str(i+1),[(x,y,.033,.026,.026),(x,y,top,.022,.023)],18,wood,'ab704a',
             tone=lambda a,t:.90+.13*cos(5*a+2*t))
        board('Landing '+str(i+1),(x,y,top), (r,r*.88,.015),wood)
        anchors['level-'+str(i+1)]=(x,y,top+.015)
    anchors['approach']=(0,-.19,.003)
    return root,anchors


def mountain(double, wood, stone, moss):
    w=.157 if double else .162
    root=pillow('Moss skirt',(0,0,.019),(w*(1.26 if double else 1),.135,.040),moss,'8caa52')
    peaks=[(-.061,.032,.248,.109),(.082,.026,.191,.088)] if double else [(0,.036,.288,.128)]
    for i,(x,y,h,r) in enumerate(peaks):
        rings=[(x,y,z*h,r*s,r*.88*s) for z,s in [
            (-.038,1.02),(.11,1.04),(.29,.92),(.48,.81),(.64,.71),(.81,.55),(.93,.36),(.97,.23)]]
        loft('Rounded peak '+str(i+1),rings,44,stone,'998377',
             lambda a,t:1+.09*cos(6*a+t*4)+.063*sin(3*a-t*5),
             lambda a,t:.89+.11*sin(a*3)+.09*cos(6*a+t))
        pillow('Summit fleece',(x,y,h*.937),(r*.42,r*.37,h*.115),stone,'f6f1e6')
        for j in range(7):
            a=(j*2.399+i*3.8) % tau
            k=.64 if j%3 else .83
            z=h*(.23 + .36*((j*3)%7)/6)
            pillow('Turf ledge',(x+k*r*cos(a),y+k*r*sin(a),z),
                   (r*.43,r*.25,.015),moss,'9bb958' if j%2 else '86a746',a+1.15)
    anchors={'approach':(0,-.173,.004)}
    if double:
        platforms=[(-.084,-.097,.085),(.076,-.073,.144),(-.074,-.048,.211)]
    else:
        platforms=[(.080,-.100,.084),(-.074,-.073,.151),(.037,-.043,.221)]
    for i,(x,y,z) in enumerate(platforms,1):
        pillow('Platform bracket',(x,y+.025,z-.019),(.037,.049,.023),stone,'8f7768')
        board('Timber step '+str(i),(x,y,z),(.050,.043,.010),wood)
        anchors['level-'+str(i)]=(x,y,z+.010)
    return root,anchors


def build(asset):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    wood=material('facility_wood')
    textile=material('facility_textile')
    stone=material('facility_stone')
    moss=material('facility_moss')
    if asset=='cat_den_a':
        return den(wood,textile)
    if asset=='cat_perch_a':
        return perch(wood)
    return mountain(asset.endswith('_b'),wood,stone,moss)


all_anchors={}
for asset in ['cat_den_a','cat_perch_a','climb_mountain_a','climb_mountain_b']:
    root, anchors = build(asset)
    all_anchors[asset]={key:[x,z,-y] for key,(x,y,z) in anchors.items()}
    export_asset(root,asset,(4500,1650))
config=BASE/'config'/'cat-facility-anchors.json'
config.write_text(json.dumps(all_anchors,indent=2)+'\n')
