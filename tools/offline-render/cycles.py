"""Trusted local adapter for the canonical assembled Three scene. Never imports .blend or model scripts."""
import hashlib
import json
import math
import os
import platform
import sys
import time
from pathlib import Path

import bpy
from bpy_extras.object_utils import world_to_camera_view
from mathutils import Matrix, Vector

ADAPTER = "assembled-three-cycles-v1"
VERSION = "4.4.3"
BASIS = Matrix.Rotation(math.pi / 2, 4, "X")


def sha(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def matrix(values):
    # Three serializes column-major, mathutils consumes row-major.
    return Matrix([[values[col * 4 + row] for col in range(4)] for row in range(4)])


def point(values):
    return BASIS.to_3x3() @ Vector(values)


def srgb(value):
    return value / 12.92 if value <= .04045 else ((value + .055) / 1.055) ** 2.4


def color(hex_value):
    return tuple(srgb(int(hex_value[i:i + 2], 16) / 255) for i in (1, 3, 5))


class Nodes:
    def __init__(self, tree):
        self.nodes, self.links = tree.nodes, tree.links

    def node(self, kind):
        return self.nodes.new(kind)

    def assign(self, socket, value):
        if isinstance(value, (float, int, tuple, list)):
            socket.default_value = value
        else:
            self.links.new(value, socket)

    def math(self, op, a, b=0):
        node = self.node("ShaderNodeMath")
        node.operation = op
        self.assign(node.inputs[0], a)
        self.assign(node.inputs[1], b)
        return node.outputs[0]

    def combine(self, x, y, z=0):
        node = self.node("ShaderNodeCombineXYZ")
        for i, value in enumerate((x, y, z)):
            self.assign(node.inputs[i], value)
        return node.outputs[0]

    def separate(self, value):
        node = self.node("ShaderNodeSeparateXYZ")
        self.assign(node.inputs[0], value)
        return node.outputs

    def multiply_color(self, a, b):
        node = self.node("ShaderNodeMixRGB")
        node.blend_type = "MULTIPLY"
        node.inputs[0].default_value = 1
        self.assign(node.inputs[1], a)
        self.assign(node.inputs[2], b)
        return node.outputs[0]

    def mix_shader(self, factor, first, second):
        node = self.node("ShaderNodeMixShader")
        self.assign(node.inputs[0], factor)
        self.assign(node.inputs[1], first)
        self.assign(node.inputs[2], second)
        return node.outputs[0]


def texture_node(n, data, result):
    uv = n.node("ShaderNodeUVMap")
    uv.uv_map = "uv" if data["channel"] == 0 else "uv" + str(data["channel"])
    xy = n.separate(uv.outputs["UV"])
    m = data["matrix"]
    # Preserve offset/rotation/repeat in the actual assembled Texture matrix.
    x = n.math("ADD", n.math("ADD", n.math("MULTIPLY", xy[0], m[0]), n.math("MULTIPLY", xy[1], m[3])), m[6])
    y = n.math("ADD", n.math("ADD", n.math("MULTIPLY", xy[0], m[1]), n.math("MULTIPLY", xy[1], m[4])), m[7])
    def wrap(value, mode):
        if mode == 1000:  # RepeatWrapping
            return n.math("FRACT", value)
        if mode == 1002:  # MirroredRepeatWrapping
            return n.math("PINGPONG", value, 1)
        if mode == 1001:
            return n.math("MINIMUM", n.math("MAXIMUM", value, 0), 1)
        raise ValueError("Unsupported texture wrap mode")
    x, y = wrap(x, data["wrapS"]), wrap(y, data["wrapT"])
    # PNG and Blender have opposite row origins. GLTF textures use flipY=false.
    if not data["flipY"]:
        y = n.math("SUBTRACT", 1, y)
    tex = n.node("ShaderNodeTexImage")
    target = (result / data["png"]).resolve()
    if result not in target.parents:
        raise ValueError("Texture escapes result directory")
    image = bpy.data.images.load(str(target), check_existing=False)
    image.colorspace_settings.name = "sRGB" if data["colorSpace"] == "srgb" else "Non-Color"
    # Three samples unpremultiplied RGBA; alpha remains a separate input.
    image.alpha_mode = "STRAIGHT"
    tex.image = image
    tex.interpolation, tex.extension = "Linear", "EXTEND"
    n.assign(tex.inputs["Vector"], n.combine(x, y))
    return tex.outputs


def normal_map(n, sampled, scales):
    rgb = n.separate(sampled)
    # Three normalScale changes tangent X/Y only.
    x = n.math("ADD", n.math("MULTIPLY", n.math("SUBTRACT", rgb[0], .5), scales[0]), .5)
    y = n.math("ADD", n.math("MULTIPLY", n.math("SUBTRACT", rgb[1], .5), scales[1]), .5)
    node = n.node("ShaderNodeNormalMap")
    node.space = "TANGENT"
    n.assign(node.inputs["Color"], n.combine(x, y, rgb[2]))
    return node


def material(data, textures, result):
    mat = bpy.data.materials.new(data["name"] or data["id"])
    mat.use_nodes = True
    mat.node_tree.nodes.clear()
    n = Nodes(mat.node_tree)
    output = n.node("ShaderNodeOutputMaterial")
    maps = {key: texture_node(n, textures[tid], result) for key, tid in data["maps"].items()}
    base = (*data["color"], 1)
    alpha = data["opacity"]
    if "map" in maps:
        base = n.multiply_color(base, maps["map"]["Color"])
        alpha = n.math("MULTIPLY", alpha, maps["map"]["Alpha"])
    if data["vertexColors"]:
        vertex = n.node("ShaderNodeVertexColor")
        vertex.layer_name = "color"
        base = n.multiply_color(base, vertex.outputs["Color"])
        alpha = n.math("MULTIPLY", alpha, vertex.outputs["Alpha"])
    if "alphaMap" in maps:
        alpha = n.math("MULTIPLY", alpha, n.separate(maps["alphaMap"]["Color"])[1])
    if data["alphaTest"] > 0:
        # Three discards alpha < threshold; equality remains visible.
        mask = n.math("SUBTRACT", 1, n.math("LESS_THAN", alpha, data["alphaTest"]))
        alpha = n.math("MULTIPLY", alpha, mask) if data["transparent"] else mask
    elif not data["transparent"]:
        alpha = 1
    if data["type"] == "basic":
        shader = n.node("ShaderNodeEmission")
        n.assign(shader.inputs["Color"], base)
    else:
        shader = n.node("ShaderNodeBsdfPrincipled")
        n.assign(shader.inputs["Base Color"], base)
        roughness = math.sqrt(2 / (data["shininess"] + 2)) if data["type"] == "phong" else data["roughness"]
        metallic = data["metalness"]
        if "roughnessMap" in maps:
            roughness = n.math("MULTIPLY", roughness, n.separate(maps["roughnessMap"]["Color"])[1])
        if "metalnessMap" in maps:
            metallic = n.math("MULTIPLY", metallic, n.separate(maps["metalnessMap"]["Color"])[2])
        n.assign(shader.inputs["Roughness"], roughness)
        n.assign(shader.inputs["Metallic"], metallic)
        shader.inputs["IOR"].default_value = data["ior"]
        if data["type"] == "phong":
            shader.inputs["Specular IOR Level"].default_value = data["specular"] / .08
        emissive = (*data["emissive"], 1)
        if "emissiveMap" in maps:
            emissive = n.multiply_color(emissive, maps["emissiveMap"]["Color"])
        n.assign(shader.inputs["Emission Color"], emissive)
        shader.inputs["Emission Strength"].default_value = data["emissiveIntensity"]
        if "normalMap" in maps:
            nm = normal_map(n, maps["normalMap"]["Color"], data["normalScale"])
            nm.uv_map = "uv" if textures[data["maps"]["normalMap"]]["channel"] == 0 else "uv" + str(textures[data["maps"]["normalMap"]]["channel"])
            n.assign(shader.inputs["Normal"], nm.outputs["Normal"])
        elif "bumpMap" in maps:
            bump = n.node("ShaderNodeBump")
            bump.inputs["Distance"].default_value = abs(data["bumpScale"])
            bump.invert = data["bumpScale"] < 0
            n.assign(bump.inputs["Height"], n.separate(maps["bumpMap"]["Color"])[0])
            n.assign(shader.inputs["Normal"], bump.outputs["Normal"])
        coat = data["clearcoat"]
        coat_rough = data["clearcoatRoughness"]
        if "clearcoatMap" in maps:
            coat = n.math("MULTIPLY", coat, n.separate(maps["clearcoatMap"]["Color"])[0])
        if "clearcoatRoughnessMap" in maps:
            coat_rough = n.math("MULTIPLY", coat_rough, n.separate(maps["clearcoatRoughnessMap"]["Color"])[1])
        n.assign(shader.inputs["Coat Weight"], coat)
        n.assign(shader.inputs["Coat Roughness"], coat_rough)
        if "clearcoatNormalMap" in maps:
            nm = normal_map(n, maps["clearcoatNormalMap"]["Color"], data["clearcoatNormalScale"])
            channel = textures[data["maps"]["clearcoatNormalMap"]]["channel"]
            nm.uv_map = "uv" if channel == 0 else "uv" + str(channel)
            n.assign(shader.inputs["Coat Normal"], nm.outputs["Normal"])
    surface = shader.outputs[0]
    transparent = n.node("ShaderNodeBsdfTransparent").outputs[0]
    if alpha != 1:
        surface = n.mix_shader(alpha, transparent, surface)
    # Cycles doesn't enforce Eevee's material backface flag. Explicit camera/light-ray culling.
    if data["side"] != 2:
        geometry = n.node("ShaderNodeNewGeometry")
        back = geometry.outputs["Backfacing"]
        visible = n.math("SUBTRACT", 1, back) if data["side"] == 0 else back
        surface = n.mix_shader(visible, transparent, surface)
    n.assign(output.inputs["Surface"], surface)
    return mat


def assemble(snapshot, recipe, result):
    if bpy.app.version_string != VERSION or snapshot["adapter"] != ADAPTER or recipe["adapter"] != ADAPTER:
        raise ValueError("Renderer/adapter pin mismatch")
    scene = bpy.context.scene
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)
    scene.unit_settings.system = "METRIC"
    scene.unit_settings.scale_length = 1
    textures = {t["id"]: t for t in snapshot["textures"]}
    source_materials = {m["id"]: m for m in snapshot["materials"]}
    materials = {m["id"]: material(m, textures, result) for m in snapshot["materials"]}
    mesh_paths = {m["path"] for m in snapshot["meshes"]}
    hierarchy_objects = {}
    # Preserve the full assembled parent tree, not just flattened mesh transforms.
    for item in snapshot["hierarchy"]:
        if item["path"] not in mesh_paths:
            obj = bpy.data.objects.new(item["path"], None)
            scene.collection.objects.link(obj)
            hierarchy_objects[item["path"]] = obj
    mesh_receipts = []
    for item in snapshot["meshes"]:
        positions, indices = item["positions"], item["indices"]
        vertices = [positions[i:i + 3] for i in range(0, len(positions), 3)]
        faces = [indices[i:i + 3] for i in range(0, len(indices), 3)]
        mesh = bpy.data.meshes.new(item["path"])
        mesh.from_pydata(vertices, [], faces)
        mesh.update()
        for mid in item["materials"]:
            mesh.materials.append(materials[mid])
        for group in item["groups"]:
            for i in range(group["start"] // 3, (group["start"] + group["count"]) // 3):
                mesh.polygons[i].material_index = group["materialIndex"]
        for name, values in item["uvs"].items():
            layer = mesh.uv_layers.new(name=name)
            for loop in mesh.loops:
                layer.data[loop.index].uv = values[loop.vertex_index * 2:loop.vertex_index * 2 + 2]
        if item["colors"]:
            layer = mesh.color_attributes.new(name="color", type="FLOAT_COLOR", domain="CORNER")
            count = item["colorSize"]
            for loop in mesh.loops:
                rgba = item["colors"][loop.vertex_index * count:loop.vertex_index * count + count]
                layer.data[loop.index].color = tuple(rgba) if count == 4 else (*rgba, 1)
        for polygon in mesh.polygons:
            polygon.use_smooth = not source_materials[item["materials"][polygon.material_index]]["flatShading"]
        normals = item["normals"]
        mesh.normals_split_custom_set_from_vertices([normals[i:i + 3] for i in range(0, len(normals), 3)])
        obj = bpy.data.objects.new(item["name"] or item["path"], mesh)
        scene.collection.objects.link(obj)
        hierarchy_objects[item["path"]] = obj
        obj.matrix_world = BASIS @ matrix(item["matrixWorld"])
        obj.hide_render = not item["visible"]
        # World transform is baked only into the object's matrix, never vertex/topology edits.
        converted = [obj.matrix_world @ Vector(v) for v in vertices]
        bounds = {key: [fn(v[axis] for v in converted) for axis in range(3)] for key, fn in (("min", min), ("max", max))}
        mesh_receipts.append({
            "path": item["path"], "instanceId": item["instanceId"], "visible": item["visible"],
            "vertices": len(vertices), "triangles": len(faces),
            "matrixWorld": [obj.matrix_world[row][col] for col in range(4) for row in range(4)], "bounds": bounds,
        })
    for item in snapshot["hierarchy"]:
        obj = hierarchy_objects[item["path"]]
        if item["parent"]:
            obj.parent = hierarchy_objects[item["parent"]]
        obj.matrix_world = BASIS @ matrix(item["matrixWorld"])
        obj.hide_render = not item["visible"]
    accepted = snapshot["manifest"]["camera"]
    camera = bpy.data.cameras.new("Accepted fixed camera")
    obj = bpy.data.objects.new("Accepted fixed camera", camera)
    scene.collection.objects.link(obj)
    obj.matrix_world = BASIS @ matrix(snapshot["cameraMatrixWorld"])
    camera.clip_start, camera.clip_end = .01, 100000
    width = round(recipe["exportLongEdge"] * min(1, accepted["aspect"]))
    height = round(recipe["exportLongEdge"] * min(1, 1 / accepted["aspect"]))
    scene.render.resolution_x, scene.render.resolution_y = width, height
    scene.render.resolution_percentage = 100
    # Integer rounding must not alter the accepted projection aspect.
    pixel_ratio = accepted["aspect"] * height / width
    # Blender clamps each pixel-aspect component to >= 1, so normalize both.
    scene.render.pixel_aspect_x = max(1, pixel_ratio)
    scene.render.pixel_aspect_y = max(1, 1 / pixel_ratio)
    if accepted["type"] == "perspective":
        camera.type, camera.sensor_fit, camera.sensor_height = "PERSP", "VERTICAL", 36
        camera.lens = 18 / math.tan(math.radians(accepted["fov"]) / 2)
    else:
        camera.type, camera.sensor_fit = "ORTHO", "VERTICAL"
        camera.ortho_scale = accepted["orthoHeight"]
    scene.camera = obj
    camera_obj = obj
    lighting = snapshot["manifest"]["lighting"]
    sun = bpy.data.lights.new("Accepted sun", "SUN")
    sun.energy, sun.color, sun.angle = lighting["sunIntensity"], color("#fff5e6"), 0
    sun_obj = bpy.data.objects.new("Accepted sun", sun)
    scene.collection.objects.link(sun_obj)
    sun_obj.location = point(lighting["sunPosition"])
    direction = point(snapshot["sunTarget"]) - sun_obj.location
    if direction.length < 1e-8:
        raise ValueError("Sun position equals target; direction is undefined")
    sun_obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    world = bpy.data.worlds.new("Approved hemisphere approximation")
    scene.world, world.use_nodes = world, True
    world.node_tree.nodes.clear()
    n = Nodes(world.node_tree)
    coord = n.node("ShaderNodeTexCoord")
    z = n.separate(coord.outputs["Normal"])[2]
    # World Normal points into the scene; reverse to obtain the sampled sky direction.
    fraction = n.math("ADD", n.math("MULTIPLY", z, -.5), .5)
    mix = n.node("ShaderNodeMixRGB")
    n.assign(mix.inputs[0], fraction)
    mix.inputs[1].default_value, mix.inputs[2].default_value = (*color("#67665e"), 1), (*color("#f2f0e9"), 1)
    ambient = n.node("ShaderNodeBackground")
    n.assign(ambient.inputs["Color"], mix.outputs[0])
    ambient.inputs["Strength"].default_value = lighting["ambient"]
    background = n.node("ShaderNodeBackground")
    background.inputs["Color"].default_value = (*color(lighting["background"]), 1)
    rays = n.node("ShaderNodeLightPath")
    out = n.node("ShaderNodeOutputWorld")
    n.assign(out.inputs["Surface"], n.mix_shader(rays.outputs["Is Camera Ray"], ambient.outputs[0], background.outputs[0]))
    scene.render.engine = "CYCLES"
    scene.cycles.device = recipe["device"]
    scene.cycles.samples, scene.cycles.max_bounces = recipe["samples"], recipe["maxBounces"]
    scene.cycles.seed, scene.cycles.use_denoising = recipe["seed"], recipe["denoising"]
    scene.cycles.use_adaptive_sampling = False
    scene.cycles.use_animated_seed = False
    scene.render.threads_mode, scene.render.threads = "FIXED", 2
    # Pin all subordinate bounce/clamp settings instead of relying on user preferences.
    scene.cycles.diffuse_bounces = 4
    scene.cycles.glossy_bounces = 4
    scene.cycles.transmission_bounces = 8
    scene.cycles.transparent_max_bounces = 8
    scene.cycles.volume_bounces = 0
    scene.cycles.sample_clamp_direct = 0
    scene.cycles.sample_clamp_indirect = 0
    scene.view_settings.view_transform = recipe["viewTransform"]
    scene.view_settings.look, scene.view_settings.gamma = recipe["look"], recipe["gamma"]
    scene.view_settings.exposure = math.log2(lighting["exposure"])
    bpy.context.view_layer.update()
    probes = []
    for item in snapshot["meshes"]:
        world = matrix(item["matrixWorld"])
        count = len(item["positions"]) // 3
        for index in sorted({0, count // 2, count - 1}):
            p = world @ Vector(item["positions"][index * 3:index * 3 + 3])
            projected = world_to_camera_view(scene, camera_obj, point(p))
            probes.append({"path": item["path"], "vertex": index, "uv": list(projected)})
    frame = camera.view_frame(scene=scene)
    return scene, {
        "meshes": mesh_receipts,
        "materials": [{"id": mid, "nodes": [node.bl_idname for node in mat.node_tree.nodes],
                       "images": [{"colorSpace": node.image.colorspace_settings.name, "interpolation": node.interpolation}
                                  for node in mat.node_tree.nodes if node.bl_idname == "ShaderNodeTexImage"],
                       "principled": [{"name": socket.name, "linked": socket.is_linked,
                                       "value": list(socket.default_value) if hasattr(socket.default_value, "__len__") else socket.default_value}
                                      for node in mat.node_tree.nodes if node.bl_idname == "ShaderNodeBsdfPrincipled"
                                      for socket in node.inputs if socket.name in ("Base Color", "Roughness", "Metallic", "IOR", "Emission Strength", "Coat Weight", "Coat Roughness", "Normal", "Coat Normal")]}
                      for mid, mat in materials.items()],
        "hierarchy": [{"path": item["path"], "parent": item["parent"],
                       "matrixWorld": [hierarchy_objects[item["path"]].matrix_world[row][col] for col in range(4) for row in range(4)]}
                      for item in snapshot["hierarchy"]],
        "cameraMatrixWorld": [camera_obj.matrix_world[row][col] for col in range(4) for row in range(4)],
        "camera": {"type": camera.type, "lens": camera.lens, "orthoScale": camera.ortho_scale,
                   "clipStart": camera.clip_start, "clipEnd": camera.clip_end, "sensorFit": camera.sensor_fit,
                   "viewFrame": [list(v) for v in frame]},
        "projectionProbes": probes,
        "outputSize": [width, height], "pixelAspect": [scene.render.pixel_aspect_x, scene.render.pixel_aspect_y],
        "measurements": [{"label": m["label"], "start": list(point(m["start"])), "end": list(point(m["end"])),
                          "distance": (point(m["end"]) - point(m["start"])).length} for m in snapshot["manifest"]["measurements"]],
    }


def main():
    result = Path(sys.argv[sys.argv.index("--") + 1]).resolve()
    snapshot = json.loads((result / "snapshot.json").read_text())
    recipe = json.loads((result / "recipe.json").read_text())
    if "--verify-only" not in sys.argv and any((result / name).exists() for name in ("final.png", "assembled.blend", "receipt.json")):
        raise ValueError("Existing local result cannot be overwritten; create a new attempt directory")
    scene, receipt = assemble(snapshot, recipe, result)
    if "--verify-only" in sys.argv:
        receipt["status"] = "assembly-verification-only; not a rendered final"
        (result / "verification.json").write_text(json.dumps(receipt, indent=2))
        print("Local basis, camera, geometry and material assembly verified")
        return
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    scene.render.image_settings.color_depth = "8"
    scene.render.filepath = str(result / "final.png")
    scene.render.film_transparent = False
    started = time.monotonic()
    bpy.ops.wm.save_as_mainfile(filepath=str(result / "assembled.blend"))
    bpy.ops.render.render(write_still=True)
    receipt.update({
        "version": 1, "adapter": ADAPTER, "blenderVersion": bpy.app.version_string,
        "blenderBuildHash": bpy.app.build_hash.decode(), "snapshotDigest": sha(result / "snapshot.json"),
        "recipeDigest": sha(result / "recipe.json"), "outputDigest": sha(result / "final.png"),
        "blendDigest": sha(result / "assembled.blend"), "renderSeconds": time.monotonic() - started,
        "hardware": {"machine": platform.machine(), "processor": platform.processor(), "platform": platform.platform(), "cpuCount": os.cpu_count(), "threads": 2},
        "settings": {"device": "CPU", "samples": scene.cycles.samples, "seed": scene.cycles.seed,
                     "maxBounces": scene.cycles.max_bounces, "denoising": scene.cycles.use_denoising,
                     "adaptiveSampling": False, "diffuseBounces": 4, "glossyBounces": 4,
                     "transmissionBounces": 8, "transparentBounces": 8, "volumeBounces": 0,
                     "viewTransform": scene.view_settings.view_transform, "look": scene.view_settings.look,
                     "exposureStops": scene.view_settings.exposure, "gamma": scene.view_settings.gamma},
        "provenance": "Local-only receipt, not remotely attested or automatically published.",
    })
    (result / "receipt.json").write_text(json.dumps(receipt, indent=2))
    print("Local scene-preserving render completed")


if __name__ == "__main__":
    main()
