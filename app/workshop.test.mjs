import test from "node:test";
import assert from "node:assert/strict";
import { displayStock, percent, rackPage, shelfRows, weight } from "./workshop/layout.js";

const reel=(id,change={})=>({id,slot:"",brand:"Autre",material:"PLA Matte",color:"#222222",total:1000,remaining:300,...change});

test("l’atelier distingue la réserve, les bobines montées et les arrivages sans doubler les quantités",()=>{
  const stock=[reel(0,{slot:"A2"}),reel(1,{slot:"Ext",remaining:85.5}),reel(2),reel(3,{material:"PETG",remaining:null}),
    reel(4,{archived:true}),reel(5,{incoming:true})];
  const view=displayStock(stock,{trays:[{slot:"Externe",remainingPct:33},{slot:"AMS 1 · 2",material:"PLA"},{slot:"Externe 2",material:"PETG"}]});
  assert.equal(view.total,685.5);
  assert.equal(view.pla,1);
  assert.deepEqual(view.reserve.map(t=>t.spool.id),[2,3]);
  assert.equal(view.channels[1].spool,stock[0]);
  assert.equal(view.channels[1].fill,30);
  assert.equal(view.byId.get("slot:Ext").spool,stock[1]);
  assert.equal(view.byId.get("slot:Ext").fill,33);
  assert.equal(view.byId.get("slot:Externe 2").spool,undefined);
  assert.equal(view.byId.get("stock:3").fill,null);
  assert.equal(view.byId.size,view.items.length);
  assert.deepEqual(view.mismatches,[]);
});

test("un relevé partiel peut contredire une fiche sans modifier le stock ni lui emprunter son poids",()=>{
  const stock=[reel(1,{slot:"A1"}),reel(4,{slot:"A4"})];
  const inv={partial:true,at:"2026-03-01T10:00:00Z",trays:[{slot:"AMS 1 · 4",color:"#e33527",material:"PLA"}]};
  const before=structuredClone([stock,inv]);
  const view=displayStock(stock,inv);
  assert.equal(view.channels.length,4);
  assert.equal(view.channels[0].fill,30);
  assert.equal(view.channels[0].signal,null);
  assert.equal(view.channels[3].paint,"#e33527");
  assert.equal(view.channels[3].signal.at,inv.at);
  assert.equal(view.channels[3].spool.color,"#222222");
  assert.equal(view.channels[3].fill,null);
  assert.deepEqual(view.mismatches.map(t=>t.slot),["A4"]);
  assert.deepEqual([stock,inv],before);
});

test("une mesure nulle reste nulle, les données manquantes ne simulent pas de filament mesuré",()=>{
  const v=displayStock([reel(1,{slot:"A3"}),reel(2,{slot:"A4"})],{trays:[
    {slot:"A1",remainingPct:0},{slot:"A2",remainingPct:109},{slot:"A3",color:"??"},{slot:"A4",material:"PETG"},
    {slot:"AMS 2 · 2",remainingPct:95}]});
  assert.equal(v.channels.length,8);
  assert.equal(v.channels[0].fill,0);
  assert.equal(v.channels[1].fill,null);
  assert.equal(v.channels[2].paint,"#222222");
  assert.equal(v.channels[3].mismatch,true);
  assert.equal(v.byId.get("slot:B2").fill,95);
  assert.equal(percent(reel(3,{remaining:null})),null);
  assert.equal(percent(reel(3,{remaining:0})),0);
  assert.equal(weight(null),"À peser");
});

test("la réserve conserve chaque référence sur plusieurs étagères et après une réduction du stock",()=>{
  for(const length of [0,1,7,14,15,21,22,41,42,45]){
    const {reserve}=displayStock(Array.from({length},(_,i)=>reel(i)));
    const {pages}=rackPage(reserve);
    const all=Array.from({length:pages},(_,i)=>rackPage(reserve,i).items).flat();
    assert.deepEqual(all.map(t=>t.spool.id),Array.from({length},(_,i)=>i));
    assert.equal(rackPage(reserve,99).pos,pages-1);
    assert.equal(rackPage(reserve,-1).pos,0);
    assert.equal(shelfRows(rackPage(reserve).items.length),length>14?3:2);
  }
});
