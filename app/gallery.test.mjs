import {test} from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {crc32} from "node:zlib";
import {arrange, galleryData, inspectPiece, placement, printList, readPack, validateIndex} from "./gallery.js";
import {capturePlan,planCaptures,attachCapture,inspectCapture} from "./autoGallery.js";
import {exportBackup, importBackup, validate} from "./backup.js";

const MiB=1024*1024;
const hash="a".repeat(64), minute="2024-02-29T08:15";
const item=(key=hash,other={})=>({key,source:"project",pieces:["sample.glb"],...other});
const index=(...items)=>({version:1,items});
const row=(id,other={})=>({id,title:"Exemple "+id,date:"2024-02-29",time:"08:15",origin:"manual",status:"success",...other});
const empty=()=>({models:[],prints:[],journal:[],spools:[],settings:{}});

// Archive ZIP et triangle glTF fabriqués en mémoire, sans dépendance au poste.
function zip(entries) {
  const files=[],central=[];
  let offset=0;
  for(const [path,content] of Object.entries(entries)){
    const name=Buffer.from(path), bytes=Buffer.from(content), head=Buffer.alloc(30), record=Buffer.alloc(46);
    head.writeUInt32LE(0x04034b50,0);
    head.writeUInt16LE(20,4);
    head.writeUInt32LE(crc32(bytes),14);
    head.writeUInt32LE(bytes.length,18);
    head.writeUInt32LE(bytes.length,22);
    head.writeUInt16LE(name.length,26);
    record.writeUInt32LE(0x02014b50,0);
    record.writeUInt16LE(20,4);
    head.copy(record,6,4);
    record.writeUInt32LE(offset,42);
    files.push(head,name,bytes);
    central.push(record,name);
    offset+=head.length+name.length+bytes.length;
  }
  const directory=Buffer.concat(central),end=Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50,0);
  end.writeUInt16LE(central.length/2,8);
  end.writeUInt16LE(central.length/2,10);
  end.writeUInt32LE(directory.length,12);
  end.writeUInt32LE(offset,16);
  return Buffer.concat([...files,directory,end]);
}

function glb(width=.125) {
  const coords=Buffer.alloc(36);
  [0,0,0,width,0,0,0,.375,-.25].forEach((n,i)=>coords.writeFloatLE(n,4*i));
  const text=JSON.stringify({
    asset:{version:"2.0"},scenes:[{nodes:[0]}],nodes:[{mesh:0}],
    meshes:[{primitives:[{attributes:{POSITION:0}}]}],buffers:[{byteLength:coords.length}],
    bufferViews:[{buffer:0,byteLength:coords.length}],
    accessors:[{bufferView:0,componentType:5126,count:3,type:"VEC3",min:[0,0,-.25],max:[width,.375,0]}]
  });
  const json=Buffer.from(text.padEnd(Math.ceil(text.length/4)*4," "));
  const header=Buffer.alloc(20), binary=Buffer.alloc(8);
  [0x46546c67,2,28+json.length+coords.length,json.length,0x4e4f534a].forEach((v,i)=>header.writeUInt32LE(v,4*i));
  binary.writeUInt32LE(coords.length,0);
  binary.writeUInt32LE(0x004e4942,4);
  return Buffer.concat([header,json,binary,coords]);
}
const bundle=(items,files={"sample.glb":glb()})=>zip({"index.json":JSON.stringify(index(...items)),...files});
const pack=(...args)=>new File([bundle(...args)],"galerie.zip",{type:"application/zip"});
const stl="solid t\nfacet normal 0 0 1\nouter loop\nvertex 0 0 0\nvertex 7 0 0\nvertex 0 8 9\nendloop\nendfacet\nendsolid";
function storage(){
  const blobs=new Map();
  function add(name,content,type="application/octet-stream"){
    const bytes=Buffer.from(content);
    const hash=createHash("sha256").update(bytes).digest("hex");
    blobs.set(hash,new Blob([bytes],{type}));
    return {name,hash,size:bytes.length,type};
  }
  return {add,blobs,read:d=>blobs.get(d.hash)};
}

