import bpy as B, numpy as np, math, sys, os
from mathutils import Vector
from math import sin,cos,pi,sqrt
from pathlib import Path
out=Path(__file__).resolve().parent
args=sys.argv[sys.argv.index('--')+1:]
final='final' in args
rng=np.random.default_rng(254)
B.ops.wm.read_factory_settings(use_empty=True)
s=B.context.scene
s.render.engine='CYCLES'
prefs=B.context.preferences.addons['cycles'].preferences
prefs.compute_device_type='METAL'
prefs.refresh_devices()
for dev in prefs.devices: dev.use=dev.type=='METAL'
s.cycles.device='GPU'
s.cycles.samples=24 if final else 6
s.cycles.use_denoising=True
s.cycles.max_bounces=4
s.cycles.diffuse_bounces=2
s.cycles.transparent_max_bounces=4
s.render.resolution_percentage=100
s.render.image_settings.file_format='PNG'
s.view_settings.view_transform='AgX'
s.view_settings.look='AgX - Medium High Contrast'
s.world=B.data.worlds.new('Ivory bounce')
s.world.use_nodes=True
s.world.node_tree.nodes['Background'].inputs[0].default_value=(.72,.79,.97,1)
s.world.node_tree.nodes['Background'].inputs[1].default_value=.55
def mat(name,rgb,rough=.6,sheen=0):
    m=B.data.materials.new(name)
    m.use_nodes=True
    bs=m.node_tree.nodes.get('Principled BSDF')
    bs.inputs['Base Color'].default_value=(*rgb,1)
    bs.inputs['Roughness'].default_value=rough
    bs.inputs['Sheen Weight'].default_value=sheen
    m.diffuse_color=(*rgb,1)
    return m
def colored(m):
    nodes=m.node_tree.nodes
    a=nodes.new('ShaderNodeAttribute')
    a.attribute_name='tint'
    m.node_tree.links.new(a.outputs['Color'],nodes['Principled BSDF'].inputs[0])
    return m
coat=colored(mat('Double coat · underfur',(.38,.4,.46),.86,.16))
fiber=colored(mat('Silver guard hair',(.33,.34,.39),.72,.23))
cream=mat('Ivory',(.91,.84,.73),.8,.15)
rose=mat('Ear velvet',(.69,.287,.235),.79,.18)
nose=mat('Rose leather',(.67,.188,.148),.4)
dark=mat('Lip line',(.082,.024,.017))
rim=mat('Lashline',(.026,.011,.009),.49)
pupil=mat('Obsidian',(.002,.0016,.003),.16)
iris=colored(mat('Radial amber',(.55,.21,.025),.23))
glint=mat('Softbox reflections',(1,1,1),.16)
bs=glint.node_tree.nodes['Principled BSDF']
bs.inputs['Emission Color'].default_value=(1,.97,.89,1)
bs.inputs['Emission Strength'].default_value=3
def link(name,data,m=None):
    ob=B.data.objects.new(name,data)
    s.collection.objects.link(ob)
    if m: data.materials.append(m)
    return ob
def mesh(name,v,f,m=None):
    data=B.data.meshes.new(name)
    data.from_pydata(v,[],f)
    data.update()
    data.polygons.foreach_set('use_smooth',np.ones(len(f),dtype=bool))
    return link(name,data,m)
def ball(name,loc,scale,m=None,rot=(0,0,0)):
    B.ops.mesh.primitive_uv_sphere_add(segments=48,ring_count=32,location=loc)
    ob=B.context.object
    ob.name=name
    ob.scale=scale
    ob.rotation_euler=rot
    if m: ob.data.materials.append(m)
    for p in ob.data.polygons:p.use_smooth=True
    return ob
