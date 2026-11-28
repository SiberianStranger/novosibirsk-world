"""Inspect the selected 28 November asset downloads without extracting archives."""

import argparse
from collections import Counter
import csv
from hashlib import file_digest
import json
from pathlib import Path
import re
import struct
import subprocess
from zipfile import ZipFile


FAMILIES = {
    "fir": ("fir_tree.glb|fir+tree.7z", "Textured static conifer; foliage and trunk masks", "Converted GLB in local research; alternate editable formats"),
    "pine": ("pines.rar", "Conifer meshes in five interchange/editor formats, Blender backup, seven preview renders and bark/leaf maps", "Inspect leaf map; large meshes deferred"),
    "calocedrus": ("CL04_CalocedrusDecurrens_FBX.zip|CL04_CalocedrusDecurrens_OBJ.zip", "Six tree variants with common maps; FBX also includes A/M/Y × LOD0–2", "Summer mask and color baked locally from FBX archive; species check before placement"),
    "euonymus": ("SH06_EuonymusEuropaea.zip|SH06_EuonymusEuropaea_OBJ.zip", "Six shrubs, shared seasonal leaf/flower and bark maps; FBX also includes SH06_M", "Summer leaf cutout baked locally from FBX archive; geometry deferred"),
    "top-cotton": ("Top+13.fbx|tex.rar", "Garment mesh and likely cotton jersey/stitch maps", "Potential clothing reference; mesh/map pairing unconfirmed"),
    "egg": ("Egg_FBX.fbx", "Egg prop mesh", "Candidate for interior props; deferred"),
    "hair": ("Hair_AAA.fbx|Hair_AAA.mb|Textures_Hair_1k(1).zip", "Hair cards in interchange/editor formats; color, depth, ID, normals, opacity and roots", "Color and opacity baked locally; rig/attachment deferred"),
    "clothing-set": ("cgtrader_optimized_Free_Set_03__corona.fbx|uploads_files_4516156_Textures.rar|uploads_files_4516156_Format_03.rar|uploads_files_4516156_Format_01.rar", "Clothes mesh variants and Corona materials; archive info.txt describes 12 parts, 328,479 polygons", "Reference for clothing; rig, materials and silhouette need separate review"),
    "t-shirts": ("t+shirts.fbx|t+shirts.obj", "Two interchange variants; OBJ material references checked", "Reference for clothing; rig unverified"),
    "pallet": ("pallet(1).blend|pallet.fbx|Pallet+textures.zip", "Small prop mesh; clean/mid/high diffuse and roughness plus normal/metallic", "Potential yard prop"),
    "can": ("Canmodel_file.zip", "Maya, FBX and OBJ with MTL, renders and UV/wireframe images", "Candidate for litter/props; renders are reference"),
    "brick": ("brick_hp.fbx|brick_lp.fbx|Texrure_Standart_PBR.zip", "High/low brick geometry and diffuse/AO/metal/OpenGL normal/roughness", "Prop UV base color baked locally; geometry deferred"),
    "dandelion": ("dandyloin.blend", "Editable model; maps and rig not verified", "Check for ground-cover cards when editor work is scheduled"),
    "concrete-canopy": ("Texture.rar|Mesh.rar", "Single concrete canopy FBX and diffuse TGA", "Potential canopy or public-utility prop"),
    "top-clo": ("Top.fbx|Top.glb", "Garment in two formats; GLB from CLO with embedded maps and no skin or clips", "Reference for clothing and material baking"),
    "clothes-collection": ("Free+fbx.rar|Free+obj.rar", "Garment collection interchange variants; FBX archive supplies fabric, stitching and fittings maps", "Reference for clothing; topology/rig review deferred"),
    "rubble": ("rubbles_2.fbx|rubbles_2.obj|textures.rar", "Two mesh variants and block/rubble albedo, alpha, AO, height, normals and sh maps", "Potential yard/roadside rubble props"),
    "moss": ("moss_texture.zip", "Base color, AO, fuzz, height, normal and roughness maps", "Local 8-bit ground base-color preview baked"),
    "antenna": ("FBX.rar", "Antenna FBX, five material maps, render and technical text", "Potential rooftop utility prop; render is reference"),
    "horse": ("Horse_basemesh.fbx|OcclusionHorse_026A-AO_u0_v0.tif|Horse_023.OBJ|OcclusionHorse_026A-AO_u0_v0 (1).tif", "Horse base meshes and two byte-identical AO maps; FBX has no skin deformer or animation curves", "Animal study; rig creation and map use deferred"),
    "field": ("Field(free)+fbx.zip|Field+Textures.zip", "Field FBX, grass variants, debris, leaves, mushrooms, basalt/granite and 8K ground maps", "Grass and basalt A base colors baked locally; 8K maps deferred"),
    "pyrrosia": ("New_Plant_High_detail_Pyrrosia_Lingua02+Material+Library.rar|New_Plant_High_detail_Pyrrosia_Lingua02+map.rar|New_Plant_High_detail_Pyrrosia_Lingua02+standard+max.rar", "3ds Max scene, four material presets and opacity/color/other maps", "Potential indoor plant texture; tropical species unsuitable for outdoor P1"),
    "stone": ("stone_02.fbx", "Stone FBX, large source; topology and maps unverified", "Possible rock material or silhouette reference"),
    "male-head": ("Untitled_defaultMat_color.tga.zip|Untitled.Obj", "Male head from listing; OBJ, color TGA and macOS extra metadata", "Character reference; head mesh/UV and rig suitability deferred"),
}


