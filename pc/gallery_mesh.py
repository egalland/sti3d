"""Read an editable 3MF plate or a millimetre STL without modifying the source.

load_parts(path, plate=1) -> [(vertices_mm, triangle_indices, "#RRGGBB" | None), ...].
load_objects(path, plate=1) -> [(object_id, instance_id, list_of_parts), ...].
Z is up. Preserve the global build coordinates, transforms and instance spacing.
An unavailable plate or a sliced file without a mesh returns an empty list.
"""
from __future__ import annotations

from collections import Counter
from pathlib import Path
from urllib.parse import unquote
from zipfile import ZipFile, ZIP_STORED, ZIP_DEFLATED
import json
import posixpath
import re
import struct

import numpy as np
from lxml import etree as ET

_UNITS = {"micron": .001, "millimeter": 1., "centimeter": 10., "meter": 1000.,
          "inch": 25.4, "foot": 304.8}
_BLOCK = re.compile(rb'<((?:[\w.-]+:)?(?:vertices|triangles))\b[^>]*>')
_PAINT = re.compile(rb'\s+paint_color="([0-9a-fA-F]*)"')
_FACETS = re.compile(rb'<triangle\b[^>]*>')
_COLOUR = re.compile(r'#([a-fA-F0-9]{6})(?:[a-fA-F0-9]{2})?')
MIB = 1024**2
MAX_OBJECTS = 128
MAX_FACES = 5_000_000
MAX_VERTICES = 3_000_000
MAX_PARTS = 1024


def _check(ok):
    if not ok:
        raise ValueError("Format ou dimensions du modèle hors limites")


def check_input(path, plate):
    """Bound ZIP central-directory work before zipfile instantiates its entries."""
    path = Path(path)
    _check(isinstance(plate, int) and not isinstance(plate, bool) and 1 <= plate <= 999)
    _check(not path.is_symlink() and path.is_file() and 0 < path.stat().st_size <= 90*MIB)
    if path.suffix.casefold() == ".3mf":
        with path.open("rb") as stream:
            stream.seek(max(0, path.stat().st_size - 65633))
            tail = stream.read(65633)
        end = tail.rfind(b"PK\x05\x06")
        _check(end >= 0 and end+22 <= len(tail))
        disk, start, here, count, size, offset, comment = struct.unpack_from("<4H2IH",tail,end+4)
        # Some CAD exports use ZIP64 offsets even for very small packages.
        extra=0
        if end>=76 and tail[end-20:end-16]==b"PK\x06\x07":
            extra=76
            _check(tail[end-76:end-72]==b"PK\x06\x06")
            disk,start,here,count,size,offset=struct.unpack_from("<2I4Q",tail,end-60)
        _check(disk == start == 0 and 1 <= count == here <= 4096 and size <= 2*MIB)
        _check(end+22+comment == len(tail) and offset+size+extra+comment+22 == path.stat().st_size)
    return path


def _xml(data):
    _check(len(data) <= 8*MIB and data.count(b"<") <= 100_000)
    _check(b"\x00" not in data and not re.search(br"<!DOCTYPE|<!ENTITY",data,re.I))
    parser = ET.XMLParser(no_network=True, load_dtd=False, resolve_entities=False,
                          remove_comments=True, remove_pis=True)
    root = ET.fromstring(data, parser)
    if root.getroottree().docinfo.doctype:
        raise ValueError("DOCTYPE non pris en charge")
    for el in root.iter():
        el.tag = ET.QName(el).localname
    return root


def _ref(node):
    return next((v for k, v in node.attrib.items() if k.split("}")[-1] == "path"), None)


def _key(path, parent=""):
    path = unquote(path).replace("\\", "/")
    _check(len(path) <= 1024 and not re.search(r"[\x00-\x1f:]", path) and not path.startswith("//"))
    _check(".." not in path.split("/"))
    return posixpath.normpath(posixpath.join("/", posixpath.dirname(parent), path)).lstrip("/").casefold()


def _colour(c):
    m = _COLOUR.fullmatch(str(c).strip())
    return "#" + m[1].upper() if m else None


