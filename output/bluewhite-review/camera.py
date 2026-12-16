import bpy
from mathutils import Vector
s=bpy.context.scene
cam=s.camera
cam.location+=cam.rotation_euler.to_matrix() @ Vector((0,0,3))
prefs=bpy.context.preferences.addons['cycles'].preferences
prefs.compute_device_type='METAL'
prefs.refresh_devices()
for dev in prefs.devices:dev.use=dev.type=='METAL'
bpy.context.preferences.filepaths.save_version=0
bpy.ops.wm.save_as_mainfile(filepath=bpy.data.filepath,compress=True)
s.render.filepath='//portrait.png'
bpy.ops.render.render(write_still=True)