MARKETPLACE = {
    "fir": (919434, "XT3D", "various/various-models/lowp-51a59fb9-3abb-4c3c-8d5d-9314d6f60c92"),
    "pine": (2337048, "GrafRakar", "plant/other/game-ready-low-poly-pine-tree-collection"),
    "calocedrus": (3163284, "xfrog", "free/plant/conifer/2021-pbr-incense-cedar-collection-calocedrus-decurrens"),
    "euonymus": (3285578, "xfrog", "free/plant/bush/2021-pbr-european-spindle-tree-collection-euonymus-europaea"),
    "top-cotton": (2488279, "swatishrsingh", "free/character/clothing/3-d-men-t-shirt"),
    "egg": (2059245, "", ""),
    "hair": (6925084, "viknis2023", "free/character/woman/hair-for-aaa-games"),
    "clothing-set": (6102181, "mellatkhahm47", "free/character/clothing/free-mannequin-set-02"),
    "t-shirts": (605564, "edgsalmar", "free/character/clothing/male-female-tshirt-f62160084785eed48c32973dd0aeb084"),
    "pallet": (2535670, "otto-m", "free/industrial/tool/wooden-pallet-low-poly-8d761873-ab03-459b-bbc0-b53d122cccfa"),
    "can": (4115517, "artomi", "free/food/miscellaneous/aluminum-can-330ml-free-3d-model-free-3d-model"),
    "brick": (7141559, "realscanlabs", "free/industrial/other/photogrammetry-old-brick-game-ready-low-poly"),
    "dandelion": (2536457, "", ""),
    "concrete-canopy": (274330, "MB-Studio", "exterior/industrial-exterior/concrete-canopy"),
    "top-clo": (5600042, "DDL3d", "free/character/clothing/basic-top-tank-3d-model"),
    "clothes-collection": (3301867, "edwm", "free/character/clothing/female-outfit-49b08faf-66d2-49d6-a3d3-ab89fc2602b9"),
    "rubble": (2775468, "", ""),
    "moss": (2276196, "CG-Tao", "free/exterior/landscape/tileable-pbr-moss-texture"),
    "antenna": (3484568, "ProjectModel3D", "free/exterior/house/antenna-version001"),
    "horse": (5401075, "sidahearne", "free/animal/mammal/horse-basemesh-3baa7740-907a-48da-b36d-2d4f49a72257"),
    "field": (5042741, "CGYaroslav", "free/exterior/landmark/field-1dfc44ae-ebfb-46bc-81eb-be83477c44c6"),
    "pyrrosia": (3837211, "", "free/plant/bush/new-plant-high-detail-pyrrosia-lingua02"),
    "stone": (4987456, "simonredel", "free/scanned/various/stone-model-02-8k"),
    "male-head": (5600288, "hogok", "free/character/man/male-head-realistic-perfect-head-1aa54e1d-7edc-4321-a3a3-85d1cb73510d"),
}


def provenance(family):
    number, credit, slug = MARKETPLACE[family]
    if not slug:
        return f"owner-confirmed (research); CGTrader #{number}, listing license unverified"
    is_free = slug.startswith("free/")
    section = "free-3d-models" if is_free else "3d-models"
    url = f"https://www.cgtrader.com/{section}/{slug.removeprefix('free/')}"
    if not credit:
        return f"owner-confirmed (research); CGTrader #{number}, listing license unverified; {url}"
    license_name = "Royalty Free (no AI)" if is_free else "Royalty Free"
    return f"CGTrader #{number}, {credit}, {license_name}; {url}"


def archive_entries(path, seven_zip):
    if path.suffix.lower() == ".zip":
        with ZipFile(path) as archive:
            return "ZIP", [(item.filename, f"{item.CRC:08X}") for item in archive.infolist() if not item.is_dir() and not item.filename.startswith("__MACOSX/")]
    report = subprocess.check_output([seven_zip, "l", "-slt", "-sccUTF-8", "--", str(path)], encoding="utf-8")
    header, body = report.split("----------\n", 1)
    archive_type = re.search(r"^Type = (.+)$", header, re.M).group(1)
    entries = []
    for block in body.split("\n\n"):
        fields = dict(line.split(" = ", 1) for line in block.splitlines() if " = " in line)
        if fields.get("Folder") == "+" or fields.get("Attributes", "").startswith("D"):
            continue
        if "Path" in fields and fields.get("CRC"):
            entries.append((fields["Path"], fields.get("CRC", "")))
    return archive_type, entries