def _matrix(node):
    # 3MF uses row vectors. X local -> X @ component @ item -> build coordinates.
    matrix = np.identity(4, dtype=np.float64)
    if node.get("transform"):
        _check(len(node.get("transform")) <= 1024)
        vals = np.array(node.get("transform").split(), dtype=np.float64)
        if len(vals) != 12 or not np.isfinite(vals).all() or np.max(np.abs(vals))>1e6:
            raise ValueError("Transformation 3MF invalide")
        matrix[:, :3] = vals.reshape(4, 3)
    return matrix


def _visible(node):
    return node.get("printable", "true").strip().lower() not in ("false", "0", "no")


def _meta(node):
    return {m.get("key"): m.get("value", m.text or "") for m in node.findall("metadata")}


def _compact(vertices, faces):
    used, remap = np.unique(faces.ravel(), return_inverse=True)
    return vertices[used], remap.reshape(-1, 3).astype(np.int32)


def _extract(raw):
    # Never allocate a full XML tree for millions of individual points and faces.
    # Keep only assembly, resource and material elements in the DOM.
    chunks, blocks = [], {}
    offset = 0
    _check(b"\x00" not in raw and b"<!DOCTYPE" not in raw and b"<!ENTITY" not in raw)
    while m := _BLOCK.search(raw, offset):
        _check(len(chunks) <= 8192)
        if m[0].endswith(b"/>"):
            chunks.append(raw[offset:m.end()])
            offset = m.end()
            continue
        stop = raw.find(b"</" + m[1] + b">", m.end())
        if stop < 0:
            raise ValueError("Bloc de maillage incomplet")
        key = str(len(blocks))
        _check(stop-m.end() <= 100*MIB)
        chunks.extend((raw[offset:m.end()], key.encode()))
        blocks[key] = raw[m.end():stop]
        offset = stop
    chunks.append(raw[offset:])
    return _xml(b"".join(chunks)), blocks


def _numbers(body, vertices):
    # Common compact Bambu, Prusa and Microsoft output. For different attribute
    # order, material fields, etc., the caller uses the general XML path below.
    if vertices:
        s = body.replace(b'<vertex x="', b" ").replace(b'" y="', b" ").replace(b'" z="', b" ")
        dtype = np.float64
    else:
        s = body.replace(b'<triangle v1="', b" ").replace(b'" v2="', b" ").replace(b'" v3="', b" ")
        dtype = np.int64
    s = s.replace(b'"/>', b" ").replace(b'" />', b" ")
    if b"<" in s or b'"' in s or b">" in s:
        return None
    if not s.strip():
        return np.empty((0, 3), dtype=dtype)
    count = body.count(b"<")
    _check(0<count<=2_000_000)
    values = np.fromstring(s, dtype=dtype, sep=" ", count=3*count)
    _check(len(values)==3*count)
    return values.reshape(-1, 3)


