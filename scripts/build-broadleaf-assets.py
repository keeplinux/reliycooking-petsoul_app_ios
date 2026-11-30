"""Author the three plate-07 trees with Blender 4.3 or its Python module."""
import math
import random
from plant_asset import material, finish, export_asset

import bpy
from mathutils import Vector

# Height, crown half-width, clear stem and crown depth (planet units).
FORMS = {"a": (.47, .175, .17, .24), "b": (.39, .166, .13, .22),
         "c": (.315, .184, .097, .18)}
LEAVES = ["608442", "749337", "8aa33c", "acb84a", "567d48", "8da944"]


def branch(name, path, bark):
    verts, faces, shades = [], [], []
    sides = 9
    for i,(coords,radius) in enumerate(path):
        tangent = Vector(path[min(i+1,len(path)-1)][0]) - Vector(path[max(0,i-1)][0])
        axis = tangent.normalized()
        ref = Vector((0,1,0)) if abs(axis.y)<.9 else Vector((1,0,0))
        u = axis.cross(ref).normalized()
        v = axis.cross(u)
        for j in range(sides):
            a = j*math.tau/sides
            verts.append(Vector(coords)+radius*(u*math.cos(a)+v*math.sin(a)))
            shades.append(1+.10*math.sin(3*a+.4*i))
            if i:
                k=(i-1)*sides+j
                n=(i-1)*sides+(j+1)%sides
                faces.append((k,n,n+sides,k+sides))
    faces.extend([tuple(reversed(range(sides))),tuple(range(len(verts)-sides,len(verts)))])
    mesh=bpy.data.meshes.new(name)
    mesh.from_pydata(verts,[],faces)
    mesh.update()
    obj=bpy.data.objects.new(name,mesh)
    bpy.context.collection.objects.link(obj)
    finish(obj,bark,'92603a',shades)
    return obj


def build(variant):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    rng = random.Random(211+ord(variant))
    height,width,stem,depth = FORMS[variant]
    bark,leaf = material('trunk_plush'),material('foliage_plush')
    trunk = branch('Flared trunk',[((0,0,-.004),.039),((0,0,.031),.031),
        ((-.007,.002,stem*.68),.026),((.005,.003,stem*1.08),.018),
        ((-.004,.004,height*.73),.009)],bark)
    for i in range(6):
        a=i*math.tau/6+.13
        dx,dy=math.cos(a),math.sin(a)
        branch('Root', [((dx*.010,dy*.010,.038),.019),
                        ((dx*.032,dy*.032,.012),.014),
                        ((dx*.058,dy*.058,.003),.003)],bark)
    # Offset tiers interlock when seen from above. Lower limbs stay visible below the foliage.
    for tier,(count,spread,lift,volume) in enumerate([(7,.64,.30,.39),(5,.43,.59,.43),(3,.19,.80,.37)]):
        for i in range(count):
            angle=i*math.tau/count+tier*1.82+rng.uniform(-.12,.12)
            dx,dy=math.cos(angle),math.sin(angle)
            x,y=width*spread*dx,width*spread*dy
            z=height-depth+depth*lift+rng.uniform(-.008,.008)
            if tier==0:
                branch('Fork', [((-.003,0,stem*.64),.019),
                       ((x*.56,y*.56,stem*1.12),.014),((x,y,z),.007)],bark)
            bpy.ops.mesh.primitive_uv_sphere_add(segments=24,ring_count=16,location=(x,y,z))
            obj=bpy.context.object
            obj.name='Crown tuft'
            shades=[]
            phase=rng.random()*math.tau
            for vert in obj.data.vertices:
                n=vert.co.normalized()
                grain=math.cos(10*n.x+phase)*math.sin(11*n.y-2*n.z)*math.cos(7*n.z)
                bulge=1+.094*grain+.038*math.sin(n.x*15+n.z*9+phase)
                vert.co=(n.x*width*volume*bulge,n.y*width*volume*bulge,n.z*depth*.29*bulge)
                shades.append(.99+.14*grain+.04*n.z)
            finish(obj,leaf,LEAVES[(i*3+tier+rng.randrange(3))%len(LEAVES)],shades)
    export_asset(trunk,'broadleaf_'+variant,(2350,830,330))


for variant in FORMS:
    build(variant)
