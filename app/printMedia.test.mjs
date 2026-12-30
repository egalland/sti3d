import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {mediaPlan,attachMedia,validItem,byteRange} from "./printMedia.js";
import {exportBackup,importBackup,validate} from "./backup.js";
import {entry} from "./journal.js";

const end=Date.parse("2025-03-30T01:10:00Z")/1000;
const ref="a".repeat(32);
const clip={kind:"clip",name:"Exemple",ref,time:end,durationMs:6000};
const plate={kind:"plate",plate:"1",time:end-1200};
const base={origin:"studio",id:"studio:demo",importKey:"demo",machine:"A",date:"2025-03-30",time:"01:50",status:"success",title:"Exemple",display:"00:20:00",plate:"1"};
const db=(...journal)=>({models:[],prints:[],journal,spools:[],settings:{}});
const mock={type:"image/jpeg",name:"image.jpg",size:5,hash:"c".repeat(64)};
const video={type:"video/mp4",name:"timelapse.mp4",size:100,hash:"b".repeat(64)};

test("Heure de Paris et changement d'heure, stock et légendes inchangés",()=>{
  const state=db({...base,edited:true});
  const plan=mediaPlan(state,[clip,plate]);
  assert.deepEqual(plan,[{reason:"duration",video:true,preview:false},{reason:"start",video:false,preview:true}]);
  const files=[{video},{preview:mock}];
  assert.deepEqual(attachMedia(state,[clip,plate],files),{images:1,videos:1});
  assert.deepEqual(state.journal[0],{...base,edited:true,preview:mock,timelapse:{...video,durationMs:6000}});
  assert.deepEqual(attachMedia(state,[clip,plate],files),{images:0,videos:0});
  assert.ok(validate(state));
  assert.equal(entry(state.journal[0]).timelapse.hash,video.hash);
});

test("Refuse une fin ambiguë, une suppression, un autre plateau, un travail en cours et les doublons",()=>{
  const row={...base,lastSeen:new Date((end+3)*1000).toISOString()};
  assert.equal(mediaPlan(db(row),[clip])[0].reason,"end");
  assert.equal(mediaPlan(db(row,{...row,id:"autre"}),[clip])[0],null);
  assert.deepEqual(mediaPlan(db(row),[clip,clip]),[null,null]);
  assert.equal(mediaPlan(db(),[clip])[0],null);
  assert.equal(mediaPlan(db({...base,plate:"2"}),[plate])[0],null);
  assert.equal(mediaPlan(db({...row,status:"printing"}),[clip])[0],null);
  assert.equal(mediaPlan(db({...row,bambuImageRef:"f".repeat(32)}),[clip])[0],null);
  assert.equal(mediaPlan(db({...row,bambuImageRef:ref}),[clip])[0].reason,"id");
  assert.equal(mediaPlan(db({...row,machine:"Autre"}),[clip])[0],null);
});

test("Préserve l'image manuelle et remplace uniquement le photogramme de secours",()=>{
  const state=db({...base,preview:mock});
  assert.equal(mediaPlan(state,[plate])[0].preview,false);
  const png={...mock,type:"image/png",hash:"3".repeat(64)};
  attachMedia(state,[plate],[{preview:png}]);
  assert.equal(state.journal[0].preview,mock);
  delete state.journal[0].preview;
  attachMedia(state,[clip],[{preview:mock}]);
  assert.equal(state.journal[0].previewFromClip,true);
  attachMedia(state,[plate],[{preview:png}]);
  assert.equal(state.journal[0].preview,png);
  assert.equal(state.journal[0].previewFromClip,undefined);
});

test("Plateau en cours, anciens relevés arrondis et titres vérifiés sans date",()=>{
  const active=db({...base,origin:"lan",machine:"X2D",status:"printing",firstSeen:new Date(plate.time*1000).toISOString()});
  assert.equal(mediaPlan(active,[plate])[0].preview,true);
  assert.equal(mediaPlan(active,[clip])[0],null);
  const older=db({...base,machine:"C",title:"Titre traduit",preview:mock});
  const manualImport=db({...base,importKey:null,preview:mock});
  assert.equal(mediaPlan(manualImport,[clip])[0].reason,"duration");
  assert.equal(mediaPlan(older,[{...clip,time:end-135}])[0].reason,"duration");
  assert.equal(mediaPlan(older,[{...clip,time:end-255}])[0],null);
  assert.equal(mediaPlan(older,[{...clip,name:"Essai_plate_2"}])[0],null);
  const title="Essai · Maquette du jardin V5";
  const undated=db({...base,origin:"manual",machine:"X2D",undated:true,time:"",reconciliation:"demo",title});
  const film={...clip,name:"04 Maquette du jardin V5 noir"};
  assert.equal(mediaPlan(undated,[film])[0],null);
  assert.equal(mediaPlan(undated,[{...clip,confirmedTitle:title}])[0],null);
  assert.equal(mediaPlan(undated,[{...film,confirmedTitle:title}])[0].reason,"confirmed");
});

test("Export et restauration des MP4 avec contrôle du contenu",async()=>{
  const bytes=Buffer.from("media-test");
  const file={...video,size:bytes.length,hash:createHash("sha256").update(bytes).digest("hex"),durationMs:400};
  const state=db({...base,timelapse:file});
  const archive=await exportBackup(state,{read:async()=>new Blob([bytes])});
  const uploads=[];
  assert.deepEqual(await importBackup(archive,{write:async(b,d)=>uploads.push(d)}),state);
  assert.deepEqual(uploads,[file]);
  assert.throws(()=>validate(db({...base,timelapse:{...file,type:"text/html"}})));
  assert.throws(()=>validate(db({...base,timelapse:{...file,seed:true}})));
});

test("Validation des entrées du relais et des plages de lecture MP4",()=>{
  assert.ok(validItem(clip)&&validItem(plate));
  for(const item of [{...plate,plate:"0"},{...clip,time:0},{...clip,name:"../a"},{...clip,ref:"brut"}])
    assert.ok(!validItem(item));
  assert.equal(byteRange(null,100),null);
  assert.deepEqual(byteRange("bytes=10-19",100),{offset:10,length:10});
  assert.deepEqual(byteRange("bytes=-12",100),{offset:88,length:12});
  assert.deepEqual(byteRange("bytes=40-",100),{offset:40,length:60});
  assert.deepEqual(byteRange("bytes=40-120",100),{offset:40,length:60});
  for(const v of ["bytes=-","bytes=-0","bytes=100-","bytes=12-1","bytes=0-5,10-12","other=2-"])
    assert.equal(byteRange(v,100),false);
});
