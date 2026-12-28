"""Converte assets/Pulso-AR-Drone1.blend em public/models/drone.glb.

Uso:  pip install bpy && python scripts/export-drone.py
Une as peças por grupo (corpo e asas) e material: menos chamadas de desenho no celular.
"""
import pathlib
import bpy

ROOT = pathlib.Path(__file__).resolve().parent.parent
bpy.ops.wm.open_mainfile(filepath=str(ROOT / 'assets/Pulso-AR-Drone1.blend'), use_scripts=False)

# Menos segmentos nos chanfros e nas esferas: some no tamanho em que o drone aparece.
for obj in bpy.data.objects:
    for mod in obj.modifiers:
        if mod.type == 'BEVEL':
            mod.segments = min(mod.segments, 1)

WINGS = {'Asa direita': 'wingR', 'Asa esquerda': 'wingL'}


def group_of(obj):
    while obj:
        if obj.name in WINGS:
            return obj.name
        obj = obj.parent
    return 'Corpo'


deps = bpy.context.evaluated_depsgraph_get()
pivots = {name: bpy.data.objects[name].matrix_world.translation.copy() for name in WINGS}
baked = {}
for obj in [o for o in bpy.data.objects if o.type == 'MESH']:
    mesh = bpy.data.meshes.new_from_object(obj.evaluated_get(deps))
    mesh.transform(obj.matrix_world)
    copy = bpy.data.objects.new(obj.name + '_bake', mesh)
    baked.setdefault((group_of(obj), obj.material_slots[0].material.name), []).append(copy)

originals = list(bpy.data.objects)
for copies in baked.values():
    for copy in copies:
        bpy.context.scene.collection.objects.link(copy)
for obj in originals:
    if not obj.name.endswith('_bake'):
        bpy.data.objects.remove(obj)

roots = {}
for name in ['Corpo', *WINGS]:
    root = bpy.data.objects.new(WINGS.get(name, 'body'), None)
    root.location = pivots.get(name, (0, 0, 0))
    bpy.context.scene.collection.objects.link(root)
    roots[name] = root
bpy.context.view_layer.update()

for (group, material), copies in baked.items():
    bpy.ops.object.select_all(action='DESELECT')
    for copy in copies:
        copy.select_set(True)
    bpy.context.view_layer.objects.active = copies[0]
    if len(copies) > 1:
        bpy.ops.object.join()
    joined = copies[0]
    joined.name = f'{roots[group].name}_{material}'
    joined.data.transform(roots[group].matrix_world.inverted())
    joined.parent = roots[group]

for mat in bpy.data.materials:
    node = mat.node_tree and mat.node_tree.nodes.get('Principled BSDF')
    if node:
        print(mat.name, {k: node.inputs[k].default_value[:] if hasattr(node.inputs[k].default_value, '__len__')
                         else round(node.inputs[k].default_value, 2)
                         for k in ('Base Color', 'Metallic', 'Roughness', 'Emission Color', 'Emission Strength')})

out = ROOT / 'public/models/drone.glb'
bpy.ops.export_scene.gltf(filepath=str(out), export_format='GLB', export_yup=True,
                          export_texcoords=False, export_animations=False,
                          export_cameras=False, export_lights=False)
print('tris', sum(len(p.vertices) - 2 for o in bpy.data.objects if o.type == 'MESH' for p in o.data.polygons), out.stat().st_size)
