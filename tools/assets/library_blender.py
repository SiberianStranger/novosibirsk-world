"""Convert one staged model to glTF using Blender's standard interchange importers."""

import gc
import json
from pathlib import Path, PureWindowsPath
import sys

import bpy


def import_model(source, options, stage):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.preferences.filepaths.temporary_directory = str(stage)
    match source.suffix.lower():
        case ".fbx":
            if options.get("engine") == "blender-native":
                bpy.ops.wm.fbx_import(filepath=str(source))
            else:
                bpy.ops.import_scene.fbx(filepath=str(source), use_image_search=False, use_anim=True,
                                         use_custom_normals=options.get("useCustomNormals", True))
        case ".obj":
            bpy.ops.wm.obj_import(filepath=str(source), validate_meshes=True)
        case ".blend":
            bpy.ops.wm.open_mainfile(filepath=str(source), load_ui=False, use_scripts=False)
        case ".gltf" | ".glb":
            bpy.ops.import_scene.gltf(filepath=str(source))
        case extension:
            raise ValueError(f"Unsupported import format: {extension}")


def restore_images(staging):
    choices = {}
    for file in staging.rglob("*"):
        if file.is_file():
            choices.setdefault(file.name.casefold(), []).append(file)
    linked, absent = [], []
    for image in bpy.data.images:
        if image.source != "FILE" or image.packed_file:
            continue
        name = PureWindowsPath(image.filepath).name
        path = Path(bpy.path.abspath(image.filepath))
        matches = choices.get(name.casefold(), [])
        if path.is_file() and path.resolve().is_relative_to(staging):
            linked.append(str(path.relative_to(staging)))
        elif len(matches) == 1:
            image.filepath = str(matches[0])
            image.reload()
            linked.append(str(matches[0].relative_to(staging)))
        else:
            absent.append(name)
    return linked, absent


def add_map(material, channel, path):
    material.use_nodes = True
    tree = material.node_tree
    shader = next((node for node in tree.nodes if node.type == "BSDF_PRINCIPLED"), None)
    if shader is None:
        return False
    image = bpy.data.images.load(str(path), check_existing=True)
    node = tree.nodes.new("ShaderNodeTexImage")
    node.image = image
    if channel not in {"Base Color", "Emission Color"}:
        image.colorspace_settings.name = "Non-Color"
    socket = node.outputs["Color"]
    if channel == "Normal":
        normal = tree.nodes.new("ShaderNodeNormalMap")
        tree.links.new(socket, normal.inputs["Color"])
        socket = normal.outputs["Normal"]
    tree.links.new(socket, shader.inputs[channel])
    if channel == "Base Color" and image.channels == 4 and material.get("library-alpha-map"):
        tree.links.new(node.outputs["Alpha"], shader.inputs["Alpha"])
    return True


def relink_maps(staging, mappings):
    linked = []
    for entry in mappings:
        path = (staging / entry["path"]).resolve()
        if not path.is_relative_to(staging) or not path.is_file():
            raise ValueError("Material map is absent from staging")
        for material in bpy.data.materials:
            if entry.get("material") and material.name.casefold() != entry["material"].casefold():
                continue
            if entry.get("useAlpha"):
                material["library-alpha-map"] = True
            if add_map(material, entry["channel"], path):
                linked.append(f'{material.name}/{entry["channel"]}: {entry["path"]}')
    return linked


def export_model(output, meshes, options):
    export_settings = {
        "export_format": "GLB", "export_apply": False, "export_yup": True,
        "export_lights": False, "export_cameras": False,
    }
    budget = options.get("splitMeshPolygons")
    if not budget:
        bpy.ops.export_scene.gltf(filepath=str(output), export_animations=True, **export_settings)
        return
    if bpy.data.actions or any(obj.type == "ARMATURE" for obj in bpy.context.scene.objects):
        raise ValueError("Static split export cannot retain this source's animation")
    groups, group, polygons = [], [], 0
    for obj in sorted(meshes, key=lambda node: node.name):
        count = len(obj.data.polygons)
        if group and polygons + count > budget:
            groups.append(group)
            group, polygons = [], 0
        group.append(obj)
        polygons += count
    if group:
        groups.append(group)
    folder = output.with_suffix(".parts")
    folder.mkdir(parents=True, exist_ok=True)
    for index, batch in enumerate(groups, start=1):
        piece = folder / f"part-{index:03d}.glb"
        if not piece.is_file():
            bpy.ops.object.select_all(action="DESELECT")
            for obj in batch:
                obj.select_set(True)
            bpy.ops.export_scene.gltf(filepath=str(piece), use_selection=True, export_animations=False, **export_settings)
        for obj in batch:
            if not obj.children:
                data = obj.data
                bpy.data.objects.remove(obj, do_unlink=True)
                if not data.users:
                    bpy.data.meshes.remove(data)
        gc.collect()


source, stage, output, report = (Path(value).resolve() for value in sys.argv[sys.argv.index("--") + 1:][:4])
settings = json.loads(sys.argv[sys.argv.index("--") + 5])
import_model(source, settings, stage)
linked, missing = restore_images(stage)
linked_maps = relink_maps(stage, settings.get("maps", []))
meshes = [item for item in bpy.context.scene.objects if item.type == "MESH"]
if not meshes:
    raise ValueError("Source imported without mesh geometry")
unit_scale = bpy.context.scene.unit_settings.scale_length
if source.suffix.lower() == ".blend" and unit_scale != 1.0:
    roots = [item for item in bpy.context.scene.objects if not item.parent]
    anchor = bpy.data.objects.new("Source unit scale", None)
    bpy.context.scene.collection.objects.link(anchor)
    anchor.scale = (unit_scale,) * 3
    for item in roots:
        item.parent = anchor
export_model(output, meshes, settings)
report.write_text(json.dumps({
    "source": source.name, "meshObjects": len(meshes), "declaredSceneUnitScale": unit_scale,
    "linkedImages": sorted(set(linked)), "unresolvedImages": sorted(set(missing)),
    "linkedMaterialMaps": linked_maps,
}, ensure_ascii=False, indent=2), encoding="utf-8")
