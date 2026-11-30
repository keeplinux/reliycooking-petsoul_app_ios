"""Build plates 20–23 in Blender. Heights are relative to the back pole at radius 3."""
from math import atan2, cos, exp, hypot, pi, sin, sqrt, tau
import bpy
from plant_asset import export_asset, finish, material

# Inner bowl, broad padded lip, fluted cone and skirt. The outer envelope follows the whitebox.
PROFILE = [(0,.174),(.04,.180),(.062,.210),(.079,.265),(.093,.316),
           (.113,.342),(.137,.349),(.161,.337),(.182,.302),(.218,.259),
           (.259,.216),(.31,.164),(.359,.115),(.406,.074),(.454,.040),(.489,-.014)]
CHANNELS = [.92,3.54,5.12]


def radius_factor(a):
    return 1+.038*sin(3*a+.6)+.018*cos(5*a)-.029*cos(9*a+.45*sin(3*a))


def slope(r,a):
    s=r/radius_factor(a)
    h=PROFILE[-1][1]
    for (r0,h0),(r1,h1) in zip(PROFILE,PROFILE[1:]):
        if s<=r1:
            t=max(0,(s-r0)/(r1-r0))
            h=h0+(h1-h0)*t
            break
    lip=exp(-((s-.133)/.050)**2)
    cut=max(exp(-((atan2(sin(a-angle),cos(a-angle)))/.23)**2) for angle in CHANNELS)
    fold=(.5+.5*cos(9*a+.45*sin(3*a)+2.3*s))**3
    flute=(.006*sin(4*a-1.1)-.034*fold*exp(-((s-.255)/.156)**2))*min(1,s/.10)
    return h+flute-.066*lip*cut


def mesh(name,verts,faces,mat,tint,shades):
    data=bpy.data.meshes.new(name)
    data.from_pydata(verts,[],faces)
    data.update()
    obj=bpy.data.objects.new(name,data)
    bpy.context.collection.objects.link(obj)
    finish(obj,mat,tint,shades)
    return obj


def mountain(mat):
    verts=[(0,0,slope(0,0))]; shades=[.62]; faces=[]
    sides=108
    for ring,(r,_) in enumerate(PROFILE[1:]):
        for j in range(sides):
            a=tau*j/sides
            radius=r*radius_factor(a)
            verts.append((radius*cos(a),radius*sin(a),slope(radius,a)))
            groove=((1+cos(9*a+.45*sin(3*a)+2.3*r))/2)**3
            shades.append((.74+.30*(1-groove)+.11*sin(3*a+10*r)+.14*exp(-((r-.137)/.026)**2))*(.82 if r<.093 else 1))
            v=1+ring*sides+j; w=1+ring*sides+(j+1)%sides
            faces.append((0,v,w) if ring==0 else (v-sides,v,w,w-sides))
    return mesh('Fluted basalt and crater bowl',verts,faces,mat,'745851',shades)


def pillow(name,pos,size,mat,tint,phase):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=20,ring_count=12)
    obj=bpy.context.object;obj.name=name
    shades=[]
    for v in obj.data.vertices:
        x,y,z=v.co
        grain=sin(3*x+phase)*cos(5*y-2*z)+.28*sin(8*z+phase)
        f=1+.076*grain
        v.co=(pos[0]+size[0]*x*f,pos[1]+size[1]*y*f,pos[2]+size[2]*z*f)
        shades.append(.91+.075*grain+.055*z)
    finish(obj,mat,tint,shades)
    return obj


def lake(i,mat):
    w=[.090,.083,.095][i]; d=[.086,.091,.078][i]
    root=pillow('Molten pool',(0,0,0),(w,d,.010),mat,'ff8b23',i)
    for j in range([9,11,8][i]):
        a=j*2.39996+i*.83
        r=.15+.57*sqrt((j+.5)/[9,11,8][i])
        s=.011+.004*(1+sin(4*j+i))
        pillow('Lava blister',(w*r*cos(a),d*r*sin(a),.008),(s,s*.90,s*.54),
               mat,'ff9b36',a)
    return root


def flow(i,mat):
    a0=CHANNELS[i]
    limit=[.308,.436,.396][i]
    def angle(r):
        t=max(0,(r-.13)/(limit-.13))
        return a0+[.24,.44,.20][i]*sin(t*tau*[.76,1.13,.72][i]) * t**.62
    def ribbon(start,end,branch):
        verts=[];faces=[];shades=[];steps=54;sides=9
        for j in range(steps+1):
            t=j/steps;r=start+(end-start)*t
            a=angle(r)+branch*.56*t**1.24
            width=(.013 if branch else [.018,.020,.019][i])*(1+.15*sin(11*t+i))
            width*=.20+.80*min(1,sqrt((1-t)*18))
            for k in range(sides):
                s=k/(sides-1)*2-1
                b=a+s*width/r
                h=slope(r,b)+.0015+.008*sqrt(max(0,1-s*s))*(width/.017)
                verts.append((r*cos(b),r*sin(b),h))
                shades.append(.58+.42*sqrt(max(0,1-s*s)))
                v=j*sides+k
                if j and k: faces.append((v-sides-1,v-1,v,v-sides))
        return mesh('Fork' if branch else 'Lava tongue',verts,faces,mat,'ff8a25',shades)
    root=ribbon(.082,limit,0)
    if i==2: ribbon(.246,.350,1)
    return root


def rock(i,mat):
    sites=[[(0,0,.025,.052,.042,.039),(.030,.018,.020,.029,.032,.029)],
           [(-.026,0,.018,.038,.035,.032),(.021,.013,.021,.045,.033,.033),(.006,-.025,.014,.030,.024,.024)],
           [(-.022,0,.026,.041,.036,.040),(.024,0,.030,.035,.038,.047),(.008,.005,.065,.031,.029,.039)]][i]
    objects=[pillow('Basalt pillow',row[:3],row[3:],mat,['524245','605051','57474a'][j],i+j)
             for j,row in enumerate(sites)]
    return objects[0]


for family,count,maker,budgets in [('volcano',1,None,(5800,1650)),('lava_lake',3,lake,(1730,610)),
                                    ('lava_flow',3,flow,(1930,670)),('volcanic_rock',3,rock,(1100,300))]:
    for i in range(count):
        bpy.ops.wm.read_factory_settings(use_empty=True)
        mat=material('molten_'+family if family.startswith('lava') else 'basalt_felt')
        root=maker(i,mat) if maker else mountain(mat)
        export_asset(root,family+'_'+'abc'[i],budgets)