def line(name,pts,r,m):
    data=B.data.curves.new(name,'CURVE')
    data.dimensions='3D'
    data.bevel_depth=r
    data.bevel_resolution=3
    data.resolution_u=12
    spline=data.splines.new('BEZIER')
    spline.bezier_points.add(len(pts)-1)
    for p,v in zip(spline.bezier_points,pts):
        p.co=v[:3]
        p.handle_left_type=p.handle_right_type='AUTO'
        p.radius=v[3] if len(v)>3 else 1
    return link(name,data,m)
def union(name,parts,steps=16):
    B.ops.object.select_all(action='DESELECT')
    for part in parts:part.select_set(True)
    B.context.view_layer.objects.active=parts[0]
    B.ops.object.join()
    ob=parts[0]
    ob.name=name
    B.ops.object.transform_apply(location=True,rotation=True,scale=True)
    ob.data.remesh_voxel_size=.022 if final else .032
    B.ops.object.voxel_remesh()
    mod=ob.modifiers.new('Contour softness','SMOOTH')
    mod.factor=.82
    mod.iterations=steps*(2 if final else 1)
    B.ops.object.modifier_apply(modifier=mod.name)
    ob.data.polygons.foreach_set('use_smooth',np.ones(len(ob.data.polygons),dtype=bool))
    ob.data.update()
    return ob
def tint(data,cols):
    a=data.attributes.new('tint','FLOAT_COLOR','POINT')
    a.data.foreach_set('color',np.column_stack((cols,np.ones(len(cols)))).astype('f').ravel())
def unit(v):return v/np.maximum(np.linalg.norm(v,axis=1,keepdims=True),1e-6)
def color_at(pos,kind):
    x,y,z=pos.T
    ax=np.abs(x)
    if kind=='head':
        boundary=.4+(2.55-z)*.86-ax
        boundary+=.058*np.sin(6*(z-2.45))-.115*np.exp(-((z-2.74)/.22)**2)
        boundary=np.maximum(boundary,np.minimum(.126-.345*(z-2.8)-ax,3.22-z))
        boundary=np.minimum(boundary,.17-y)
        boundary=np.maximum(boundary,2.19-z-.22*ax-.31*y)
    elif kind=='body':
        boundary=np.maximum(.93-z-.10*np.sin(y*4),.79-y-.82*ax+.17*(z-1.7))
    elif kind=='tail':boundary=x*0-1
    elif kind=='inner':return np.tile([.44,.182,.14],(len(x),1))
    elif kind=='ear':boundary=x*0-1
    else:boundary=.81-z+.055*np.cos(x*6)
    boundary+=.009*np.sin(x*60+z*12)+.008*np.cos(y*37-z*35)
    blend=np.clip(.5+boundary*13,0,1)[:,None]
    blue=np.array([.175,.165,.193])*(.92+.08*np.sin(x*3+z*4)+.035*np.cos(y*21+z*9))[:,None]
    return blue*(1-blend)+np.array([.95,.899,.83])*blend
