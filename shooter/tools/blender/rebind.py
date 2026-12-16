"""
Bind a rigged character to its unposed mesh (spec 0029). The rig scripts author their clips over a held pose (the
SMG grip, fists up, a pedestrian's hang) and apply that pose as the rest. Skinning the mesh from that already-bent
shape means every other pose bends the arms a second time, from the mesh's own pose into the held one and back out,
and linear skinning crushes them doing it. So:

    shift = rebind.bake_rest(body, rig)       # in place of modifier_apply + armature_apply (posed rig, object mode)
    ... clips, export with export_attributes=True ...
    rebind.rebind_unposed(out_path, shift)    # after export

The exported nodes and clips stay over the held rest. Only the mesh is put back to its unposed shape (kept as the
_APOS/_ANRM attributes), and each joint's inverse bind matrix is moved to the bones the mesh was bound in.
Blender's own glTF import rebuilds its bind and won't show the difference; check in the game.
"""

import json
import struct

import bpy
import numpy as np

C = np.array([[1, 0, 0, 0], [0, 0, 1, 0], [0, -1, 0, 0], [0, 0, 0, 1]], float)  # Blender -> glTF axes


def bake_rest(body, rig):
    """Apply the rig's current pose as the rest (mesh and bones), keeping what's needed to undo it in the file."""
    co = np.array([v.co[:] for v in body.data.vertices], np.float32)
    no = np.array([v.normal[:] for v in body.data.vertices], np.float32)
    bound = {b.name: b.matrix_local.copy() for b in rig.data.bones}
    with bpy.context.temp_override(object=body, active_object=body):
        bpy.ops.object.modifier_apply(modifier="Armature")
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode="POSE")
    bpy.ops.pose.select_all(action="SELECT")
    bpy.ops.pose.armature_apply(selected=False)
    bpy.ops.object.mode_set(mode="OBJECT")
    mod = body.modifiers.new("Armature", "ARMATURE")
    mod.object = rig
    for name, arr in (("_APOS", co), ("_ANRM", no)):
        att = body.data.attributes.new(name, "FLOAT_VECTOR", "POINT")
        att.data.foreach_set("vector", arr.ravel())
    return {b.name: np.array(b.matrix_local @ bound[b.name].inverted()) for b in rig.data.bones}  # unposed -> held


def rebind_unposed(path, shift):
    with open(path, "rb") as f:
        data = f.read()
    jlen = struct.unpack_from("<I", data, 12)[0]
    gl = json.loads(data[20:20 + jlen])
    blen = struct.unpack_from("<I", data, 20 + jlen)[0]
    binary = bytearray(data[28 + jlen:28 + jlen + blen])

    def view(acc_i, comps):
        acc = gl["accessors"][acc_i]
        bv = gl["bufferViews"][acc["bufferView"]]
        off = bv.get("byteOffset", 0) + acc.get("byteOffset", 0)
        n = acc["count"] * comps
        return np.frombuffer(binary, np.float32, n, off).reshape(acc["count"], comps).copy(), off, acc

    def put(off, arr):
        b = arr.astype(np.float32).tobytes()
        binary[off:off + len(b)] = b

    done = 0
    for m in gl["meshes"]:
        for prim in m["primitives"]:
            at = prim["attributes"]
            if "_APOS" not in at:
                continue
            _, poff, pacc = view(at["POSITION"], 3)
            _, noff, _ = view(at["NORMAL"], 3)
            p = view(at["_APOS"], 3)[0] @ C[:3, :3].T  # custom attributes come out in Blender axes
            n = view(at["_ANRM"], 3)[0] @ C[:3, :3].T
            n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-8)
            put(poff, p)
            put(noff, n)
            pacc["min"], pacc["max"] = p.min(0).tolist(), p.max(0).tolist()
            del at["_APOS"], at["_ANRM"]
            done += 1
    for skin in gl.get("skins", []):
        ibm, ioff, _ = view(skin["inverseBindMatrices"], 16)
        for k, j in enumerate(skin["joints"]):
            s = shift.get(gl["nodes"][j]["name"])
            if s is not None:
                ibm[k] = (ibm[k].reshape(4, 4).T @ (C @ s @ np.linalg.inv(C))).T.ravel()  # column-major
        put(ioff, ibm)
    js = json.dumps(gl, separators=(",", ":")).encode()
    js += b" " * (-len(js) % 4)
    with open(path, "wb") as f:
        f.write(struct.pack("<III", 0x46546C67, 2, 28 + len(js) + len(binary)))
        f.write(struct.pack("<II", len(js), 0x4E4F534A) + js)
        f.write(struct.pack("<II", len(binary), 0x004E4942) + bytes(binary))
    print(f"REBOUND {done} primitive(s) to the unposed mesh")