const captured={job:"c".repeat(32),ref:"",time:Date.parse("2024-02-29T07:15:00Z")/1000,end:0,name:"Exemple",plate:"2"};
const observed=row("identifiant",{title:"Exemple",origin:"lan",jobId:captured.job,plate:"2",machine:"X2D",firstSeen:"2024-02-29T07:15:00Z"});
test("Le relais ne reçoit que les demandes de modèles de réussites X2D certaines",()=>{
  const plan=(extra={},item={})=>capturePlan({journal:[{...observed,...extra}]},{...captured,...item}).state;
  assert.equal(plan(),"need");
  assert.equal(plan({title:"Renommé"}),"need");
  assert.equal(plan({status:"printing"}),"wait");
  assert.equal(plan({status:"cancelled"}),"skip");
  assert.equal(plan({status:"failed"}),"skip");
  for(const extra of [{machine:"Autre"},{pending:true},{plate:"1"},{origin:"manual"},{undated:true},{status:"unknown"},{firstSeen:"2024-01-01T10:00:00Z"}])
    assert.equal(plan(extra),"wait");
  assert.equal(plan({}, {job:"d".repeat(32)}),"wait");
  assert.equal(plan({}, {name:"../autre"}),"invalid");
  assert.equal(plan({}, {plate:"0"}),"invalid");
  assert.equal(plan({}, {time:0}),"invalid");
  assert.equal(plan({origin:"studio",bambuHistory:true,jobId:"d".repeat(32)},{job:""}),"need");
  assert.equal(plan({origin:"studio",bambuHistory:true,title:"Autre",jobId:"d".repeat(32)},{job:""}),"wait");
  assert.equal(plan({bambuRef:"e".repeat(32)},{ref:"d".repeat(32)}),"wait");
  assert.deepEqual(planCaptures({journal:[observed]},[captured,captured]),["wait","wait"]);
  assert.deepEqual(planCaptures({journal:[observed,{...observed,id:"autre"}]},[captured]),["wait"]);
});
test("La capture d’un plateau s’affiche une fois, même sans vidéo, et suit la sauvegarde",async t=>{
  const {add,blobs,read}=storage();
  const data=zip({"index.json":JSON.stringify({version:1,source:"project",pieces:["1.glb","2.glb"]}),"1.glb":glb(),"2.glb":glb(.3)});
  const file={...add("objets.zip",data,"application/zip"),source:"project",count:2};
  const db={...empty(),journal:[observed]};
  const before=structuredClone(db);
  assert.equal(attachCapture(db,captured,file),"saved");
  assert.equal(attachCapture(db,captured,file),"done");
  assert.deepEqual(db.journal,before.journal);
  assert.deepEqual(db.spools,before.spools);
  assert.equal(Object.keys(db.galleryAuto).length,1);
  t.mock.method(globalThis,"fetch",async path=>new Response(blobs.get(path.split("=")[1])));
  const load=()=>galleryData(db,()=>{},new AbortController().signal);
  const scene=await load();
  assert.equal(scene.prints.length,1);
  assert.equal(scene.prints[0].imported,true);
  assert.deepEqual(scene.pieces.map(p=>p.dims[0]),[125,300]);
  const backup=await exportBackup(db,{read});
  assert.deepEqual(await importBackup(backup,{write:async()=>{}}),db);
  const manual=add("manuel.stl",stl);
  db.galleryFiles={"lan:identifiant":manual};
  assert.equal(attachCapture(db,captured,file),"manual");
  assert.equal((await load()).prints[0].source,"custom");
  assert.equal((await load()).pieces.length,1);
  assert.throws(()=>validate({...db,galleryAuto:{a:{...file,count:0}}}));
  assert.throws(()=>validate({...db,galleryAuto:{a:{...file,source:"autre"}}}));
});
test("Une conversion corrigée remplace une seule fois la capture initiale, sans doubler la pièce",()=>{
  const db={...empty(),journal:[observed]};
  const v2={...captured,converter:2};
  const key="lan:identifiant";
  assert.equal(attachCapture(db,captured,{source:"project",hash:"old"}),"saved");
  assert.equal(attachCapture(db,v2,{source:"paths",hash:"less"}),"done");
  assert.equal(db.galleryAuto[key].hash,"old");
  assert.equal(attachCapture(db,v2,{source:"project",hash:"fixed"}),"saved");
  assert.equal(attachCapture(db,v2,{source:"project",hash:"repeat"}),"done");
  assert.deepEqual(Object.keys(db.galleryAuto),[key]);
  assert.equal(db.galleryAuto[key].hash,"fixed");
  assert.equal(printList(db).length,1);
});
test("Une archive automatique ne peut introduire d’autres fichiers ou changer la liste des tâches",async()=>{
  for(const pieces of [["../1.glb"],["2.glb"],[],["1.glb","1.glb"]]){
    const zipData=zip({"index.json":JSON.stringify({version:1,source:"paths",pieces}),"1.glb":glb()});
    await assert.rejects(inspectCapture(new Blob([zipData])));
  }
  await assert.rejects(inspectCapture(new Blob([zip({"index.json":JSON.stringify({version:1,source:"paths",pieces:["1.glb"]}),"1.glb":glb(),"2.gcode":" "})])));
});
test("L’index autorise le partage d’une pièce, les trois sources et les heures uniques",()=>{
  const items=[item(),item(minute,{source:"probable"}),item("b".repeat(64),{source:"paths",pieces:["x-1.glb","x-1.glb"]})];
  assert.deepEqual([...validateIndex(index(...items))],items.map(x=>[x.key,x]));
  for(const input of [null,{},index(),{version:2,items:[item()]},index(item(),item()),index(null),
    index(item("a".repeat(63))),index(item("2024-02-29")),index(item(hash,{source:"unknown"})),
    index(item("2025-02-29T08:15")),index(item("2024-03-01T24:00")),
    index(item(hash,{extra:{date:"2024-04-31",time:"08:15",title:"Test"}})),
    index(item(hash,{extra:{date:"2024-04-30",time:"08:60",title:"Test"}})),
    index(item(hash,{pieces:[]})),index(item(hash,{pieces:"x.glb"})),
    index(item(hash,{extra:{date:"2024-02-29",time:"08:15",title:" "}})),
    index(item(hash,{pieces:Array(2500).fill("a.glb")}),item(minute)),
    index(...Array.from({length:1501},(_,i)=>item(i.toString(16).padStart(64,"0"))))
  ])assert.throws(()=>validateIndex(input),/galerie/);
  for(const name of ["../x.glb","a/b.glb","x.stl","x.glb?x=1","x".repeat(81)+".glb",null])
    assert.throws(()=>validateIndex(index(item(hash,{pieces:[name]}))),/galerie/);
});