def groom(ob,kind,count,length):
    data=ob.data
    data.materials.clear()
    data.materials.append(coat)
    n=len(data.vertices)
    v=np.empty(n*3,'f')
    normals=np.empty_like(v)
    data.vertices.foreach_get('co',v)
    data.vertices.foreach_get('normal',normals)
    v=v.reshape(-1,3)
    normals=normals.reshape(-1,3)
    tint(data,color_at(v,kind))
    data.calc_loop_triangles()
    tris=np.empty(len(data.loop_triangles)*3,'i')
    data.loop_triangles.foreach_get('vertices',tris)
    tris=tris.reshape(-1,3)
    a,b,c=v[tris].transpose(1,0,2)
    area=np.linalg.norm(np.cross(b-a,c-a),axis=1).astype(float)
    count=int(count*(1.65 if final else .32))
    idx=tris[rng.choice(len(area),count,p=area/area.sum())]
    w=rng.dirichlet([1,1,1],count)[:,:,None]
    root=(v[idx]*w).sum(1)
    norm=unit((normals[idx]*w).sum(1))
    x,y,z=root.T
    flow=np.zeros_like(root)
    if kind=='head':
        flow[:,0]=x*1.8
        flow[:,1]=.65
        flow[:,2]=np.tanh((z-2.68)*5)-.25
    elif kind=='tail':
        flow[:,2]=1
        flow[:,0]=np.cos(z*2)*.45
    elif kind in ('ear','inner'):flow[:,2]=1
    else:
        flow[:,1]=.75 if kind=='body' else .12
        flow[:,2]=-1
    flow+=rng.normal(0,.175,root.shape)
    tangent=unit(flow-norm*(norm*flow).sum(1,keepdims=True))
    size=length*rng.uniform(.53,1.35,(count,1))
    if kind=='head':
        size*=np.clip((y+1.13)*2.3,.28,1)[:,None]
    mid=root+size*(norm*.46+tangent*.32)
    tip=root+size*(norm*rng.uniform(.38,.91,(count,1))+tangent*.86)
    hairs=B.data.hair_curves.new(kind+' fleece')
    hairs.add_curves([3]*count)
    hairs.position_data.foreach_set('vector',np.stack([root-norm*.004,mid,tip],axis=1).astype('f').ravel())
    radius=hairs.attributes.new('radius','FLOAT','POINT')
    radius.data.foreach_set('value',(rng.uniform(.72,1.22,(count,1))*[.0026,.00175,.00015]).astype('f').ravel())
    col=color_at(root,kind)*rng.uniform(.74,1.21,(count,1))
    tint(hairs,(col[:,None,:]*np.array([.74,.98,1.12])[None,:,None]).reshape(-1,3))
    link(ob.name+' · fur',hairs,fiber)
head=union('01 · Round cheeks',[
    ball('Cranium',(0,0,2.63),(1.15,.904,.976)),
    *[ball('Cheek',(.48*i,-.18,2.39),(.698,.708,.62)) for i in [-1,1]],
    ball('Chin',(0,-.68,2.07),(.402,.322,.237)),
    *[ball('Muzzle',(.199*i,-.835,2.295),(.34,.255,.265)) for i in [-1,1]],
    ball('Bridge',(0,-.805,2.53),(.191,.18,.339))],21)
groom(head,'head',155000,.079)
body=union('02 · Cobby torso',[ball('Chest',(0,.52,1.56),(.84,.899,1.054)),
    ball('Ribcage',(0,1.29,1.38),(.94,1.29,.83)),
    ball('Rump',(0,2,1.42),(.829,.84,.9)),
    ball('Neck',(0,.42,2.13),(.76,.7,.72))],29)
groom(body,'body',160000,.145)
for side in [-1,1]:
    for rear in [False,True]:
        x=side*(.521 if rear else .437)
        y=(2.07 if rear else .31)+side*.058
        parts=[ball('Upper',(x,y,1.172),(.4 if rear else .327,.51 if rear else .349,.796)),
               ball('Shin',(x,y+.032,.695),(.279,.288,.566)),
               ball('Mitten',(x,y-.092,.246),(.319,.329,.233))]
        for j in [-1,0,1]:
            parts.append(ball('Toe',(x+j*.176,y-.323+.029*abs(j),.162),(.123,.216,.16)))
        leg=union('03 · Mitten',parts,5)
        groom(leg,'leg',27000,.046)
    ear=ball('Ear',(.79*side,.006,3.463),(.415,.246,.61),None,(0,side*.269,0))
    for v in ear.data.vertices:
        v.co.x*=1-.555*v.co.z
        v.co.y*=1-.44*v.co.z
    B.ops.object.transform_apply(location=True,rotation=True,scale=True)
    groom(ear,'ear',16000,.067)
    inner=ball('Pink concha',(.815*side,-.139,3.53),(.268,.109,.395),rose,(0,side*.26,0))
    for v in inner.data.vertices:
        v.co.x*=1-.57*v.co.z
        v.co.y*=1-.49*v.co.z
    B.ops.object.transform_apply(location=True,rotation=True,scale=True)
    groom(inner,'inner',5200,.039)
    for k in range(51):
        t=k/51
        h=3.364+t*.431
        a=.607+.244*t+rng.uniform(-.023,.023)
        b=rng.uniform(.11,.264)
        line('Ear wisp',[(side*a,-.235+.072*t,h,.72),(side*(a+b*.5),-.272+.078*t,h+.076,.55),(side*(a+b),-.249+.071*t,h+.097+rng.uniform(-.046,.064),.035)],.00197,cream)
