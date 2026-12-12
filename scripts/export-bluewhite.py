# Blender -b output/bluewhite-review/British-Blue-White.blend -P scripts/export-bluewhite.py
import bpy as b, struct, pathlib
s=b.context.scene
s.frame_set(1)
parts=[([],[]) for _ in range(10)]
for ob in list(s.objects):
    if ob.type not in ('MESH','CURVE') or not ob.name.startswith(('01 ·','02 ·','03 ·','04 ·','05 ·','06 ·','07 ·','Ear.','Pink concha','Nostril','Lip','Philtrum')) and ob.name != 'Ear': continue
    name=ob.name
    slot=0 if name.startswith('02') else 5 if name.startswith('01') else 9 if name.startswith('04') else 8
    if name.startswith('03'):slot=[1,3,2,4][int(name.split('.')[-1]) if '.' in name else 0]
    if name.startswith(('Ear','Pink')):slot=7 if '.001' in name else 6
    if ob.type=='CURVE':
        ob.data.bevel_resolution=0
        ob.data.resolution_u=4
    elif len(ob.data.polygons)>400:
        mod=ob.modifiers.new('mobile','DECIMATE')
        mod.ratio=.24 if slot!=8 else .32
    obj=ob.evaluated_get(b.context.evaluated_depsgraph_get())
    mesh=obj.to_mesh()
    mesh.calc_loop_triangles()
    attr=mesh.attributes.get('tint')
    mat=mesh.materials[0]
    verts,indices=parts[slot]
    start=len(verts)
    kind=1 if 'pupil' in name else 2 if 'iris' in name else 3 if name.startswith('05') else 4 if name.startswith(('07','Nostril')) else 0
    for v in mesh.vertices:
        x,y,z=obj.matrix_world@v.co
        if abs(x)>1.7 or abs(y)>3.5 or not -.1<z<4.3:
            raise ValueError(f'猫咪网格越界 {name}: {(x,y,z)}')
        rgb=attr.data[v.index].color[:3] if attr else mat.diffuse_color[:3]
        verts.append((x,z,-y,*rgb,kind))
    for tri in mesh.loop_triangles:indices.extend(start+i for i in tri.vertices)
    obj.to_mesh_clear()
if any(not vs or not ix for vs,ix in parts):
    raise ValueError('猫咪部件缺失')
with pathlib.Path('src/cat-studio/bluewhite-v1.bin').open('wb') as f:
    for vs,ix in parts:
        print(len(vs),[round(sum(v[i] for v in vs)/len(vs),2) for i in range(3)])
        f.write(struct.pack('<II',len(vs),len(ix)))
        for v in vs:f.write(struct.pack('<7f',*v))
        f.write(struct.pack('<%dI'%len(ix),*ix))
