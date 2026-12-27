import { test } from "node:test";
import assert from "node:assert/strict";
import { crc32, deflateRawSync } from "node:zlib";
import { inspect, show3d } from "./index.js";

// Build tiny synthetic ZIPs in memory, no network and no user models required.
function project(files, {deflate=true, corrupt=false}={}) {
  const local=[], central=[];
  let offset=0;
  for (const [path,contents] of Object.entries(files)) {
    const name=Buffer.from(path), raw=Buffer.from(contents);
    const data=deflate ? deflateRawSync(raw) : raw;
    const header=Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50,0);
    header.writeUInt16LE(20,4);
    header.writeUInt16LE(deflate?8:0,8);
    header.writeUInt32LE(corrupt ? 0 : crc32(raw),14);
    header.writeUInt32LE(data.length,18);
    header.writeUInt32LE(raw.length,22);
    header.writeUInt16LE(name.length,26);
    local.push(header,name,data);
    const entry=Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50,0);
    entry.writeUInt16LE(20,4);
    header.copy(entry,6,4);
    entry.writeUInt32LE(offset,42);
    central.push(entry,name);
    offset+=header.length+name.length+data.length;
  }
  const end=Buffer.alloc(22), directory=Buffer.concat(central);
  end.writeUInt32LE(0x06054b50,0);
  end.writeUInt16LE(central.length/2,8);
  end.writeUInt16LE(central.length/2,10);
  end.writeUInt32LE(directory.length,12);
  end.writeUInt32LE(offset,16);
  return new File([...local,directory,end],"sample.gcode.3mf");
}

const body=[
  "; model printing time: 23m 16s; total estimated time: 1h 2m 7s",
  "; total filament weight [g] : 11.01, 2.01",
  "; total filament length [mm] : 1345.1, 2000",
  "; total filament volume [cm^3] : 4.1, 7.2",
  "; filament_type = PLA;PETG",
  "; filament_colour = #ff0000;#4A4A4A",
  "; layer_height = 0.12",
  "; sparse_infill_density = 15%",
  "; nozzle_diameter = 0.4,0.4",
  "; support filament [g] = 0",
  "; purge [g] = 1.75",
  "; printer_model = Sample",
  "G1 X12 Y12",
].join("\n");

test("G-code totals include preparation and sum materials without inventing unknown waste",async()=>{
  const data=await inspect(new File([body],"sample.gcode"));
  assert.equal(data.s,3727);
  assert.equal(data.g,13.02);
  assert.equal(data.m,3.3451);
  assert.equal(data.filamentVolume,11.3);
  assert.equal(data.material,"PLA + PETG");
  assert.deepEqual(data.colors,["#FF0000","#4A4A4A"]);
  assert.equal(data.layer,.12);
  assert.equal(data.infill,15);
  assert.equal(data.nozzle,.4);
  assert.equal(data.supports,0);
  assert.equal(data.purge,1.75);
  assert.equal(data.waste,undefined);
  assert.equal(data.volume,undefined);
});

test("data near the end of long G-code is read too",async()=>{
  const file=new File(["G1 X11\n".repeat(340000),"; filament used [mm] = 3562\n; estimated printing time (normal mode) = 2h 6m\n"],"s.gcode");
  const data=await inspect(file);
  assert.equal(data.s,7560);
  assert.equal(data.m,3.562);
});

test("compressed multitray project prioritizes slice metadata, retains per-plate data",async()=>{
  const data=await inspect(project({
    "Metadata/plate_1.gcode":body,
    "Metadata/plate_2.gcode":";TIME:100\n;filament used: 2m\n;filament used [g]=9\n",
    "Metadata/slice_info.config":'<plate><metadata key="index" value="1"/><metadata key="prediction" value="3500"/><filament type="PLA" color="#FF2288FF" used_g="12" used_m="4.3"/></plate>',
  }));
  assert.equal(data.plates,2);
  assert.equal(data.s,3600);
  assert.equal(data.g,21);
  assert.equal(data.m,6.3);
  assert.equal(data.plateDetails[0].filaments[0].color,"#FF2288");
  assert.equal(data.purge,undefined);
});

test("a partially sliced project cannot expose misleading whole-project totals",async()=>{
  const data=await inspect(project({
    "Metadata/plate_1.gcode":body,
    "Metadata/model_settings.config":"<plate></plate><plate></plate>"
  },{deflate:false}));
  assert.equal(data.s,undefined);
  assert.equal(data.g,undefined);
  assert.equal(data.plates,2);
  assert.equal(data.plateDetails[0].seconds,3727);
});

