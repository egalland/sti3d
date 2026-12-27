import {test} from "node:test";
import assert from "node:assert/strict";
import {costHistory} from "./costHistory.js";
import {priceJournalRows} from "./stockPrices.js";
import {summary} from "./journal.js";

// Synthetic ratios make each calculation independently checkable.
const rates={kg:10,watts:100,kwh:2,maintenance:1,machine:8,lifetime:4,ams:3,amsLifetime:2,accessories:4};
const job=(id,fields={})=>({id,title:"Test "+id,origin:"studio",status:"success",
  date:"2025-01-05",time:"12:00",s:3600,g:100,...fields});
const db=(journal,extra={})=>({journal,models:[],prints:[],spools:[],...extra});
const near=(actual,expected)=>assert.ok(Number.isFinite(actual) && Math.abs(actual-expected)<1e-10,
  String(actual)+" ≠ "+expected);
const move=(journalId,delta)=>({kind:"journal",journalId,delta});

test("La valorisation du journal reste réversible et ne touche ni au catalogue ni aux prévisions",()=>{
  const rows=[job("a"),job("b",{origin:"catalog",filamentCost:2}),job("c",{status:"printing"}),
    job("d",{status:"cancelled",g:null,estimatedG:100}),job("e",{status:"failed",g:100})];
  const data=db(rows,{spools:[{price:40,total:1000,history:rows.map(r=>move(r.id,-100))}]});
  const valued=priceJournalRows(data,rows,rates);
  for(const i of [1,2,3]) assert.equal(valued[i],rows[i]);
  assert.equal(valued[0].filamentSource,"stock");
  assert.equal(valued[4].filamentSource,"stock");
  assert.equal(rows[0].filamentCost,undefined);
  near(summary(valued,rates).material.total,10);
  data.spools[0].price=null;
  assert.equal(priceJournalRows(data,rows,rates)[0],rows[0]);
});

test("Le coût des bobines suit les débits nets historiques, même après déplacement ou archivage",()=>{
  const spools=[
    {archived:true,slot:"",total:500,price:20,history:[move("x",-80),move("x",20)]},
    {slot:"A4",total:1000,price:30,history:[move("x",-40),move("autre",-90)]},
    {slot:"A1",total:1000,price:80,history:[move("x",-12),move("x",12)]}
  ];
  const input=db([job("x",{g:null,estimatedG:100,studioParts:[["PLA",100,"A1"]]})],{spools});
  const before=structuredClone(input);
  const {rows:[r],totals}=costHistory(input,rates);
  assert.deepEqual(input,before);
  assert.equal(r.source,"stock");
  assert.equal(r.grams,100);
  near(r.filament,3.6);
  near(r.energy,.1);
  near(r.electricity,.2);
  near(r.total,9.3);
  assert.equal(r.complete,true);
  assert.deepEqual([totals.count,totals.stockCount,totals.completeCount,totals.energyEstimatedCount],[1,1,1,1]);
});

test("Le tarif indicatif ne remplace que les prix manquants si les poids concordent",()=>{
  const a={total:1000,price:30,history:[move("x",-60)]};
  const b={total:1000,price:null,history:[move("x",-40)]};
  const result=(grams,other=b)=>costHistory(db([job("x",{g:grams})],{spools:[a,other]}),rates).rows[0];
  assert.equal(result(100).source,"default");
  near(result(100).filament,2.2);
  near(result(99).filament,.99);
  near(result(100,{...b,price:0}).filament,1.8);
  assert.equal(result(100,{...b,price:0}).source,"stock");
  near(result(20,{...b,history:[move("x",40)]}).filament,.2);
});

test("Les montants et les tarifs figés des impressions du catalogue sont préservés",()=>{
  const prints=[
    job("p",{time:"14:00",filamentCost:7,energyCost:.9,estimatedKwh:.3}),
    job("q",{time:"13:00",rates:{kg:5,watts:180,kwh:3}}),
    job("r",{kwh:0,filamentCost:0,energyCost:0,estimatedKwh:9})
  ];
  const {rows:[p,q,r],totals}=costHistory(db([],{prints}),rates);
  assert.deepEqual([p.source,p.filament,p.electricity,p.energy],["saved",7,.9,.3]);
  near(q.filament,.5);
  near(q.energy,.18);
  near(q.electricity,.54);
  assert.deepEqual([r.filament,r.electricity,r.energy,r.energyEstimated],[0,0,0,false]);
  assert.equal(totals.energyEstimatedCount,2);
});

