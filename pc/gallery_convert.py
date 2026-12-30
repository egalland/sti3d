"""Convert one print plate to a self-contained, deterministic gallery package.

Run in a dedicated subprocess. No printer connection, file extraction, remote
resource lookup or source metadata in the result.
"""
from __future__ import annotations

import io
import json
from pathlib import Path
import re
import struct
import sys
import zipfile

if __name__ == "__main__":
    # -I excludes the source directory. Use only the installed sibling modules
    # and their private dependency directory, never the project or current path.
    home = Path(__file__).resolve().parent
    sys.path[:0] = [str(home), str(home / "deps")]

import fast_simplification
import numpy as np

if __package__:
    from . import gallery_mesh as mesh
else:
    import gallery_mesh as mesh

MAX_TRIANGLES = 150_000
MAX_GLB = 16 * 1024**2
MAX_ZIP = 32 * 1024**2


def _check(ok):
    if not ok:
        raise ValueError("Géométrie de galerie non exploitable")


def _json(obj):
    return json.dumps(obj, separators=(",", ":"), allow_nan=False).encode("utf-8")


def _linear(color):
    values = np.array(list(bytes.fromhex(color[1:])), dtype=np.float64) / 255.
    return np.where(values <= .04045, values/12.92, ((values+.055)/1.055)**2.4).tolist()


def _glb(parts):
    """3MF is Z-up in mm. glTF is right-handed Y-up in metres."""
    data = bytearray()
    primitives = []
    doc = dict(asset={"version":"2.0"}, scene=0, scenes=[{"nodes":[0]}],
               nodes=[{"mesh":0}], meshes=[{"primitives":primitives}],
               accessors=[], bufferViews=[])
    materials = {}

    def accessor(values, kind, component):
        index = len(doc["accessors"])
        entry = dict(bufferView=index, componentType=component, count=len(values), type=kind)
        if kind == "VEC3":
            entry.update(min=values.min(axis=0).tolist(), max=values.max(axis=0).tolist())
        doc["accessors"].append(entry)
        doc["bufferViews"].append(dict(buffer=0,byteOffset=len(data),byteLength=values.nbytes))
        _check(len(data)+values.nbytes <= MAX_GLB)
        data.extend(values.tobytes())
        data.extend(bytes(-len(data)%4))
        return index

    for vertices, faces, color in parts:
        positions = (vertices[:, [0,2,1]] * [.001,.001,-.001]).astype("<f4")
        # The maximum value of an index type is reserved by glTF.
        small = len(vertices) < 65536
        indices = faces.ravel().astype("<u2" if small else "<u4")
        entry = dict(attributes={"POSITION":accessor(positions,"VEC3",5126)},
                     indices=accessor(indices,"SCALAR",5123 if small else 5125))
        if color:
            if color not in materials:
                materials[color] = len(materials)
                pbr = dict(baseColorFactor=[*_linear(color),1],metallicFactor=0,roughnessFactor=.65)
                doc.setdefault("materials",[]).append(dict(pbrMetallicRoughness=pbr))
            entry["material"] = materials[color]
        primitives.append(entry)
    doc["buffers"] = [{"byteLength":len(data)}]
    header = _json(doc)
    header += b" " * (-len(header)%4)
    size = 28+len(header)+len(data)
    _check(size <= MAX_GLB)
    return (struct.pack("<4sIII4s",b"glTF",2,size,len(header),b"JSON") + header +
            struct.pack("<I4s",len(data),b"BIN\0") + data)


def _validate(objects):
    _check(1 <= len(objects) <= mesh.MAX_OBJECTS)
    parts = faces = vertices = 0
    for _, _, group in objects:
        _check(group)
        mins, maxes = [], []
        for v,f,c in group:
            parts += 1
            faces += len(f)
            vertices += len(v)
            _check(parts <= mesh.MAX_PARTS and faces <= mesh.MAX_FACES and vertices <= mesh.MAX_VERTICES)
            _check(v.ndim == f.ndim == 2 and v.shape[1] == f.shape[1] == 3 and len(v)>=3 and len(f)>0)
            _check(v.dtype.kind in "fiu" and f.dtype.kind in "iu" and np.isfinite(v).all())
            _check(f.min()>=0 and f.max()<len(v))
            _check(not c or re.fullmatch(r"#[a-fA-F0-9]{6}", c))
            mins.append(v.min(axis=0))
            maxes.append(v.max(axis=0))
        low, high = np.min(mins,axis=0), np.max(maxes,axis=0)
        _check(low.min()>=-100_000 and high.max()<=100_000)
        _check(np.all(high-low>.001) and np.all(high-low<420))