def _painted(code, palette):
    # One unsplit Bambu triangle. Subdivided faces retain the part's colour.
    if code in (b"4", b"8"):
        return palette.get(int(code) // 4)
    if len(code) == 2 and code[1:].upper() == b"C" and code[:1] in b"0123456789ABCDEFabcdef":
        return palette.get(3 + int(code[:1], 16))
    return None


def _elements(body, local_name):
    # General fallback for individually namespaced vertices and materials.
    pattern = rb"<(?:[\w.-]+:)?" + local_name + rb"\s+([^>]*)>"
    for tag in re.finditer(pattern, body):
        _check(len(tag[1]) <= 16384)
        attrs = re.findall(rb"""([\w.-]+)\s*=\s*['"]([^'"]*)['"]""", tag[1])
        yield dict(attrs)


class _Document:
    def __init__(self, data, palette):
        self.root, self.blocks = _extract(data)
        self.unit = _UNITS[self.root.get("unit", "millimeter").lower()]
        self.objects = {x.get("id"): x for x in self.root.findall("resources/object")}
        _check(len(self.objects) == len(self.root.findall("resources/object")) <= 4096)
        self.meshes, self.materials = {}, {}
        self.palette = palette
        for g in self.root.findall("resources/*"):
            if g.tag in {"basematerials", "colorgroup"}:
                for i, m in enumerate(g):
                    self.materials[(g.get("id"),str(i))] = _colour(m.get("displaycolor") or m.get("color"))

    def mesh(self, node):
        oid = node.get("id")
        if oid in self.meshes:
            return self.meshes[oid]
        vraw = self.blocks.pop(node.findtext("mesh/vertices"), b"")
        traw = self.blocks.pop(node.findtext("mesh/triangles"), b"")
        _check(vraw.count(b"<")<=1_500_000 and traw.count(b"<")<=2_000_000)
        vertices = _numbers(vraw, True)
        if vertices is None:
            vertices = np.fromiter(((float(a[b"x"]),float(a[b"y"]),float(a[b"z"]))
                                    for a in _elements(vraw,b"vertex")),dtype=(np.float64,3))
        ids = {}
        def colour_id(c):
            _check(len(ids)<64 or c in ids or not c)
            return ids.setdefault(c, len(ids)) if c else -1
        labels = None
        painted = b'paint_color="' in traw
        faces = _numbers(_PAINT.sub(b"", traw) if painted else traw, False)
        if faces is None:
            def rows():
                for a in _elements(traw, b"triangle"):
                    pid = a[b"pid"].decode() if b"pid" in a else node.get("pid")
                    p1 = a[b"p1"].decode() if b"p1" in a else node.get("pindex")
                    c = _painted(a.get(b"paint_color",b""), self.palette) or self.materials.get((pid,p1))
                    yield int(a[b"v1"]),int(a[b"v2"]),int(a[b"v3"]),colour_id(c)
            arr = np.fromiter(rows(), dtype=(np.int64,4))
            faces, labels = arr[:,:3].copy(), arr[:,3].copy()
        elif painted and len(self.palette)>1:
            def colours():
                for facet in _FACETS.finditer(traw):
                    p = _PAINT.search(traw, facet.start(), facet.end())
                    yield colour_id(_painted(p[1], self.palette)) if p else -1
            labels = np.fromiter(colours(), np.int32, count=len(faces))
        if not np.isfinite(vertices).all() or faces.size and (faces.min()<0 or faces.max()>=len(vertices)):
            raise ValueError("Maillage 3MF incohérent")
        _check(not vertices.size or np.max(np.abs(vertices))<=1e7)
        faces=faces.astype(np.int32, copy=False)
        color = self.materials.get((node.get("pid"),node.get("pindex")))
        item = vertices, faces, labels, list(ids), color
        self.meshes[oid] = item
        return item


def _subtract(vertices, faces, negatives):
    # A negative Bambu part cuts only the build item to which it belongs.
    _check(len(negatives)<=16 and len(faces)+sum(len(f) for _,f in negatives)<=500_000)
    try:
        import manifold3d as md
        def solid(v, f):
            mesh = md.Mesh(np.ascontiguousarray(v, dtype=np.float32),np.ascontiguousarray(f,dtype=np.uint32))
            mesh.merge()
            result = md.Manifold(mesh)
            if result.status() != md.Error.NoError:
                raise ValueError("Volume non fermé")
            return result
        shape = solid(vertices, faces)
        for v,f in negatives:
            shape = shape - solid(v,f)
        if shape.status()!=md.Error.NoError:
            raise ValueError("Soustraction impossible")
        _check(shape.num_tri()<=1_000_000)
        mesh=shape.to_mesh()
        return mesh.vert_properties[:,:3].astype(np.float64), mesh.tri_verts.astype(np.int32)
    except (ValueError,TypeError,RuntimeError,ImportError) as error:
        raise ValueError("Découpe négative non résolue") from error


class _Project:
    def __init__(self, z):
        self.z = z
        self.names = {}
        self.read_bytes = self.visited = self.nvertices = self.nfaces = self.nparts = 0
        _check(len(z.infolist())<=4096)
        for info in z.infolist():
            if info.is_dir():
                continue
            name=_key(info.filename)
            _check(name and name not in self.names and not info.flag_bits&1)
            self.names[name]=info.filename
        self.docs, self.spec, self.plates = {}, {}, {}
        self.main = "3d/3dmodel.model"
        if "_rels/.rels" in self.names:
            rels = _xml(self.read("_rels/.rels"))
            for rel in rels:
                if rel.get("Type","").rstrip("/").lower().endswith("/3dmodel") and rel.get("Target"):
                    _check(rel.get("TargetMode","Internal")=="Internal")
                    self.main = _key(rel.get("Target"))
                    break
        self.palette = {}
        if "metadata/project_settings.config" in self.names:
            try:
                config = json.loads(self.read("metadata/project_settings.config").decode("utf-8-sig"))
                colors=config.get("filament_colour",[])
                if isinstance(colors,list) and len(colors)<=64:
                    self.palette={i:_colour(c) for i,c in enumerate(colors,1)}
            except (UnicodeError, ValueError, TypeError, AttributeError):
                pass
        if "metadata/model_settings.config" in self.names:
            settings=_xml(self.read("metadata/model_settings.config"))
            for obj in settings.findall("object"):
                self.spec[obj.get("id")] = (_meta(obj),{part.get("id"):(part.get("subtype","normal_part"),_meta(part))
                                                      for part in obj.findall("part")})
            for i, plate in enumerate(settings.findall("plate"),1):
                m = _meta(plate)
                num = int(m.get("plater_id",m.get("plate_id",i)))
                _check(num not in self.plates and 1<=num<=999)
                instances = [_meta(n) for n in plate.findall("model_instance")]
                self.plates[num] = {(a["object_id"],int(a.get("instance_id",0))) for a in instances
                                    if "object_id" in a and a.get("printable","1") not in {"0","false"}}

    def read(self, key):
        info = self.z.getinfo(self.names[key])
        self.read_bytes+=info.file_size
        _check(0<info.file_size <= (128 if key.endswith(".model") else 4)*MIB)
        _check(self.read_bytes<=400*MIB and info.compress_type in (ZIP_STORED,ZIP_DEFLATED))
        with self.z.open(info) as stream:
            data=stream.read(info.file_size+1)
        _check(len(data)==info.file_size)
        return data

    def doc(self, key):
        if key not in self.docs:
            _check(len(self.docs)<512 and key.endswith(".model"))
            self.docs[key] = _Document(self.read(key),self.palette)
        return self.docs[key]

    def walk(self, file, oid, matrix, parts, color, negative=False, stack=()):
        self.visited+=1
        _check(self.visited<=4096 and np.isfinite(matrix).all() and np.max(np.abs(matrix))<=1e7)
        if (file,oid) in stack or len(stack)>24:
            raise ValueError("Graphe de composants 3MF invalide")
        doc = self.doc(file)
        obj = doc.objects[oid]
        if not _visible(obj) or obj.get("type","model")!="model":
            return
        kind, meta = parts.get(oid,("normal_part",{}))
        if kind not in {"normal_part","negative_part"}:
            return
        if meta.get("printable","1") in {"0","false"}:
            return
        negative = negative or kind=="negative_part"
        color = self.palette.get(int(meta.get("extruder") or 0)) or color
        if obj.find("mesh") is not None:
            v,f,labels,colors,material = doc.mesh(obj)
            if not len(f):
                return
            self.nvertices+=len(v)
            self.nfaces+=len(f)
            self.nparts+=max(1,len(colors))
            _check(self.nvertices<=MAX_VERTICES and self.nfaces<=MAX_FACES and self.nparts<=MAX_PARTS)
            _check(abs(np.linalg.det(matrix[:3,:3]))>1e-18)
            if np.linalg.det(matrix[:3,:3])<0:
                f = f[:,[0,2,1]].copy()
            v = v @ matrix[:3,:3] + matrix[3,:3]
            _check(np.isfinite(v).all() and np.max(np.abs(v))<=100_000)
            yield negative, v, f, labels, colors, color or material
        for comp in obj.findall("components/component"):
            if not _visible(comp):
                continue
            path = _ref(comp)
            target = _key(path,file) if path else file
            trans = _matrix(comp)
            if target != file:
                trans[:3,:3] *= self.doc(target).unit/doc.unit
            yield from self.walk(target, comp.get("objectid"), trans @ matrix, parts, color,
                                 negative, stack+((file,oid),))

    def load(self, plate):
        if self.main not in self.names:
            return []
        if (self.plates and plate not in self.plates) or (not self.plates and plate!=1):
            return []
        doc = self.doc(self.main)
        instances, objects = Counter(), []
        for item in doc.root.findall("build/item"):
            oid=item.get("objectid")
            idx=instances[oid]
            instances[oid]+=1
            if self.plates and (oid,idx) not in self.plates[plate] or not _visible(item):
                continue
            spec,parts=self.spec.get(oid,({},{}))
            if spec.get("printable","1") in {"0","false"}:
                continue
            _check(len(objects)<MAX_OBJECTS)
            color=self.palette.get(int(spec.get("extruder") or 1))
            file=_key(_ref(item),self.main) if _ref(item) else self.main
            trans=_matrix(item)
            trans[:3,:3]*=self.doc(file).unit
            trans[3,:3]*=doc.unit
            pieces=list(self.walk(file,oid,trans,parts,color))
            negatives=[(v,f) for neg,v,f,*_ in pieces if neg]
            _check(len(negatives)<=16)
            result=[]
            for neg,v,f,labels,colors,base in pieces:
                if neg:
                    continue
                if negatives:
                    cutters=[(nv,nf) for nv,nf in negatives
                             if np.all(nv.min(axis=0)<=v.max(axis=0)) and np.all(nv.max(axis=0)>=v.min(axis=0))]
                    if cutters:
                        v,f=_subtract(v,f,cutters)
                        labels=None
                if not len(f):
                    continue
                if labels is None or not colors:
                    result.append((v,f,base))
                    continue
                groups={}
                for label in np.unique(labels):
                    c=colors[label] if label>=0 else base
                    groups.setdefault(c,[]).append(label)
                for c,ids in groups.items():
                    if len(groups)==1:
                        result.append((v,f,c))
                    else:
                        vv,ff=_compact(v,f[np.isin(labels,ids)])
                        result.append((vv,ff,c))
            if result:
                objects.append((oid,idx,result))
        return objects


def _stl(path):
    """STL has no links or scene graph. Only import the triangle coordinates."""
    data=path.read_bytes()
    count=int.from_bytes(data[80:84],"little")
    if 84+count*50==len(data):
        _check(0<count<=800_000)
        dtype=np.dtype([("n","<3f4"),("p","<9f4"),("attributes","<u2")])
        points=np.frombuffer(data,dtype=dtype,offset=84,count=count)["p"].reshape(-1,3)
    else:
        _check(len(data)<=16*MIB and data.lstrip().lower().startswith(b"solid") and b"\x00" not in data)
        pattern=rb"(?im)^[ \t]*vertex[ \t]+([+0-9.e-]+)[ \t]+([+0-9.e-]+)[ \t]+([+0-9.e-]+)[ \t]*\r?$"
        points=np.fromiter((tuple(map(float,m.groups())) for m in re.finditer(pattern,data)),
                           dtype=(np.float64,3))
        _check(len(points)>0 and len(points)%3==0)
    _check(np.isfinite(points).all() and np.max(np.abs(points))<=100_000)
    vertices, remap=np.unique(points,axis=0,return_inverse=True)
    return [("1",0,[(vertices.astype(np.float64),remap.reshape(-1,3).astype(np.int32),None)])]


def load_objects(path, plate=1, *, sliced_palette=None):
    """Keep distinct build instances and their separately coloured submeshes."""
    path=check_input(path,plate)
    if path.suffix.casefold()==".stl":
        return _stl(path) if plate==1 else []
    _check(path.suffix.casefold()==".3mf")
    with ZipFile(path) as z:
        project=_Project(z)
        if sliced_palette is not None:
            # The slicer may have remapped filament slots after opening the project.
            with ZipFile(check_input(sliced_palette,plate)) as sliced:
                name="Metadata/project_settings.config"
                if name in sliced.namelist() and sliced.getinfo(name).file_size<=4*MIB:
                    cfg=json.loads(sliced.read(name).decode("utf-8-sig"))
                    actual=cfg.get("filament_colour")
                    if isinstance(actual,list) and 0<len(actual)<=64:
                        for index,colour in enumerate(actual,1):
                            value=_colour(colour)
                            if value:
                                project.palette[index]=value
        return project.load(plate)


def load_parts(path, plate=1):
    """Return mm-space parts of the specified one-based print plate."""
    return [part for _,_,parts in load_objects(path,plate) for part in parts]