tail=line('04 · Curved plume',[(0,2.47,1.49,.74),(.59,2.91,1.77,.93),(1.02,2.84,2.42,1),(1.07,2.62,3.02,.99),(.96,2.4,3.32,.98),(.72,2.25,3.4,.89)],.29,None)
B.ops.object.select_all(action='DESELECT')
tail.select_set(True)
B.context.view_layer.objects.active=tail
tail.data.bevel_resolution=7
tail.data.use_fill_caps=True
B.ops.object.convert(target='MESH')
tail=union('04 · Curved plume',[B.context.object,ball('Tail tip',(.72,2.25,3.4),(.269,.261,.264))],6)
groom(tail,'tail',68000,.136)
for side in [-1,1]:
    x=.475*side
    z=2.693
    y=-.751
    ball('05 · Eyeliner',(x,y+.014,z),(.239,.147,.239),rim)
    verts=[]
    faces=[]
    cols=[]
    for j in range(19):
        r=.001+.999*j/18
        for k in range(192):
            t=2*pi*k/192
            verts.append((x+.226*r*cos(t),y-.163*sqrt(1-r*r),z+.226*r*sin(t)))
            streak=.89+.09*sin(71*t+2*r)+.07*cos(127*t-r)+.06*sin(256*t)
            value=(.68-.47*sin(t))*streak*(1-.95*r**5)
            cols.append((.53*value,.228*value,.058*value))
            if j:
                n=(j-1)*192+k
                m=(j-1)*192+(k+1)%192
                faces.append((n,n+192,m+192,m))
    eye=mesh('05 · Honey iris',verts,faces,iris)
    tint(eye.data,np.array(cols))
    ball('05 · Deep pupil',(x,y-.131,z+.014),(.099,.055,.124),pupil)
    ball('05 · Window reflection',(x-.063,y-.169,z+.097),(.031,.015,.024),glint)
    ball('05 · Catchlight',(x+.065,y-.165,z-.041),(.012,.008,.012),glint)
    for j in range(6):
        h=2.32-.026*j
        a=.32+.037*(j%3)
        line('06 · Whisker',[(side*a,-1.051,h,.9),(side*.64,-1.129,h+.048-j*.01,.77),(side*1.08,-1.145,h+.063-j*.034,.52),(side*(1.51-.042*j),-1.04,h-.014-j*.066,.04)],.0034,cream)
    for j in range(2):
        line('06 · Brow',[(side*(.51+j*.063),-.756,2.956,.86),(side*(.62+j*.081),-.839,3.155,.69),(side*(.72+j*.127),-.813,3.281,.05)],.00165,cream)
    line('Lip',[(0,-1.076,2.225,.94),(.093*side,-1.064,2.166,1),(.189*side,-1.05,2.151,.74),(.271*side,-1.028,2.18,.09)],.008,dark)
leather=ball('07 · Heart nose',(0,-1.071,2.381),(.12,.068,.075),nose)
for v in leather.data.vertices:
    v.co.x*=1+.5*v.co.z
    v.co.z-=.12*math.exp(-v.co.x**2*10)*max(v.co.z,0)
for i in [-1,1]:
    ball('Nostril',(i*.068,-1.124,2.376),(.026,.009,.012),dark,(0,i*-.37,0))
