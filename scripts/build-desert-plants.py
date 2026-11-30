"""Build plate 08–10 plants in Blender Z-up; glTF exports share a ground-level pivot."""
import math
from random import Random
import bpy
from plant_asset import material, finish, export_asset


def organic(name, deform, mat, tint):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=20,ring_count=12)
    obj=bpy.context.object
    obj.name=name
    shades=[]
    for v in obj.data.vertices:
        x,y,z=v.co
        v.co=deform(x,y,z)
        shades.append(1+.055*math.sin(x*9+z*4)*math.cos(y*11-z*8))
    finish(obj,mat,tint,shades)
    return obj


def lobe(name,center,size,mat,tint,texture=0):
    def shape(x,y,z):
        f=1+texture*math.sin(x*11+z)*math.cos(y*8-z*4)
        return tuple(c+n*s*f for c,n,s in zip(center,(x,y,z),size))
    return organic(name,shape,mat,tint)


def leaf(center,angle,reach,width,rise,drop,mat,tint):
    # A thick arched blade. Its tip narrows with the sphere cross section.
    def shape(x,y,z):
        t=(x+1)/2
        along=reach*t
        cross=width*y
        height=rise*t+drop*math.sin(t*math.pi)+z*width*.46
        return (center[0]+along*math.cos(angle)-cross*math.sin(angle),
                center[1]+along*math.sin(angle)+cross*math.cos(angle),center[2]+height)
    return organic('Felt blade',shape,mat,tint)


def plant(asset):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    rng=Random(asset)
    bark=material('trunk_plush')
    foliage=material('grass_plush' if asset.startswith('grass') else 'foliage_plush')
    v=asset[-1]
    if asset.startswith('palm'):
        height=.30 if v=='a' else .27
        bend=.01 if v=='a' else .079
        for i in range(8):
            t=i/7
            r=.034-.014*t
            part=lobe('Layered trunk',(bend*t*t,0,height*t+.016),(r,r,.038),bark,['97623d','a66c3a'][i%2])
            if not i: root=part
        for i in range(10):
            tier=i%2
            leaf((bend,0,height+.018),math.tau*i/10,.153-tier*.038,.033,
                 -.056+tier*.089,.060,foliage,['64913e','87a64b','5b8643'][i%3])
        budgets=(1750,770,350)
    elif asset.startswith('shrub'):
        wide=1.48 if v=='b' else 1
        root=lobe('Root crown',(0,0,.011),(.028,.025,.017),bark,'97633f')
        for i in range(9):
            a=i*math.tau/7
            spread=.034 if i<7 else .012
            lobe('Leaf tuft',(wide*spread*math.cos(a),spread*math.sin(a),.037 if i<7 else .060),
                 (wide*.03,.030,.033),foliage,['8eaa48','729644','a1b448'][i%3],.09)
        budgets=(590,315,150)
    else:
        root=lobe('Root cushion',(0,0,.005),(.026,.026,.011),bark,'957946')
        for i in range(11):
            a=i*2.39996+rng.uniform(-.12,.12)
            outer=i<8
            reach={'a':.029,'b':.052,'c':.070}[v]*(1 if outer else .38)
            rise={'a':.037,'b':.052,'c':.019}[v]*(1 if outer else 1.5)
            leaf((0,0,.006),a,reach,.011,rise,.016,foliage,['9eac47','899d40','b2b64f'][i%3])
        budgets=(560,280,135)
    export_asset(root,asset,budgets)


for family,variants in [('palm','ab'),('shrub','ab'),('grass_clump','abc')]:
    for variant in variants:
        plant(family+'_'+variant)