test("Les prévisions d’un travail interrompu ne deviennent ni temps ni consommation",()=>{
  const rows=[
    job("a",{status:"cancelled",s:null,display:"30min",estimatedS:7200,g:null,estimatedG:90}),
    job("b",{status:"failed",s:null,estimatedS:600,g:5,kwh:.1}),
    job("c",{status:"cancelled",s:null,g:null,estimatedG:88,estimatedS:800}),
    job("d",{s:null,g:null,estimatedG:5,forecastOnly:true,autoSeq:1,partial:false,observedS:900}),
    job("e",{status:"printing"}),job("f",{status:"unknown"}),job("g",{pending:true})
  ];
  const {rows:result,totals}=costHistory(db(rows),rates);
  const [a,b,c,d]=result;
  assert.deepEqual([a.grams,a.filament,a.source,a.elapsed,a.complete],[null,null,"unknown",1800,false]);
  near(a.energy,.05);
  assert.deepEqual([b.grams,b.elapsed,b.energy,b.maintenance,b.complete],[5,null,.1,null,false]);
  near(b.total,.25);
  assert.deepEqual([c.energy,c.grams,c.total],[null,null,null]);
  assert.deepEqual([d.elapsed,d.grams,d.energyEstimated],[900,null,true]);
  assert.deepEqual([totals.count,totals.grams,totals.completeCount],[4,5,0]);
  near(totals.energy,.175);
});

test("Les trois amortissements s’arrêtent séparément en cours de tâche dans l’ordre chronologique",()=>{
  const input=db([
    job("b",{time:"11:00",s:7200}),job("z",{date:"2025-01-04",s:36000}),
    job("d",{time:"14:00"}),job("a",{time:"09:00"}),job("c",{time:"12:00",s:7200})
  ]);
  const {rows,totals}=costHistory(input,{...rates,since:"2025-01-05"});
  assert.deepEqual(rows.map(r=>r.id),["d","c","b","a"]);
  assert.deepEqual(rows.map(r=>r.machine),[0,2,4,2]);
  assert.deepEqual(rows.map(r=>r.ams),[0,0,1.5,1.5]);
  assert.deepEqual(rows.map(r=>r.accessories),[0,1,2,1]);
  assert.deepEqual([totals.elapsed,totals.machine,totals.ams,totals.accessories,totals.maintenance],
    [21600,8,3,4,6]);
  near(totals.total,26.2);
});

test("Un AMS inclus ne s’ajoute pas au prix machine, un prix inconnu laisse un coût partiel",()=>{
  const base=db([job("x")]);
  const {rows:[r]}=costHistory(base,{...rates,ams:0,accessories:0});
  assert.deepEqual([r.machine,r.ams,r.accessories],[2,0,0]);
  const partial=costHistory(base,{...rates,machine:null}).rows[0];
  assert.equal(partial.machine,null);
  assert.equal(partial.complete,false);
  near(partial.total,4.7);
  const empty=costHistory(db([]),rates).totals;
  assert.deepEqual([empty.count,empty.total,empty.energy,empty.grams],[0,null,null,null]);
});

test("Une durée absente avec un AMS inclus ne produit pas un faux amortissement nul",()=>{
  const c={...rates,ams:0};
  const data=costHistory(db([job("x",{s:null})]),c);
  assert.equal(data.rows[0].amortization,null);
  assert.equal(data.totals.amortization,null);
  assert.equal(data.rows[0].total,1);
  assert.equal(costHistory(db([job("y",{s:0})]),c).rows[0].amortization,0);
});

test("Des centaines de débits fractionnaires plafonnent exactement au prix de chaque équipement",()=>{
  const many=db(Array.from({length:400},(_,i)=>job(String(i),{s:37})));
  const cfg={...rates,machine:13.33,ams:2.99,accessories:7.33};
  const {totals}=costHistory(many,cfg);
  for(const key of ["machine","ams","accessories"]) assert.equal(totals[key],cfg[key]);
});