def fbx_objects(stream, version, size):
    counts = Counter()
    layout = struct.Struct("<QQQB" if version >= 7500 else "<IIIB")

    def record():
        end, count, length, name_len = layout.unpack(stream.read(layout.size))
        name = stream.read(name_len).decode("ascii", errors="replace")
        if end and not stream.tell() <= end <= size:
            raise ValueError("Invalid FBX node offset")
        return end, count, length, name

    def model_type(count):
        values = []
        for _ in range(min(count, 3)):
            kind = stream.read(1)
            if kind == b"L":
                stream.seek(8, 1)
            elif kind == b"S":
                length = struct.unpack("<I", stream.read(4))[0]
                if length > 4096:
                    break
                values.append(stream.read(length).decode("ascii", errors="replace"))
            else:
                break
        return values[1] if len(values) == 2 else ""

    stream.seek(27)
    while stream.tell() + layout.size < size:
        end, _, length, name = record()
        if not end:
            break
        if name == "Objects":
            stream.seek(length, 1)
            while stream.tell() + layout.size <= end:
                child_end, count, _, child = record()
                if not child_end:
                    break
                subtype = model_type(count) if child in {"Geometry", "Model", "Deformer"} else ""
                counts[(child, subtype)] += 1
                stream.seek(child_end)
            break
        stream.seek(end)
    return ", ".join(f"{count} {kind}{' (' + subtype + ')' if subtype else ''}"
                     for (kind, subtype), count in sorted(counts.items())) or "No Objects record"


def inspect(path, seven_zip):
    extension = path.suffix.lower()
    if extension in {".zip", ".7z", ".rar"}:
        container, entries = archive_entries(path, seven_zip)
        count = Counter(Path(item).suffix.lower() for item, _ in entries)
        details = ", ".join(f"{count[ext]} {ext}" for ext in sorted(count))
        notes = " | ".join(item.replace("\\", "/") for item, _ in entries if item.lower().endswith(".txt"))
        return container, details, notes
    with path.open("rb") as stream:
        header = stream.read(32)
        if header.startswith(b"glTF"):
            stream.seek(12)
            length, chunk = struct.unpack("<II", stream.read(8))
            assert chunk == 0x4E4F534A
            info = json.loads(stream.read(length))
            count = sum(info["accessors"][primitive["indices"]]["count"] // 3
                        for mesh in info["meshes"] for primitive in mesh["primitives"]
                        if primitive.get("mode", 4) == 4 and "indices" in primitive)
            return ("glTF 2.0 binary", f"{len(info['meshes'])} meshes; {count} indexed triangles; "
                    f"{len(info.get('images', []))} images; {len(info.get('skins', []))} skins; "
                    f"{len(info.get('animations', []))} animations", "")
        if header.startswith(b"Kaydara FBX Binary"):
            version = struct.unpack_from("<I", header, 23)[0]
            return f"FBX binary {version}", fbx_objects(stream, version, path.stat().st_size), ""
        if header.startswith(b"BLENDER"):
            return "Blender binary", "Editor scene", ""
        if header.startswith((b"FOR4", b"FOR8")) and b"Maya" in header:
            return "Maya binary IFF", "Editor scene", ""
        if header[:4] in {b"II*\0", b"MM\0*"}:
            return "TIFF", "Ambient occlusion map", ""
        if extension == ".obj":
            stream.seek(0)
            counts = Counter()
            materials = []
            for line in stream:
                key, _, value = line.partition(b" ")
                if key in (b"v", b"vt", b"vn", b"f"):
                    counts[key] += 1
                if key == b"mtllib":
                    materials.append(Path(value.decode("utf-8", errors="replace").strip().replace("\\", "/")).name)
            if counts[b"v"] and counts[b"f"]:
                return "Wavefront OBJ", f"{counts[b'v']} vertices; {counts[b'f']} faces; {counts[b'vt']} UVs; MTL {', '.join(materials) or 'unspecified'}", ""
    return f"{extension.lstrip('.')} (unidentified signature)", header.hex(), ""


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--seven-zip", default="7z")
    args = parser.parse_args()
    with args.output.open("w", newline="", encoding="utf-8") as output:
        rows = csv.writer(output, delimiter="\t", lineterminator="\n")
        rows.writerow(("family", "file", "bytes", "sha256", "format", "contents", "variants_and_use", "status", "rights", "notes"))
        for family, (files, use, status) in FAMILIES.items():
            for filename in files.split("|"):
                path = args.source / filename
                container, contents, notes = inspect(path, args.seven_zip)
                with path.open("rb") as stream:
                    sha256 = file_digest(stream, "sha256").hexdigest()
                rights = provenance(family)
                if family == "field" and filename == "Field+Textures.zip":
                    rights += "; brown_mud_dry candidate https://polyhaven.com/a/brown_mud_dry (CC0)"
                rows.writerow((family, filename, path.stat().st_size, sha256, container, contents, use, status, rights, notes))


if __name__ == "__main__":
    main()
