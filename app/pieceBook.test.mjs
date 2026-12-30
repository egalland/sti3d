import {test} from "node:test";
import assert from "node:assert/strict";
import {makeBook,printKey,editItem,updateBook,divide,reunite,assemble,disband,checkBook,tags} from "./pieceBook.js";
import {articleScene} from "./gallery/articles.js";
import {validate,exportBackup,importBackup} from "./backup.js";

const rows=["success","success","cancelled","failed","printing","success"].map((status,i)=>({
  id:"job"+i,origin:"studio",date:"2026-01-0"+(i+1),time:"10:12",title:"Essai "+i,status,pending:i===5
}));
const db={journal:rows,models:[],prints:[],spools:[],settings:{}};
const book=d=>makeBook(d,rows);
const plates=rows.slice(0,2).map((row,i)=>{
  const p={row,key:printKey(row),source:"project"};
  p.pieces=Array.from({length:i?1:2},(_,j)=>({print:p,id:p.key+"/"+j,dims:[1,1,1],
    mesh:{points:new Float32Array([0,0,0,1,0,1,0,1,0])}}));
  return p;
});
const scene=(db,filter)=>articleScene(db,{prints:plates},filter);
const parts=[{name:"Socle",tag:"perso"},{name:"Aile",tag:"stock"}];
const split=updateBook(db,v=>divide(v,book(db).items[1],"objects",parts));
const grouped=updateBook(split,v=>assemble(v,book(split).items.slice(0,2),"Montage","vendu","montage"));
test("Les changements de classement conservent le journal et les débits",()=>{
  assert.equal(book(db).items.length,2);
  assert.equal(book(split).items.length,3);
  assert.equal(book(grouped).items.length,2);
  assert.equal(grouped.journal,db.journal);
  assert.equal(grouped.spools,db.spools);
  const a=book(grouped);
  assert.equal(a.forPrint("studio:job0").length,2);
  assert.equal(a.forPrint("studio:job1")[0],a.forPrint("studio:job0")[0]);
  assert.equal(a.items[0].tag,"vendu");
  assert.throws(()=>updateBook(grouped,v=>reunite(v,"studio:job0")));
  const back=updateBook(grouped,v=>disband(v,a.items[0]));
  assert.deepEqual(book(back).items.map(i=>i.tag),["","perso","stock"]);
  assert.deepEqual(book(split).items.map(i=>i.tag),["","perso","stock"]);
  assert.equal(book(updateBook(back,v=>reunite(v,"studio:job0"))).items.length,2);
});
test("Le tag d’un groupe est partagé et les plateaux se déplacent comme un seul modèle",()=>{
  const changed=updateBook(grouped,v=>editItem(v,book(grouped).items[0],{tag:"vente"}));
  assert.equal(tags[book(changed).items[0].tag],"En vente");
  assert.equal(tags[book(grouped).items[0].tag],"Vendu");
  assert.equal(scene(changed,"vendu").pieces.length,0);
  assert.equal(scene(changed,"vente").pieces[0].components,2);
  assert.equal(scene(changed,"vente").pieces[0].article.origins.length,2);
  assert.equal(scene(changed,"stock").pieces.length,1);
  assert.equal(scene(changed).pieces.length,2);
  assert.equal(scene(db,"none").pieces.length,3);
  assert.equal(book(grouped).items[0].tag,"vendu");
});
test("Deux pièces du même plateau peuvent aussi être réunies sans duplicata",()=>{
  const next=updateBook(split,v=>assemble(v,book(split).items.slice(1),"Kit","perso","kit"));
  assert.equal(book(next).forPrint("studio:job0").length,1);
  assert.equal(scene(next,"perso").pieces[0].components,2);
});
test("Une quantité manuelle ne multiplie pas les maillages",()=>{
  const manual=updateBook(db,v=>divide(v,book(db).items[0],"manual",parts));
  assert.equal(scene(manual).pieces.filter(p=>p.mesh).length,3);
  assert.equal(scene(manual).pieces.filter(p=>!p.mesh&&p.shared).length,1);
});
test("Test, Don et Poubelle filtrent les plateaux, pièces séparées et groupes après sauvegarde",async()=>{
  const filters=["test","don","poubelle"];
  for(const tag of filters){
    for(const [initial,count] of [[db,1],[split,1],[grouped,2]]){
      const item=book(initial).items.find(i=>initial===split?i.members[0].index===0:initial!==grouped||i.group);
      const changed=updateBook(initial,v=>editItem(v,item,{tag}));
      const file=await exportBackup({...changed,journal:[]},{read:()=>{throw Error()}});
      const restored=await importBackup(file,{write:()=>{throw Error()}});
      assert.equal(book(restored).items.find(i=>i.id===item.id).tag,tag);
      assert.equal(scene(restored,tag).pieces.length,1);
      assert.equal(scene(restored,tag).pieces[0].components??1,count);
      for(const other of filters)if(other!==tag)assert.equal(scene(restored,other).pieces.length,0);
    }
  }
});
test("Le tag Poubelle peut être retiré sans supprimer la pièce, le tirage ni les mouvements de stock",()=>{
  const item=book(db).items[0];
  const tagged=updateBook(db,v=>editItem(v,item,{tag:"poubelle"}));
  assert.equal(tagged.journal,db.journal);
  assert.equal(tagged.spools,db.spools);
  assert.equal(scene(tagged).pieces.length,scene(db).pieces.length);
  const cleared=updateBook(tagged,v=>editItem(v,item,{tag:""}));
  assert.deepEqual(book(cleared).items,book(db).items);
  assert.equal(scene(cleared,"poubelle").pieces.length,0);
});
test("La validation interdit les tags inconnus, indices absents et membres répétés",()=>{
  assert.doesNotThrow(()=>checkBook(grouped.pieceBook));
  for(const change of [v=>v.groups[0].tag="inconnu",v=>v.groups[0].refs.push(["studio:job0",22]),
    v=>v.groups[0].refs.push(["studio:job0",0]),v=>v.plates["studio:job0"].parts.pop(),
    v=>v.groups[0].name="",v=>v.groups[0].refs.push(["studio:job0",null])]){
    assert.throws(()=>updateBook(grouped,change));
  }
});
test("L’organisation est conservée dans la sauvegarde et partagée avec les anciens fichiers",async()=>{
  const sample={...grouped,journal:[]};
  const file=await exportBackup(sample,{read:()=>{throw Error()}});
  const restored=await importBackup(file,{write:()=>{throw Error()}});
  assert.deepEqual(restored.pieceBook,sample.pieceBook);
  assert.equal(validate({...sample,pieceBook:undefined}),true);
});
