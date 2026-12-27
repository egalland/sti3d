import {test} from "node:test";
import assert from "node:assert/strict";
import {compareListing,listingId,listingLink,replaceListing,savedListing} from "./etsy.js";
import {validate} from "./backup.js";
import {fallbackCosts} from "./profit.js";

const model={id:"m",name:"Exemple",source:"Personnel",status:"todo",category:"Test",tags:[],history:[],photos:[],
  versions:[{id:"v",label:"Test",meta:{},files:[]}]};
const version=model.versions[0];
const reel=(id,color,price)=>({id,color,material:"PLA",price,total:1000,remaining:500,brand:"Test",history:[]});
const db={settings:{...fallbackCosts,machine:100,lifetime:1000,watts:100,kwh:1,fee:10,margin:20,
  maintenance:0,fixed:.1,pack:.2,shipping:.5,labour:.2,loss:0},models:[model],prints:[],journal:[],
  spools:[reel("a","#101010",10),reel("b","#ffffff",30)]};
const form={address:"https://www.etsy.com/fr/listing/12345/essai?ref=ignored",price:"10,00",batch:4,
  monthlySales:"5",title:"Essai",scenario:"black"};
const spec={grams:100,seconds:3600,material:"PLA",parts:[
  {material:"PLA",grams:50,color:"#101010"},{material:"PLA",grams:50,color:"#FFFFFF"}]};
const near=(x,y)=>assert.ok(Math.abs(x-y)<1e-8, String(x)+" ≠ "+y);

test("L’adresse est réduite à un numéro d’annonce, sans paramètres ni redirection",()=>{
  for(const path of ["fr/listing/12345","listing/12345/","en-gb/listing/12345/title?x=3#reviews","uk/listing/12345"]){
    assert.equal(listingId("https://etsy.com/"+path),"12345");
  }
  assert.equal(listingLink(listingId(form.address)),"https://www.etsy.com/fr/listing/12345");
  for(const url of ["https://etsy.com.example/listing/1","https://www.etsy.com@elsewhere.example/listing/1",
    "https://user@etsy.com/listing/1","https://etsy.com:9000/listing/1","https://etsy.com/../listing/1",
    "http://etsy.com/listing/1","javascript:alert(1)","https://etsy.com/shop/name","https://etsy.com/fr/listing/0",
    "https://www.etsy.com/listing/not-a-number","https://etsy.com/listing/1/a/b"])assert.equal(listingId(url),null);
  assert.equal(listingLink("123/fake"),null);
});

test("Chaque scénario utilise ses propres coûts matière et les frais enregistrés, sans toucher au stock",()=>{
  const before=structuredClone(db);
  const {results}=compareListing(db,spec,form);
  const {unit,month}=results.original;
  near(unit.filament,2);
  near(results.black.unit.filament,1);
  near(results.white.unit.filament,3);
  near(unit.unitCost,2.55);
  near(unit.margin,74.5);
  near(unit.breakEven,1.73);
  near(unit.suggested,2.22);
  assert.deepEqual([month.plates,month.surplus,month.revenue],[2,3,50]);
  near(month.net,35.6);
  assert.deepEqual(db,before);
});

test("Le volume inconnu n’est pas assimilé à zéro, les montants invalides sont refusés",()=>{
  for(const volume of ["",null,undefined]){
    const empty={...form,monthlySales:volume};
    assert.equal(compareListing(db,spec,empty).results.black.month,null);
    assert.equal(savedListing(empty,model,version,spec).monthlySales,null);
  }
  const zero=compareListing(db,spec,{...form,monthlySales:"0"}).results.black.month;
  assert.deepEqual([zero.net,zero.revenue,zero.plates,zero.hours],[0,0,0,0]);
  for(const patch of [{batch:0},{monthlySales:-1},{monthlySales:"0.5"},{price:""},{price:"3.456"},{price:"1e3"}]){
    assert.ok(compareListing(db,spec,{...form,...patch}).error);
    assert.throws(()=>savedListing({...form,...patch},model,version,spec));
  }
  assert.ok(compareListing(db,{...spec,seconds:null},form).error);
  assert.throws(()=>savedListing({...form,address:"https://example.com"},model,version,spec));
});

test("Une fiche reste liée à la version et au profil, sans écrasement des autres associations",()=>{
  const record=savedListing(form,model,version,spec,"8");
  assert.deepEqual([record.listingId,record.versionId,record.profileId,record.scenario],["12345","v","8","black"]);
  assert.ok(!JSON.stringify(record).includes("ignored"));
  const first={...model,etsy:replaceListing(model,null,record)};
  assert.throws(()=>replaceListing(first,null,record));
  const other=savedListing(form,model,version,spec,"9");
  const combined={...first,etsy:replaceListing(first,null,other)};
  assert.ok(validate({...db,models:[combined]}));
  assert.deepEqual(replaceListing(combined,record,null),[other]);
  const amended=replaceListing(combined,record,{...record,price:4});
  assert.deepEqual(amended.map(r=>r.price),[4,10]);
  assert.equal(record.price,10);
});

test("Un support technique distinct ne reçoit aucune simulation monochrome",()=>{
  const mixed={...spec,material:"PLA + PETG",parts:[spec.parts[0],{...spec.parts[1],material:"PETG"}]};
  const {results}=compareListing(db,mixed,form);
  assert.equal(results.white.unit,null);
  assert.equal(results.black.month,null);
  assert.equal(results.original.plan.status,"missing");
  assert.ok(results.original.unit);
});
