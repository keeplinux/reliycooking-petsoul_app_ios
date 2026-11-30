"""Shared felt materials and editable source / mobile mesh export for scenography."""
from pathlib import Path
import bpy

BASE = Path("素材/星球/技术规划/阶段2交付")

def linear(hex_color):
    channels = [int(hex_color[i:i+2],16)/255 for i in (0,2,4)]
    return [c/12.92 if c <= .04045 else ((c+.055)/1.055)**2.4 for c in channels]


def material(name):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    tree = mat.node_tree
    shader = tree.nodes.get('Principled BSDF')
    color = tree.nodes.new('ShaderNodeVertexColor')
    color.layer_name = 'COLOR'
    tree.links.new(color.outputs['Color'], shader.inputs['Base Color'])
    shader.inputs['Roughness'].default_value = .9
    return mat


def finish(obj, mat, color, variances):
    obj.data.materials.append(mat)
    rgb = linear(color)
    attr = obj.data.color_attributes.new(name='COLOR',type='FLOAT_COLOR',domain='POINT')
    for v,shade in zip(attr.data,variances):
        v.color = (*[c*shade for c in rgb],1)
    for face in obj.data.polygons:
        face.use_smooth = True




def export_asset(root, asset, budgets):
    bpy.context.view_layer.objects.active=root
    bpy.ops.object.select_all(action='SELECT')
    source=BASE/'source'/asset.rsplit('_',1)[0]/(asset+'.blend')
    source.parent.mkdir(parents=True,exist_ok=True)
    bpy.context.preferences.filepaths.save_version=0
    bpy.ops.wm.save_as_mainfile(filepath=str(source.resolve()),compress=True)
    bpy.ops.object.join()
    root.name=asset
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(island_margin=.015)
    bpy.ops.object.mode_set(mode='OBJECT')
    for lod,target in enumerate(budgets):
        root.data.calc_loop_triangles()
        mod=root.modifiers.new('Silhouette','DECIMATE')
        mod.ratio=min(1,target/len(root.data.loop_triangles))
        bpy.ops.object.modifier_apply(modifier=mod.name)
        # Collapsing joined tufts can leave redundant mesh edges at the coarser levels.
        root.data.validate()
        root.data.update()
        out=BASE/'export'/asset.rsplit('_',1)[0]/(asset+('_lod'+str(lod) if lod else '')+'.glb')
        out.parent.mkdir(parents=True,exist_ok=True)
        bpy.ops.export_scene.gltf(filepath=str(out.resolve()),export_format='GLB',
                                  use_selection=True,export_animations=False)