test("Le GLB en mètres et le STL en millimètres conservent leurs dimensions physiques",async()=>{
  const packData=await readPack(pack([item(),item(minute)]),true);
  const a=await packData.get("sample.glb"),b=await packData.get("sample.glb");
  assert.equal(a.mesh,b.mesh);
  assert.deepEqual(a.dims,[125,250,375]);
  assert.deepEqual((await inspectPiece(new File([stl],"piece.stl"))).dims,[7,8,9]);
  await assert.rejects(inspectPiece(new File([glb(5.1)],"grand.glb")),/galerie/);
  await assert.rejects(inspectPiece({size:90*MiB+1}),/galerie/);
  await assert.rejects(readPack({size:90*MiB+1}),/galerie/);
  await assert.rejects(readPack(pack([item()],{}),true));
  await assert.rejects(readPack(pack([item()],{"sample.glb":"invalide"}),true));
});

test("Seules les réussites confirmées apparaissent, sans modifier le journal ni le stock",()=>{
  const db={...empty(),journal:[
    row("ok"),row("inconnu",{status:"unknown"}),row("erreur",{status:"failed"}),
    row("annule",{status:"cancelled"}),row("actif",{status:"printing"}),row("attente",{pending:true})
  ],spools:[{id:"s",remaining:120}]};
  const before=structuredClone(db);
  const [selected]=printList(db);
  assert.deepEqual(printList(db).map(x=>x.key),["manual:ok"]);
  assert.equal(selected.row.id,"ok");
  assert.deepEqual(db,before);
});

