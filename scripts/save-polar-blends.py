"""Save editable meshes from the procedural polar exports."""
import json
from pathlib import Path

import bpy

BASE = Path("素材/星球/技术规划/阶段2交付")
WORLD = json.loads(Path("public/planet-preview/world.json").read_text())

for model in WORLD["models"]:
    if model["role"] != "polar" or model["lod"] != 0:
        continue
    name = model["id"]
    family = name.rsplit("_", 1)[0]
    source = BASE / "export" / family / (name + ".glb")
    destination = BASE / "source" / family / (name + ".blend")
    destination.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(source.resolve()))
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=str(destination.resolve()), compress=True)
