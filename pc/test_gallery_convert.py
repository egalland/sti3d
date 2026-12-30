"""Synthetic, offline tests. No printer connection or workshop data."""
import contextlib
import io
import json
from pathlib import Path
import struct
import tempfile
import unittest
from unittest.mock import patch
from zipfile import ZipFile, ZIP_STORED, ZIP_DEFLATED

if __package__:
    from . import gallery_convert as gallery
else:
    import gallery_convert as gallery


VERTICES = [(0,0,0), (1,0,0), (0,2,0), (0,0,3)]
FACES = [(0,2,1), (0,1,3), (0,3,2), (1,2,3)]


def tetra():
    points = "".join(f'<vertex x="{x}" y="{y}" z="{z}"/>' for x,y,z in VERTICES)
    triangles = "".join(f'<triangle v1="{a}" v2="{b}" v3="{c}"/>' for a,b,c in FACES)
    return f'<mesh><vertices>{points}</vertices><triangles>{triangles}</triangles></mesh>'


def model(resource,build,unit="millimeter"):
    return (f'<model unit="{unit}" xmlns:p="urn:parts"><resources>{resource}</resources>'
            f'<build>{build}</build></model>')


def read_glb(binary):
    head = struct.unpack_from("<4sIII4s",binary)
    if head[:3] != (b"glTF",2,len(binary)) or head[4] != b"JSON":
        raise ValueError("Invalid GLB")
    offset = 20 + head[3]
    doc = json.loads(binary[20:offset])
    if struct.unpack_from("<I4s",binary,offset) != (len(binary)-offset-8,b"BIN\0"):
        raise ValueError("Invalid binary segment")
    return doc