test("L’empreinte vidéo prime sur l’heure et une minute ambiguë ne suffit jamais",()=>{
  const items=validateIndex(index(item(),item(minute)));
  const db={...empty(),journal:[row("a",{timelapse:{hash}})]};
  assert.equal(printList(db,items)[0].project.key,hash);
  db.journal.push(row("b"));
  const [first,second]=printList(db,items);
  assert.equal(first.project.key,hash);
  assert.ok(!second.project);
  db.journal[0].status="cancelled";
  assert.ok(!printList(db,items)[0].project);
  db.journal.shift();
  assert.equal(printList(db,items)[0].project.key,minute);
  db.journal[0].undated=true;
  assert.ok(!printList(db,items)[0].project);
  db.journal[0].timelapse={hash};
  assert.equal(printList(db,items)[0].project.key,hash);
});

test("Un tirage archivé reste hors journal et disparaît si son heure ou sa vidéo est déjà connue",()=>{
  const extra={date:"2024-03-01",time:"08:12",title:"Exemple archivé"};
  const entry=item(hash,{source:"paths",extra}),items=validateIndex(index(entry));
  const db={...empty(),journal:[row("a")]},before=structuredClone(db);
  const result=printList(db,items);
  assert.deepEqual(result.map(p=>p.key),["archive:"+hash,"manual:a"]);
  assert.equal(result[0].row.title,extra.title);
  assert.deepEqual(db,before);
  db.journal.push(row("b",{...extra,status:"failed"}));
  assert.deepEqual(printList(db,items).map(p=>p.key),["manual:a"]);
  db.journal[1]=row("b",{time:"09:14",status:"cancelled",timelapse:{hash}});
  assert.deepEqual(printList(db,items).map(p=>p.key),["manual:a"]);
});

test("La version imprimée détermine le modèle et une sélection ambiguë reste sans fichier lié",()=>{
  const piece={name:"p.stl",size:500};
  const version={id:"v",cover:{name:"v.png"},files:[piece,{name:"p.gcode.3mf",size:5},{name:"P.GCODE.3MF",size:6}]};
  const model={id:"m",main:"new",name:"Exemple",versions:[version,{id:"new",files:[]}]};
  const db={...empty(),models:[model],prints:[row("p",{modelId:"m",versionId:"v"})]};
  let [print]=printList(db);
  assert.equal(print.linked,piece);
  assert.equal(print.image,version.cover);
  assert.equal(print.key,"catalog:p");
  version.files.push({name:"autre.glb",size:20});
  assert.ok(!printList(db)[0].linked);
  version.files=[{name:"grand.3mf",size:13*MiB}];
  assert.ok(!printList(db)[0].linked);
});

test("Priorité au fichier choisi, puis à l’archive, à la collection et enfin à l’image",async t=>{
  const {add,blobs}=storage();
  const db=empty(),custom=add("manuel.stl",stl),linked=add("lie.glb",glb(.5));
  db.galleryPack=add("galerie.zip",bundle([item(),item(minute,{pieces:["sample.glb","sample.glb"]})]),"application/zip");
  db.models=[{id:"m",main:"v",versions:[{id:"v",files:[linked]}]}];
  db.journal=[
    row("a",{modelId:"m",timelapse:{hash},time:"08:16"}),row("b",{modelId:"m"}),
    row("c",{modelId:"m",time:"08:14"}),row("d",{time:"08:13",preview:{name:"vue.png"}})
  ];
  db.galleryFiles={"manual:a":custom};
  t.mock.method(globalThis,"fetch",async path=>{
    const blob=blobs.get(path.split("=")[1]);
    return blob ? new Response(blob) : new Response(null,{status:404});
  });
  const progress=[],signal=new AbortController().signal;
  const {prints,pieces,warning}=await galleryData(db,n=>progress.push(n),signal);
  assert.equal(warning,undefined);
  assert.deepEqual(prints.map(p=>p.source),["custom","project","linked","picture"]);
  assert.deepEqual(progress,[1,3,4,5]);
  assert.deepEqual(pieces.slice(0,4).map(p=>p.dims[0]),[7,125,125,500]);
  assert.equal(new Set(pieces.map(p=>p.id)).size,5);
  assert.equal(pieces[1].print,prints[1]);
  assert.equal(pieces[2].number,2);
  assert.equal(pieces[4].mesh,undefined);
  assert.equal(pieces[4].print.image.name,"vue.png");
  blobs.delete(custom.hash);
  const partial=await galleryData(db,()=>{},signal);
  assert.equal(partial.prints[0].source,"picture");
  assert.ok(partial.prints[0].error);
  assert.equal(partial.prints[1].source,"project");
  assert.equal(partial.prints[1].pieces.length,2);
  blobs.delete(db.galleryPack.hash);
  const degraded=await galleryData(db,()=>{},signal);
  assert.match(degraded.warning,/indisponible/);
  assert.equal(degraded.prints[1].source,"linked");
  await assert.rejects(galleryData(db,assert.fail,AbortSignal.abort()),{name:"AbortError"});
});