test("3MF build matrix and model units are converted to mm and cm³",async()=>{
  const file=project({
    "3D/3dmodel.model":'<model unit="centimeter"><resources><object id="1"><mesh><vertices><vertex x="0" y="0" z="0"/><vertex x="1" y="0" z="0"/><vertex x="0" y="2" z="0"/><vertex x="0" y="0" z="3"/></vertices><triangles><triangle v1="0" v2="2" v3="1"/><triangle v1="0" v2="1" v3="3"/><triangle v1="0" v2="3" v3="2"/><triangle v1="1" v2="2" v3="3"/></triangles></mesh></object></resources><build><item objectid="1" transform="2 0 0 0 1 0 0 0 1 10 -11 33"/></build></model>',
    "Metadata/project_settings.config":JSON.stringify({filament_type:["PLA","PETG"],filament_colour:["#000000","#ccccee"],nozzle_diameter:["0.4"]}),
    "Metadata/model_settings.config":'<object><metadata key="extruder" value="2"/><metadata key="enable_support" value="1"/><metadata key="sparse_infill_density" value="8%"/></object>'
  });
  const result=await inspect(file);
  assert.deepEqual(result.dims,[20,20,30]);
  assert.equal(result.volume,2);
  assert.equal(result.material,"PETG");
  assert.deepEqual(result.colors,["#CCCCEE"]);
  assert.equal(result.infill,8);
  assert.equal(result.support,true);
  assert.equal(result.g,undefined);
});

test("invalid compressed data is rejected",async()=>{
  await assert.rejects(inspect(project({"Metadata/plate_1.gcode":body},{corrupt:true})));
  await assert.rejects(inspect(new File(["broken"],"broken.3mf")));
});

const triangle=new File(["solid sample\nfacet normal 0 0 1\nouter loop\nvertex 0 0 0\nvertex 10 0 0\nvertex 0 10 0\nendloop\nendfacet\nendsolid"],"sample.stl");
test("a single open STL triangle has dimensions but no enclosed volume",async()=>{
  assert.deepEqual(await inspect(triangle),{dims:[10,10,0]});
});

test("CPU preview renders, rotates, zooms and resets without mutating dimensions",async(t)=>{
  let canvas, pixels, draw;
  const mock={
    window:{devicePixelRatio:1},
    ResizeObserver:class {observe(){} disconnect(){}},
    requestAnimationFrame:cb=>{draw=cb;return 1},
    cancelAnimationFrame:()=>{},
    document:{createElement:()=>Object.assign(new EventTarget(),{
      style:{},clientWidth:200,clientHeight:150,setAttribute(){},remove(){canvas=null},
      getContext:type=>type==="2d"?{
        createImageData:(width,height)=>({width,height,data:new Uint8ClampedArray(width*height*4)}),
        putImageData:({data})=>{ pixels=Buffer.from(data); }
      }:null
    })}
  };
  Object.assign(globalThis,mock);
  t.after(()=>Object.keys(mock).forEach(key=>delete globalThis[key]));
  const cleanup=await show3d({replaceChildren:el=>{canvas=el}},triangle);
  const first=pixels;
  assert.ok(first.some(n=>n>0));
  canvas.dispatchEvent(Object.assign(new Event("keydown"),{key:"ArrowLeft"}));
  draw();
  const rotated=pixels;
  assert.notDeepEqual(rotated,first);
  cleanup.zoom(1.25);
  draw();
  assert.notDeepEqual(pixels,rotated);
  cleanup.reset();
  draw();
  assert.deepEqual(pixels,first);
  cleanup();
  assert.equal(canvas,null);
  assert.deepEqual((await inspect(triangle)).dims,[10,10,0]);
});

test("La vignette d’un plateau précis ne reprend jamais le premier par défaut",async()=>{
  const {plateThumbnail}=await import("./parser.js")
  const png=n=>Buffer.from([137,80,78,71,13,10,26,10,...Array(15).fill(0),n])
  const file=project({"Metadata/plate_1.png":png(1),"Metadata/plate_2.png":png(2)})
  assert.deepEqual(Buffer.from(await (await plateThumbnail(file,2)).arrayBuffer()),png(2))
  assert.equal(await plateThumbnail(file,3),null)
})
