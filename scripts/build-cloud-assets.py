"""Build the three reviewed cloud shapes with Blender 4.3 (or its bpy module).
Run from the repository root. The .blend retains the editable volume and modifiers.
"""
from pathlib import Path
from math import sin, cos, tau
import bpy
from mathutils import Vector

BASE = Path("素材/星球/技术规划/阶段2交付")
# x, depth, height, and ellipsoid radii, in planet units (Blender Z up).
LOBES = {
    "cloud_cumulus_a": [
        (-.19, .01, .007, .135, .13, .11), (-.073, .05, .08, .149, .125, .14),
        (.045, .01, .115, .153, .139, .16), (.19, .015, .018, .135, .12, .115),
        (-.095, -.07, -.012, .12, .096, .085), (.057, -.085, -.003, .13, .1, .105),
    ],
    "cloud_layered_a": [
        (-.19, .018, -.008, .18, .106, .072), (.003, .01, -.009, .23, .12, .084),
        (.21, .012, -.01, .15, .094, .069), (-.09, .023, .045, .147, .102, .095),
        (.073, .02, .08, .14, .116, .118), (.175, -.042, .033, .112, .085, .078),
        (-.09, -.065, .001, .136, .08, .071),
    ],
}
# Centerline and cross-section radius from the tapered tail to the rolled tip.
CURL = [(-.40,.0,.003),(-.31,-.006,.027),(-.20,.013,.057),(-.09,.048,.081),
        (.025,.022,.085),(.13,-.013,.068),(.23,.007,.067),(.288,.067,.064),
        (.263,.126,.058),(.207,.14,.048),(.181,.108,.032),(.20,.09,.005)]


def rolled_cloud():
    controls = [Vector(p) for p in CURL]
    rings = []
    for i in range(len(controls)-1):
        a,b,c,d = (controls[max(0,min(k,len(controls)-1))] for k in (i-1,i,i+1,i+2))
        for j in range(5):
            t = j/5
            rings.append(.5*((2*b)+(-a+c)*t+(2*a-5*b+4*c-d)*t*t+(-a+3*b-3*c+d)*t**3))
    rings.append(controls[-1])
    vertices, faces = [], []
    sides = 16
    for i,(x,z,r) in enumerate(rings):
        dx,dz,_ = rings[min(i+1,len(rings)-1)]-rings[max(i-1,0)]
        length = (dx*dx+dz*dz)**.5
        for j in range(sides):
            angle = j*tau/sides
            vertices.append((x-r*sin(angle)*dz/length, r*cos(angle)*.91, z+r*sin(angle)*dx/length))
            if i:
                k = (i-1)*sides+j
                n = (i-1)*sides+(j+1)%sides
                faces.append((k,n,n+sides,k+sides))
    faces += [tuple(reversed(range(sides))),tuple(range(len(vertices)-sides,len(vertices)))]
    mesh = bpy.data.meshes.new("Rolled profile")
    mesh.from_pydata(vertices,[],faces)
    mesh.update()
    obj = bpy.data.objects.new("Curl",mesh)
    bpy.context.collection.objects.link(obj)
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    return obj


def build(asset):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    if asset in LOBES:
        pieces = []
        for x,y,z,sx,sy,sz in LOBES[asset]:
            bpy.ops.mesh.primitive_uv_sphere_add(segments=24,ring_count=16,location=(x,y,z))
            obj = bpy.context.object
            obj.scale = (sx,sy,sz)
            pieces.append(obj)
        for obj in pieces:
            obj.select_set(True)
        bpy.ops.object.join()
        obj = bpy.context.object
        bpy.ops.object.transform_apply(location=True,rotation=True,scale=True)
        union = obj.modifiers.new("Continuous wool silhouette","REMESH")
        union.mode = 'VOXEL'
        union.voxel_size = .006
        soften = obj.modifiers.new("Round the joins","SMOOTH")
        soften.iterations = 3
    else:
        obj = rolled_cloud()
    obj.name = asset
    wool = bpy.data.materials.new("cloud_felt")
    wool.use_nodes = True
    shader = wool.node_tree.nodes.get("Principled BSDF")
    shader.inputs['Base Color'].default_value = (.96,.90,.81,1)
    shader.inputs['Roughness'].default_value = .91
    shader.inputs['Sheen Weight'].default_value = .35
    obj.data.materials.append(wool)
    bpy.ops.object.shade_smooth()
    source = BASE/'source'/asset[:-2]/(asset+'.blend')
    source.parent.mkdir(parents=True,exist_ok=True)
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=str(source.resolve()),compress=True)
    bpy.ops.object.convert(target='MESH')
    bpy.ops.object.shade_smooth()
    for lod,budget in enumerate((1650,480)):
        obj.data.calc_loop_triangles()
        dec = obj.modifiers.new("Overview budget","DECIMATE")
        dec.ratio = min(1,budget/len(obj.data.loop_triangles))
        bpy.ops.object.modifier_apply(modifier=dec.name)
        bpy.ops.object.mode_set(mode='EDIT')
        bpy.ops.mesh.select_all(action='SELECT')
        bpy.ops.uv.smart_project(island_margin=.015)
        bpy.ops.object.mode_set(mode='OBJECT')
        obj.data.update()
        export = BASE/'export'/asset[:-2]/(asset+('_lod1' if lod else '')+'.glb')
        export.parent.mkdir(parents=True,exist_ok=True)
        bpy.ops.export_scene.gltf(filepath=str(export.resolve()),export_format='GLB',use_selection=True,
                                  export_animations=False,export_yup=True)
        print(asset,lod,export.stat().st_size,flush=True)


for asset in [*LOBES,'cloud_wispy_a']:
    build(asset)
