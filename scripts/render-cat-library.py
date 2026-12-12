# Input is produced by node scripts/build-cat-library.mjs
import bpy as b, numpy as np, json, math
from pathlib import Path
from mathutils import Vector

out = Path('.build/cat-library')
icons = Path('public/cat-templates')
names = json.loads((out/'names.json').read_text())
b.ops.wm.read_factory_settings(use_empty=True)
s = b.context.scene
s.render.engine = 'CYCLES'
prefs = b.context.preferences.addons['cycles'].preferences
prefs.refresh_devices()
if any(d.type == 'METAL' for d in prefs.devices):
    prefs.compute_device_type = 'METAL'
    for dev in prefs.devices:
        dev.use = dev.type == 'METAL'
    s.cycles.device = 'GPU'
s.cycles.samples = 8
s.cycles.max_bounces = 3
s.cycles.use_denoising = True
s.render.film_transparent = True
s.render.resolution_percentage = 100
s.render.resolution_x = s.render.resolution_y = 256
s.world = b.data.worlds.new('Sky')
s.world.color = (.45,.43,.4)
s.view_settings.look = 'AgX - Medium High Contrast'
def material(name, gloss):
    m = b.data.materials.new(name)
    m.use_nodes = True
    nodes = m.node_tree.nodes
    bs = nodes['Principled BSDF']
    bs.inputs['Roughness'].default_value = .22 if gloss else .84
    bs.inputs['Sheen Weight'].default_value = 0 if gloss else .25
    attr = nodes.new('ShaderNodeVertexColor')
    attr.layer_name = 'Coat'
    m.node_tree.links.new(attr.outputs['Color'],bs.inputs[0])
    return m
coat = material('Coat',False)
face = material('Eyes and nose',True)
def aim(ob, target):
    ob.rotation_euler = (Vector(target)-ob.location).to_track_quat('-Z','Y').to_euler()
b.ops.object.camera_add()
cam = s.camera = b.context.object
cam.data.type = 'ORTHO'
cam.data.ortho_scale = 5.25
for pos, energy, size in [((-4,-5,7),650,5),((5,-3,4),245,4),((0,4,6),670,4)]:
    b.ops.object.light_add(type='AREA',location=pos)
    lamp = b.context.object
    lamp.data.energy = energy
    lamp.data.size = size
    aim(lamp,(0,1,2))
cats = []
for i,name in enumerate(names):
    cat = b.data.objects.new(name,None)
    cats.append(cat)
    s.collection.objects.link(cat)
    with (out/f'{i}.bin').open('rb') as file:
        for slot in range(10):
            n,k = map(int,np.fromfile(file,'<u4',2))
            xyz = np.fromfile(file,'<f4',n*3).reshape(-1,3)[:,[0,2,1]]
            xyz[:,1] = .08-xyz[:,1]
            xyz /= .073
            rgb = np.fromfile(file,'<f4',n*3).reshape(-1,3)
            tri = np.fromfile(file,'<u4',k).reshape(-1,3)
            mesh = b.data.meshes.new(f'{name}-{slot}')
            mesh.from_pydata(xyz.tolist(),[],tri.tolist())
            mesh.polygons.foreach_set('use_smooth',np.ones(len(tri),dtype=bool))
            attr = mesh.color_attributes.new('Coat','FLOAT_COLOR','POINT')
            attr.data.foreach_set('color',np.column_stack([rgb,np.ones(n,dtype='f')]).ravel())
            mesh.materials.append(face if slot==8 else coat)
            obj = b.data.objects.new(mesh.name,mesh)
            s.collection.objects.link(obj)
            obj.parent = cat
    cam.location = (11,-3,3.5) if i<3 else (7,-8,3.67)
    aim(cam,(0,1.17,2.04))
    s.render.filepath = str((out/f'{i}.png').resolve())
    b.ops.render.render(write_still=True)
    cat.location.x = 100 + i*6
for i,cat in enumerate(cats):
    if i<3:
        for part in cat.children:
            part.hide_render = part.hide_viewport = True
    else:
        cat.location = (((i-3)%4-1.5)*5.6-.87,0,(1-(i-3)//4)*5)
        cat.rotation_euler.z = -.69
for lamp in list(s.objects):
    if lamp.type == 'LIGHT':
        lamp.location *= 5
        lamp.data.size *= 5
        lamp.data.energy *= 25
        aim(lamp,(0,0,4.5))
cam.location = (0,-28,7)
aim(cam,(0,0,4.5))
cam.data.ortho_scale = 23
s.render.resolution_x, s.render.resolution_y = 1600,800
s.render.filepath = str((out/'breeds.png').resolve())
b.ops.wm.save_as_mainfile(filepath=str((out/'CatLibrary.blend').resolve()),compress=True)
b.ops.render.render(write_still=True)
for i in range(len(names)):
    (icons/f'{i}.png').write_bytes((out/f'{i}.png').read_bytes())