def _budgets(objects):
    """Keep the original small-detail allowance and cap the whole plate."""
    sizes = [len(f) for _,_,group in objects for _,f,_ in group]
    if sum(sizes)<=min(50000,MAX_TRIANGLES):
        return iter(sizes)
    limit = max(2200, int(17200/(len(objects)**.75)))
    desired = []
    for _, _, group in objects:
        triangles = sum(len(f) for _,f,_ in group)
        desired.extend(min(len(f),max(700,round(limit*len(f)/triangles))) for _,f,_ in group)
    total = sum(desired)
    if total > MAX_TRIANGLES:
        # Reserve a few triangles for tiny colour patches before rescaling.
        minimum = [min(12,n) for n in desired]
        base = sum(minimum)
        desired = [lower + (n-lower)*(MAX_TRIANGLES-base)//(total-base)
                   for lower,n in zip(minimum,desired)]
    return iter(desired)


def _optimize(v,f,target):
    v,f = mesh._compact(v,f)
    if len(f)>target:
        original = v,f
        low, high = v.min(axis=0), v.max(axis=0)
        # The simplifier uses a native workspace. Pass private contiguous arrays.
        v,f = fast_simplification.simplify(np.array(v,dtype=np.float64,order="C"),
                                          np.array(f,dtype=np.int32,order="C"),
                                          target_count=target,agg=5)
        _check(len(f)>0 and len(v)>0 and np.isfinite(v).all() and f.min()>=0 and f.max()<len(v))
        v = np.clip(v,low,high)
        span = np.ptp(v,axis=0)
        # A flat painted patch can vanish entirely when a disconnected curved
        # component consumes the triangle budget. Never stretch what survived.
        loss = np.maximum(high-v.max(axis=0),v.min(axis=0)-low)
        if np.any(loss>np.minimum(1.,(high-low)*.02+1e-6)) or np.any((span<=1e-8)&(high-low>1e-8)):
            return original
        v = (v-v.min(axis=0))*(high-low)/np.maximum(span,1e-8)+low
    # Strip unused points, including unrelated points in imported colour groups.
    used, remap = np.unique(f.ravel(), return_inverse=True)
    return v[used], remap.reshape(-1,3)


def _add(z, name, data, method):
    info = zipfile.ZipInfo(name, date_time=(1980,1,1,0,0,0))
    info.create_system = 0
    info.external_attr = 0x20
    z.writestr(info, data, compress_type=method, compresslevel=5 if method else None)


def convert(path, plate=1, sliced=False, *, sliced_palette=None):
    """Return a ZIP in memory or raise if a safe and complete result is unavailable."""
    _check(type(sliced) is bool)
    if sliced:
        if __package__:
            from . import gallery_paths
        else:
            import gallery_paths
        path = mesh.check_input(path,plate)
        _check(path.suffix.casefold() in {".3mf",".gcode"})
        objects = gallery_paths.load_objects(path,plate)
    else:
        objects = mesh.load_objects(path,plate,sliced_palette=sliced_palette)
    _validate(objects)
    targets = _budgets(objects)
    names = [f"{i+1}.glb" for i in range(len(objects))]
    result = io.BytesIO()
    count = 0
    with zipfile.ZipFile(result,"w",allowZip64=False) as archive:
        # Stored first so the receiving service can validate this small manifest
        # without inflating any portion of the package.
        manifest = {"version":1,"pieces":names,"source":"paths" if sliced else "project"}
        _add(archive,"index.json",_json(manifest),zipfile.ZIP_STORED)
        for name,(_,_,parts) in zip(names,objects):
            output = []
            for v,f,c in parts:
                v,f = _optimize(v,f,next(targets))
                count += len(f)
                _check(count<=MAX_TRIANGLES)
                output.append((v,f,c))
            _add(archive,name,_glb(output),zipfile.ZIP_DEFLATED)
            _check(result.tell()<=MAX_ZIP)
    _check(result.tell()<=MAX_ZIP)
    return result.getvalue()


def main(argv):
    if len(argv) not in (4,5) or argv[2] not in ("project","paths") or not re.fullmatch(r"[1-9]\d{0,2}",argv[1]):
        return 2
    try:
        data = convert(argv[0],int(argv[1]),argv[2]=="paths",sliced_palette=argv[4] if len(argv)==5 else None)
        with Path(argv[3]).open("xb") as out:
            out.write(data)
        return 0
    except Exception:
        # No local path, job name, XML fragment or other user data in relay logs.
        print("Conversion du plateau indisponible.", file=sys.stderr)
        return 1


if __name__=="__main__":
    raise SystemExit(main(sys.argv[1:]))
