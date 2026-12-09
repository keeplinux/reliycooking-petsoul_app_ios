"""Save editable meshes and matching section anchors from the authored waterway exports."""
import json
import sys
from pathlib import Path

import bpy
from mathutils import Quaternion, Vector

BASE = Path("素材/星球/技术规划/阶段2交付")
world = json.loads(Path("public/planet-preview/world.json").read_text())
selected = set(sys.argv[1:])
for model in world["models"]:
    if model["role"] not in ("water", "bank"):
        continue
    name = model["id"]
    if selected and name not in selected:
        continue
    family = name[:-2]
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str((BASE/"export"/family/(name+".glb")).resolve()))
    section = "mouth" if family == "estuary" else name[-1]
    reach = next(row for row in world["waterway"]["joins"] if row["section"] == section)
    origin = Vector(model["placement"]["position"])
    x,y,z,w = model["placement"]["quaternion"]
    inv = Quaternion((w,x,y,z)).inverted()
    for label in ("from","to"):
        x,y,z = inv @ (Vector(reach[label])-origin)
        anchor = bpy.data.objects.new(label,None)
        bpy.context.collection.objects.link(anchor)
        anchor.empty_display_size = .025
        anchor.location = (x,-z,y)
    source = BASE/"source"/family/(name+".blend")
    source.parent.mkdir(parents=True,exist_ok=True)
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=str(source.resolve()),compress=True)