line('Philtrum',[(0,-1.1,2.35),(0,-1.089,2.299),(0,-1.075,2.225)],.006,dark)
B.ops.mesh.primitive_plane_add(size=6000,location=(0,0,.005))
floor=B.context.object
floor.name='Cream cyclorama'
floor.data.materials.append(mat('Warm studio',(.81,.658,.512),.85))
def aim(ob,target):
    ob.rotation_euler=(Vector(target)-ob.location).to_track_quat('-Z','Y').to_euler()
def light(name,loc,power,size,color):
    data=B.data.lights.new(name,'AREA')
    data.energy=power
    data.shape='DISK'
    data.size=size
    data.color=color
    ob=link(name,data)
    ob.location=loc
    aim(ob,(0,1,2))
light('North window',(-4,-4,7),680,5,(1,.91,.81))
light('Soft fill',(4,-3,4),345,4,(.84,.89,1))
light('Rim',(1,4.6,6),1510,3,(1,.88,.71))
light('Top bounce',(-3,2,7),620,4,(1,.97,.95))
views={'front':(0,5,5.08,1.04,2.01),'three':(34,7,5.62,1.24,2.02),'profile':(90,4,5.55,1.12,2.01),'back':(180,6,5.15,1.05,2.01),'rear':(138,8,5.45,1.15,2.01),'face':(0,2,2.79,-.15,2.87),'left':(-42,6,5.55,1.27,2.01)}
views['top']=(66,69,5.57,1.12,2.0)
views['turn']=(-130,5,5.82,1.44,2.0)
views['portrait']=(51,3,5.49,1.38,2.0)
pivot=link('Head pose',None)
pivot.location=(0,0,2.63)
B.context.view_layer.update()
for ob in list(s.objects):
    if ob.name.startswith(('01 ·','Ear','Pink concha','05 ·','06 ·','07 ·','Nostril','Lip','Philtrum')):
        ob.parent=pivot
        ob.matrix_parent_inverse=pivot.matrix_world.inverted()
pivot.scale=(.89,.89,.89)
pivot.location.z+=.104
s.frame_end=3
for f,rot in enumerate([(0,0,0),(-.17,.116,-1.79),(-.203,.105,.78)],1):
    pivot.rotation_euler=rot
    pivot.keyframe_insert(data_path='rotation_euler',frame=f)
s.frame_set(1)
for key,(angle,elevation,width,cy,cz) in views.items():
    a=math.radians(angle)
    cam=link(key,B.data.cameras.new(key))
    distance=17 if key=='portrait' else 14
    cam.location=(distance*sin(a),cy-distance*cos(a),cz+distance*math.tan(math.radians(elevation)))
    cam.data.type='ORTHO'
    cam.data.ortho_scale=width
    aim(cam,(0,cy,cz))
floor.data.materials[0].node_tree.nodes['Principled BSDF'].inputs['Emission Color'].default_value=(1,.76,.57,1)
floor.data.materials[0].node_tree.nodes['Principled BSDF'].inputs['Emission Strength'].default_value=.51
s.render.resolution_x=s.render.resolution_y=1280
s.render.resolution_percentage=100
s.camera=B.data.objects['portrait']
s.frame_set(3)
for screen in B.data.screens:
    if screen.name=='Layout':
        for area in screen.areas:
            if area.type=='VIEW_3D':
                space=area.spaces.active
                space.region_3d.view_perspective='CAMERA'
                space.overlay.show_overlays=False
                space.shading.color_type='MATERIAL'
if final:
    B.ops.wm.save_as_mainfile(filepath=str(out/'British-Blue-White.blend'),compress=True)
for key in args:
    if key not in views:continue
    s.frame_set({'turn':2,'portrait':3}.get(key,1))
    s.camera=B.data.objects[key]
    s.render.resolution_x=s.render.resolution_y=1280 if final else 540
    s.render.filepath=str(out/(('' if final else 'review-')+key+'.png'))
    B.ops.render.render(write_still=True)
