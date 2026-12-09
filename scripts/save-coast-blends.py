"""Create editable Blender files from the procedural shoreline and island assets."""
from pathlib import Path
import sys

import bpy

BASE = Path("素材/星球/技术规划/阶段2交付")
VARIANTS = ("shore_a", "shore_b", "shore_c", "island_a", "island_b", "island_c")

requested = tuple(sys.argv[1:]) or VARIANTS
for asset in requested:
    if asset not in (*VARIANTS, "ocean_shell_a"):
        raise ValueError(f"Unknown coast asset: {asset}")
    family = asset.rsplit("_", 1)[0]
    source = BASE / "export" / family / (asset + ".glb")
    destination = BASE / "source" / family / (asset + ".blend")
    destination.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(source.resolve()))
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=str(destination.resolve()), compress=True)