test("L’installation conserve la taille, le nombre et l’identité des pièces, sans superposition",()=>{
  const pieces=Array.from({length:95},(_,i)=>({id:"p"+i,dims:[13+(i*29)%221,8+(i*43)%157,3+(i*37)%140]}));
  const before=structuredClone(pieces);
  const {positions,width,depth,rows}=arrange(pieces);
  assert.deepEqual(pieces,before);
  assert.equal(positions.size,pieces.length);
  assert.ok(rows.length>1);
  assert.deepEqual(arrange(pieces).positions,positions);
  assert.equal(arrange([]).positions.size,0);
  for(const [i,p] of pieces.entries()){
    const a=positions.get(p.id), [w,d]=p.dims;
    assert.equal(a.angle,0);
    assert.ok(Math.abs(a.x)+w/2<=width/2 && Math.abs(a.z)+d/2<=depth/2);
    const shelf=rows.find(r=>r.items.includes(p));
    assert.equal(shelf.y,a.y);
    assert.ok(a.z-d/2>=shelf.back && a.z+d/2<=shelf.front);
    for(const q of pieces.slice(0,i)){
      const b=positions.get(q.id);
      assert.ok(Math.abs(a.x-b.x)>=(w+q.dims[0])/2 || Math.abs(a.z-b.z)>=(d+q.dims[1])/2);
    }
  }
});

test("Le déplacement sélectionne le niveau compatible le plus proche et tient compte de la rotation",()=>{
  const layout={width:400,rows:[{back:-100,front:0,depth:100,y:80},{back:0,front:60,depth:60,y:40}]};
  const p={id:"p",dims:[80,30,20]};
  const a=placement(layout,p,300,30,0);
  assert.equal(a.y,40);
  assert.ok(a.x+40<=200 && a.z+15<=60);
  const b=placement(layout,p,-300,30,Math.PI/2);
  assert.equal(b.y,80);
  assert.equal(b.angle,Math.PI/2);
  assert.ok(b.x-15>=-200 && b.z+40<=0 && b.z-40>=-100);
  assert.ok(!placement(layout,{dims:[601,500,40]},0,0,0));
});

test("Une sauvegarde conserve l’archive et les associations, avec un seul exemplaire de chaque fichier",async()=>{
  const {add,read,blobs}=storage();
  const custom=add("piece.stl",stl);
  const db={...empty(),galleryPack:add("galerie.zip",bundle([item()]),"application/zip"),
    galleryFiles:{"manual:a":custom,["archive:"+hash]:{...custom,name:"autre.stl"}}};
  const exported=await exportBackup(db,{read});
  const restored=new Map();
  const copy=await importBackup(exported,{write:async (blob,d)=>{
    assert.ok(!restored.has(d.hash));
    restored.set(d.hash,await blob.arrayBuffer());
  }});
  assert.deepEqual(copy,db);
  assert.equal(restored.size,2);
  for(const [key,blob] of blobs)assert.deepEqual(restored.get(key),await blob.arrayBuffer());
  for(const bad of [
    {galleryPack:{...db.galleryPack,type:"image/png"}},{galleryPack:{...db.galleryPack,hash:"invalide"}},
    {galleryFiles:[]},{galleryFiles:{a:{...custom,name:"piece.js"}}},
    {galleryFiles:{a:{...custom,name:"../piece.stl"}}},{galleryFiles:{a:{...custom,size:95*MiB}}}
  ])assert.throws(()=>validate({...db,...bad}));
});
