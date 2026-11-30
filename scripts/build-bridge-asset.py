"""Create the stage-two wooden bridge in local Blender XYZ, exporting to glTF Y up."""
import bpy
from mathutils import Vector
from pathlib import Path

base = Path('素材/星球/技术规划/阶段2交付')
bpy.ops.wm.read_factory_settings(use_empty=True)
parts = []


def finish(obj, name, color, bevel=0):
    obj.name = name
    material = bpy.data.materials.get(name.split('.')[0])
    if material is None:
        material = bpy.data.materials.new(name.split('.')[0])
        material.diffuse_color = (*color, 1)
        material.use_nodes = True
        shader = material.node_tree.nodes['Principled BSDF']
        shader.inputs['Base Color'].default_value = (*color, 1)
        shader.inputs['Roughness'].default_value = .88
    obj.data.materials.append(material)
    if bevel:
        mod = obj.modifiers.new("Soft edges", 'BEVEL')
        mod.width, mod.segments = bevel, 3
        obj.modifiers.new("Face normals",'WEIGHTED_NORMAL')
    parts.append(obj)


def arch(y):
    return .012 + .023*max(0,1-(y/.092)**2)


def cord(name,coords,r,color):
    curve = bpy.data.curves.new(name,'CURVE')
    curve.dimensions = '3D'
    curve.bevel_depth, curve.bevel_resolution = r,2
    curve.use_fill_caps = True
    line = curve.splines.new('POLY')
    line.points.add(len(coords)-1)
    for p,co in zip(line.points,coords):
        p.co = (*co,1)
    obj = bpy.data.objects.new(name,curve)
    bpy.context.collection.objects.link(obj)
    finish(obj,name,color)


for i in range(9):
    y = (i-4)*.021
    bpy.ops.mesh.primitive_cube_add(size=1,location=(0,y,arch(y)))
    obj = bpy.context.object
    obj.dimensions = (.169,.0208,.015)
    bpy.ops.object.transform_apply(location=False,rotation=False,scale=True)
    obj.rotation_euler.x = -.046*y/.092**2
    finish(obj,'Honey' if i%3 else 'Oak',(.56,.30,.102) if i%3 else (.46,.225,.072),.0036)
for x in [-.087,.087]:
    ys = [(i-8)*.011 for i in range(17)]
    cord('Stringer',[(x,y,arch(y)-.007) for y in ys],.008,(.37,.155,.045))
    cord('Rope',[(x,y,.075-.014*(1-(y/.088)**2)) for y in ys],.0038,(.72,.47,.21))
    for y in [-.088,.088]:
        bpy.ops.mesh.primitive_cylinder_add(vertices=12,radius=.011,depth=.086,location=(x,y,.038))
        finish(bpy.context.object,'Post',(.45,.22,.077),.0025)
        bpy.ops.mesh.primitive_torus_add(major_segments=16,minor_segments=6,major_radius=.011,minor_radius=.0028,location=(x,y,.075))
        finish(bpy.context.object,'Rope',(.72,.47,.21))
bpy.ops.object.select_all(action='SELECT')
bpy.context.view_layer.objects.active = parts[0]
bpy.context.preferences.filepaths.save_version = 0
source = base/'source/bridge/bridge_a.blend'
source.parent.mkdir(parents=True,exist_ok=True)
bpy.ops.wm.save_as_mainfile(filepath=str(source.resolve()),compress=True)
bpy.ops.object.convert(target='MESH')
bpy.ops.object.join()
obj = bpy.context.object
obj.name = 'bridge_a'
bpy.ops.object.transform_apply(location=True,rotation=True,scale=True)
for lod in (0,1):
    if lod:
        dec = obj.modifiers.new('Overview','DECIMATE')
        dec.ratio = .38
        bpy.ops.object.modifier_apply(modifier=dec.name)
    out = base/'export/bridge'/('bridge_a_lod1.glb' if lod else 'bridge_a.glb')
    out.parent.mkdir(parents=True,exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=str(out.resolve()),export_format='GLB',use_selection=True,export_animations=False)
