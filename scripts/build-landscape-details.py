"""Build the grassland, desert, flower and rock plates with a shared ground origin."""
from math import cos, pi, sin

import bpy
from plant_asset import export_asset, finish, linear, material


def sculpt(name, shape, mat, tint, segments=24, rings=14):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=segments, ring_count=rings)
    obj = bpy.context.object
    obj.name = name
    original = [tuple(v.co) for v in obj.data.vertices]
    for vertex, point in zip(obj.data.vertices,original):
        vertex.co = shape(*point)
    finish(obj, mat, tint, (1+.075*sin(x*10+y*4)*cos(y*8-z*7) for x,y,z in original))
    return obj,original


def cushion(name, center, dimensions, mat, tint, angle=0):
    def shape(x,y,z):
        sx,sy,sz=dimensions
        f=1+.058*sin(5*x+z*1.8)*cos(7*y-3*z)
        dx,dy=sx*x*f,sy*y*f
        return (center[0]+dx*cos(angle)-dy*sin(angle),
                center[1]+dx*sin(angle)+dy*cos(angle),center[2]+sz*z*f)
    return sculpt(name,shape,mat,tint,16,9)[0]


def ground(kind,variant,mat):
    if kind=='grass_slope':
        width,depth,rise=(.205,.157,.079) if variant=='a' else (.29,.137,.073)
        bend=0
        tint='a2ba55'
    elif kind=='desert':
        width,depth,rise,bend,tint=(.22,.17,.035,.02,'e4ae64')
    else:
        width,depth,rise,bend,tint=(.238,.108,.104,.085,'e7b16a') if variant=='a' else (.284,.124,.089,-.033,'e7b878')

    def shape(x,y,z):
        edge=1+.043*sin(10*x+3*y)*cos(7*y+x)
        dx=width*x*edge
        dy=depth*y*edge+bend*(x*x-.35)
        if z>=0:
            if kind=='grass_slope':
                slope=1 if variant=='a' else .30+.86*(x+1)/2
                height=.003+rise*z*slope
            else:
                crest=.78+.22*cos(3*y-3*x+bend*24)
                grooves=.012*sin(11*y-4*sin(4*x))*z
                height=.002+rise*z*crest+grooves
        else:
            height=.003+.037*z
        return dx,dy,height
    obj,coords=sculpt('Contoured felt surface',shape,mat,tint,42,20)
    attr=obj.data.color_attributes['COLOR']
    base=linear('9d895e' if kind=='grass_slope' else 'c09155')
    top=linear(tint)
    for i,(x,y,z) in enumerate(coords):
        t=min(1,max(0,(z+.04)/.17))
        stripe=1+.071*sin(y*15-3*sin(x*6))+.034*sin(17*x+7*y)
        attr.data[i].color=(*[a+(b*stripe-a)*t for a,b in zip(base,top)],1)
    return obj


def bloom(name,xy,height,scale,stem_mat,petal_mat,tint,phase):
    x,y=xy
    root=cushion(name+' stem',(x,y,height*.46),(.007*scale,.007*scale,height*.52),stem_mat,'63843b')
    for i in range(3):
        a=phase+i*2.08
        spread=.020*scale
        cushion('Leaf',(x+spread*cos(a),y+spread*sin(a),height*(.35+i*.11)),
                (.027*scale,.010*scale,.008*scale),stem_mat,
                '86a74b' if i%2 else '789946',a)
    for i in range(5):
        a=2*pi*i/5+phase
        r=.020*scale
        cushion('Petal',(x+r*cos(a),y+r*sin(a),height+.004*scale*cos(a)),
                (.0155*scale,.011*scale,.0075*scale),petal_mat,tint,a)
    cushion('Pollen',(x,y,height+.005*scale),(.012*scale,.012*scale,.010*scale),petal_mat,'dfaf41')
    return root


def flowers(kind,variant):
    stems=material('foliage_plush')
    petals=material('petal_felt')
    tones={'a':'f7edd6','b':'e6979b','c':'f0c44f'}
    if kind=='flower':
        return bloom('Flower',(0,0),.091,.97,stems,petals,tones[variant],.30)
    root=cushion('Leaf cushion',(0,0,.012),(.071,.057,.020),stems,'769748')
    sites=[(-.033,.011,.072),(.019,.024,.083),(.026,-.030,.064),(-.026,-.027,.054)]
    for i,(x,y,h) in enumerate(sites):
        tint=tones['a' if variant=='c' and i==2 else variant]
        bloom('Flower',(x,y),h,.73+.12*(i%2),stems,petals,tint,i*1.1)
    return root


def boulder(name,center,dims,angle,mat,tint):
    def shape(x,y,z):
        grain=sin(x*7+y*4)*cos(z*5-y*2)
        soft=1+.11*grain
        px,py=x*dims[0]*soft,y*dims[1]*soft
        h=z*dims[2]*soft
        return (center[0]+px*cos(angle)-py*sin(angle)+.010*z,
                center[1]+px*sin(angle)+py*cos(angle),center[2]+h)
    return sculpt(name,shape,mat,tint,20,12)[0]


def rocks(kind,variant,mat):
    palette=['a79b8c','b6a899','938b84','c6b7a2']
    if kind=='rock':
        size={'a':(.077,.061,.065),'b':(.089,.059,.035),'c':(.053,.053,.092)}[variant]
        return boulder('Cushioned stone',(0,0,size[2]*.69),size,.18,mat,palette[ord(variant)-97])
    if variant=='a':
        group=[(-.041,.004,.046,.073,.058,.067,.0),(.048,.013,.028,.052,.04,.042,.43),(.011,-.052,.017,.040,.031,.028,.18)]
    else:
        group=[(-.095,.007,.024,.054,.046,.036,.12),(-.027,.011,.039,.059,.050,.051,.24),
               (.040,.017,.035,.062,.044,.048,-.15),(.108,-.020,.020,.047,.035,.031,.40),
               (.013,-.046,.016,.040,.027,.027,.17)]
    return [boulder('Stone '+str(i+1), g[:3],g[3:6],g[6],mat,palette[i%4])
            for i,g in enumerate(group)][0]


CATALOG = {
    'grass_slope':'ab','desert':'a','sand_dune':'ab','flower':'ab',
    'flower_cluster':'abc','rock':'abc','rock_cluster':'ab',
}
for kind,variants in CATALOG.items():
    for variant in variants:
        bpy.ops.wm.read_factory_settings(use_empty=True)
        if kind.startswith('flower'):
            main=flowers(kind,variant)
            budgets=(1900,690)
        elif kind.startswith('rock'):
            main=rocks(kind,variant,material('landscape_stone'))
            budgets=(1750,620) if kind=='rock_cluster' else (600,220)
        else:
            main=ground(kind,variant,material('landscape_grass' if kind=='grass_slope' else 'landscape_sand'))
            budgets=(2100,750)
        export_asset(main,kind+'_'+variant,budgets)
