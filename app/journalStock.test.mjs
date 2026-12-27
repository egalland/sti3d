import {test} from "node:test";
import assert from "node:assert/strict";
import {storeSpool,receiveSpool} from "./stock.js";
import {debits,amendJobStock} from "./journalStock.js";
import {entry} from "./journal.js";
import {mergeAuto} from "./auto.js";
const db={spools:[],journal:[],prints:[]};
const form={brand:"Test",material:"PLA",color:"#414141",total:1000,price:16,slot:""};
test("La réception est unique et sans débit possible avant livraison",()=>{
 const ordered=storeSpool(db,{...form,incoming:true,refill:true});
 const s=ordered.spools[0];
 assert.equal(s.remaining,null);
 assert.equal(s.history[0].delta,0);
 assert.throws(()=>storeSpool(ordered,{...s,slot:"A1"}));
 const result=receiveSpool(ordered,s.id);
 assert.equal(result.spools[0].remaining,1000);
 assert.equal(result.spools[0].refill,true);
 assert.equal(result.spools[0].slot,"");
 assert.throws(()=>receiveSpool(result,s.id));
 assert.equal(result.spools[0].history.reduce((a,h)=>a+h.delta,0),1000);
});
test("Compléter le prix garde le solde estimé et les mouvements",()=>{
 const s={...form,id:"existing",slot:"A4",estimatedStock:true,remaining:825.25,history:[]};
 const out=storeSpool({spools:[s]},{...s,price:9.75,date:"2024-01-03"}).spools[0];
 assert.equal(out.remaining,s.remaining);
 assert.equal(out.estimatedStock,true);
 assert.equal(out.assignedAt,undefined);
 assert.equal(out.history[0].delta,0);
});
const job={id:"e".repeat(32),seq:2,name:"Test",plate:"1",state:"FINISH",partial:false,
 firstSeen:"2026-03-10T11:00:00Z",lastSeen:"2026-03-10T11:10:00Z",observedS:600,estimatedG:25,
 spoolParts:[{slot:"A1",material:"PLA",color:"#414141",g:25}]};
const initial={...db,spools:[{...form,id:"one",slot:"A1",remaining:800,history:[]},{...form,id:"two",remaining:560,history:[]}]};
test("La correction répartit le débit, la suppression restaure exactement le stock",()=>{
 const first=mergeAuto(initial,[job]);
 const row=first.journal[0];
 assert.equal(entry(row).stockStatus,"debited");
 assert.deepEqual(debits(first,row),{one:25});
 const next=amendJobStock(first,row,{one:15,two:10});
 assert.deepEqual(next.spools.map(s=>s.remaining),[785,550]);
 const again=amendJobStock(next,row,{one:15,two:10});
 assert.deepEqual(again,next);
 assert.throws(()=>amendJobStock(next,row,{two:5}));
 const deleted=amendJobStock({...next,journal:[]},row,{});
 assert.deepEqual(deleted.spools.map(s=>s.remaining),[800,560]);
 assert.equal(mergeAuto(deleted,[job]),deleted);
});
test("Un travail incertain peut être attribué manuellement sans second débit",()=>{
 const first=mergeAuto(initial,[{...job,spoolParts:[]}]);
 const row=first.journal[0];
 assert.equal(row.stockStatus,"review");
 assert.deepEqual(first.spools,initial.spools);
 const next=amendJobStock(first,row,{two:25});
 assert.equal(next.journal[0].stockStatus,"debited");
 assert.deepEqual(next.spools.map(s=>s.remaining),[800,535]);
 assert.equal(mergeAuto(next,[job]),next);
});