class GalleryConvertTests(unittest.TestCase):
    def setUp(self):
        work=tempfile.TemporaryDirectory()
        self.addCleanup(work.cleanup)
        self.path=Path(work.name)/"source.3mf"

    def package(self, resource=None, build=None, extra=None):
        with ZipFile(self.path,"w",compression=ZIP_DEFLATED) as z:
            z.writestr("3D/3dmodel.model",model(resource or f'<object id="1">{tetra()}</object>',
                                              build or '<item objectid="1"/>'))
            for name,data in (extra or {}).items():
                z.writestr(name,data)

    def test_reproducible_local_glbs_without_metadata(self):
        secret="example-not-for-output"
        self.package(resource=f'<object id="1" name="{secret}">{tetra()}</object>',
                     build='<item objectid="1"/><item objectid="1" printable="0"/><item objectid="1"/>')
        before=self.path.read_bytes()
        first=gallery.convert(self.path)
        self.assertEqual(first,gallery.convert(self.path))
        self.assertEqual(self.path.read_bytes(),before)
        with ZipFile(io.BytesIO(first)) as z:
            self.assertEqual(z.namelist(),["index.json","1.glb","2.glb"])
            self.assertEqual(z.infolist()[0].compress_type,ZIP_STORED)
            self.assertEqual(json.loads(z.read("index.json")),
                             {"version":1,"pieces":["1.glb","2.glb"],"source":"project"})
            for info in z.infolist()[1:]:
                self.assertEqual(info.compress_type,ZIP_DEFLATED)
                data=z.read(info)
                self.assertNotIn(secret.encode(),data)
                doc=read_glb(data)
                self.assertNotIn("uri",doc["buffers"][0])
                self.assertEqual(doc["accessors"][1]["count"],12)
                self.assertAlmostEqual(doc["accessors"][0]["max"][1],.003)
                self.assertAlmostEqual(doc["accessors"][0]["min"][2],-.002)
                self.assertTrue(all(v["byteOffset"]%4==0 for v in doc["bufferViews"]))

    def test_nested_plate_instance_mirror_units_and_color(self):
        resource=('<object id="2"><components><component objectid="1" p:path="/3D/part.model" '
                  'transform="-1 0 0 0 1 0 0 0 1 2 0 0"/></components></object>')
        build='<item objectid="2"/><item objectid="2" transform="1 0 0 0 1 0 0 0 1 20 0 0"/>'
        cfg=('<config><object id="2"><metadata key="extruder" value="2"/></object>'
             '<plate><metadata key="plater_id" value="2"/><model_instance>'
             '<metadata key="object_id" value="2"/><metadata key="instance_id" value="1"/>'
             '</model_instance></plate></config>')
        self.package(resource,build,{"3D/part.model":model(f'<object id="1">{tetra()}</object>',"","centimeter"),
                                    "Metadata/model_settings.config":cfg,
                                    "Metadata/project_settings.config":'{"filament_colour":["#FFFFFF","#FF0000"]}'})
        with self.assertRaises(ValueError):
            gallery.convert(self.path,1)
        with ZipFile(io.BytesIO(gallery.convert(self.path,2))) as z:
            doc=read_glb(z.read("1.glb"))
            self.assertEqual(doc["materials"][0]["pbrMetallicRoughness"]["baseColorFactor"],[1,0,0,1])
            self.assertAlmostEqual(doc["accessors"][0]["min"][0],.012)
            self.assertAlmostEqual(doc["accessors"][0]["max"][0],.022)
            self.assertAlmostEqual(doc["accessors"][0]["max"][1],.030)

    def test_untrusted_or_unbounded_input_is_rejected(self):
        for resource in [
            '<object id="1"><components><component objectid="1"/></components></object>',
            '<object id="1"><components><component objectid="2" p:path="https://example.invalid/a.model"/></components></object>',
            '<object id="1">'+tetra().replace('v3="3"','v3="999"')+'</object>',
            '<object id="1">'+tetra().replace('y="2"','y="nan"')+'</object>',
        ]:
            self.package(resource)
            with self.assertRaises(ValueError):
                gallery.convert(self.path)
        for extra in [{"../other":b"invalid"},{"Metadata/model_settings.config":'<!DOCTYPE test><config/>'},
                      {"Metadata/model_settings.config":b"x"*(4*1024**2+1)}]:
            self.package(extra=extra)
            with self.assertRaises(ValueError):
                gallery.convert(self.path)
        self.package(build='<item objectid="1"/>'*129)
        with self.assertRaises(ValueError):
            gallery.convert(self.path)

    def test_bounds_and_paths_contract(self):
        self.package()
        parts=gallery.mesh.load_objects(self.path)
        target=gallery.__package__+".gallery_paths" if gallery.__package__ else "gallery_paths"
        with patch(target+".load_objects",return_value=parts):
            with ZipFile(io.BytesIO(gallery.convert(self.path,1,sliced=True))) as z:
                self.assertEqual(json.loads(z.read("index.json"))["source"],"paths")
        for key in ["MAX_ZIP","MAX_GLB"]:
            with patch.object(gallery,key,16),self.assertRaises(ValueError):
                gallery.convert(self.path)
        many=[("1",0,[([0],range(3000),None)])]*128
        self.assertLessEqual(sum(gallery._budgets(many)),150000)

    def test_simplifying_disconnected_paint_never_stretches_the_surviving_patch(self):
        np=gallery.np
        v=np.array(VERTICES,dtype=float)
        f=np.array(FACES,dtype=np.int32)
        points=np.concatenate([v,v+[120.,0,0]])
        faces=np.concatenate([f,f+4])
        with patch.object(gallery.fast_simplification,"simplify",return_value=(v,f)):
            kept,indices=gallery._optimize(points,faces,4)
        self.assertEqual(len(indices),8)
        self.assertEqual(len(kept),8)
        np.testing.assert_array_equal(kept,points)

    def test_sliced_filament_overrides_default_colour(self):
        self.package(extra={"Metadata/project_settings.config":'{"filament_colour":["#FFFF00"]}'})
        sliced=self.path.with_name("sliced.3mf")
        with ZipFile(sliced,"w") as archive:
            archive.writestr("Metadata/project_settings.config",'{"filament_colour":["#FF0000"]}')
        with ZipFile(io.BytesIO(gallery.convert(self.path,sliced_palette=sliced))) as archive:
            data=read_glb(archive.read("1.glb"))
            self.assertEqual(data["materials"][0]["pbrMetallicRoughness"]["baseColorFactor"],[1,0,0,1])

    def test_binary_stl_and_cli_no_overwrite(self):
        stl=self.path.with_suffix(".stl")
        data=bytearray(80)+struct.pack("<I",len(FACES))
        for f in FACES:
            xyz=[n for i in f for n in VERTICES[i]]
            data.extend(struct.pack("<12fH",0,0,1,*xyz,0))
        stl.write_bytes(data)
        out=self.path.with_suffix(".zip")
        args=[str(stl),"1","project",str(out)]
        self.assertEqual(gallery.main(args),0)
        original=out.read_bytes()
        with contextlib.redirect_stderr(io.StringIO()) as errors:
            self.assertEqual(gallery.main(args),1)
        self.assertNotIn(str(out),errors.getvalue())
        self.assertEqual(original,out.read_bytes())
        self.assertEqual(gallery.main([str(stl),"0","project",str(out)]),2)


if __name__=="__main__":
    unittest.main()
