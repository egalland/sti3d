import { test } from 'node:test';
import assert from 'node:assert/strict';
import { storeSpool, storePrint, removePrint, printCosts } from './stock.js';

const date = '2024-01-03';
const base = {
  models:[{id:'m',name:'Cube',versions:[{id:'v',label:'V1',meta:{s:1000,g:91}}],status:'todo',history:[]}],
  prints:[],spools:[],settings:{kg:25,watts:150,kwh:.2}
};
const spool = {date,brand:'A',material:'PLA',color:'#abcdef',price:20,total:1000,remaining:300};
const form = {modelId:'m',versionId:'v',date,qty:1,status:'success',rows:[{spoolId:'',g:''}]};
function setup() {
  const db = storeSpool(storeSpool(base,spool),{...spool,remaining:500,price:30});
  const rows = db.spools.map((s,i) => ({spoolId:s.id,g:i===0?'10.5':20}));
  return { db, data:{...form,rows,hours:1,minutes:20,seconds:0} };
}
test('missing measurements never inherit slicer values', () => {
  const p = storePrint(base,form).prints[0];
  assert.equal(p.estimatedS,1000);
  assert.equal(p.estimatedG,91);
  for (const k of ['s','g','kwh','estimatedKwh','cost','filamentCost','energyCost','purge','supports']) {
    assert.equal(p[k],null,k);
  }
  assert.equal(base.prints.length,0);
});
test('weight and kWh can be measured zero instead of unknown', () => {
  const cost = printCosts([{g:0}],null,0,base.settings);
  assert.equal(cost.g,0);
  assert.equal(cost.cost,0);
  assert.equal(cost.estimatedKwh,null);
});
test('multiple spools including losses, energy estimate from actual time, no double deduction', () => {
  const {db,data} = setup();
  const next = storePrint(db,{...data,waste:5,purge:3,supports:2,qty:2});
  const p = next.prints[0];
  assert.equal(p.g,30.5);
  assert.equal(p.s,4800);
  assert.equal(p.filamentCost,.715);
  assert.equal(p.kwh,null);
  assert.equal(p.estimatedKwh,.2);
  assert.equal(p.cost,.755);
  assert.equal(p.costEstimated,true);
  assert.deepEqual(next.spools.map(s=>s.remaining),[489.5,280]);
  assert.deepEqual(db.spools.map(s=>s.remaining),[500,300]);
  const edited = storePrint(next,{...data,kwh:.5,status:'failed'},p.id);
  assert.equal(edited.prints.length,1);
  assert.equal(edited.prints[0].cost,.815);
  assert.equal(edited.prints[0].estimatedKwh,null);
  assert.equal(edited.models[0].status,'failed');
  assert.deepEqual(edited.spools,next.spools);
  const moved = storePrint(edited,{...data,rows:[{spoolId:db.spools[1].id,g:7}]},p.id);
  assert.deepEqual(moved.spools.map(s=>s.remaining),[500,293]);
  const removed = removePrint(moved,p.id);
  assert.deepEqual(removed.spools.map(s=>s.remaining),[500,300]);
  assert.equal(removed.prints.length,0);
  assert.equal(removed.models[0].status,'todo');
  for (const s of removed.spools) assert.equal(s.history.reduce((sum,h)=>sum+h.delta,0),s.remaining);
});
test('events, prices and duplicate guards survive edits', () => {
  const {db,data} = setup();
  const job = {id:'job-1'};
  const a = storePrint(db,{...data,status:'cancelled'},null,job);
  assert.deepEqual(a.spools.map(s=>s.remaining),[489.5,280]);
  assert.throws(()=>storePrint(a,data,null,job), /déjà/);
  const b = storeSpool(a,{...a.spools[0], price:90});
  const c = storePrint({...b,settings:{kg:50,kwh:.9,watts:10}},data,a.prints[0].id);
  assert.equal(c.prints[0].cost,a.prints[0].cost);
  assert.equal(c.prints[0].jobId,job.id);
});
test('external model with unallocated grams uses default rate without touching inventory', () => {
  const {db} = setup();
  const next = storePrint(db,{...form,modelId:'',name:'Test',rows:[{spoolId:'',g:'2,5'}],kwh:.1});
  assert.equal(next.models[0].source,'Externe');
  assert.equal(next.prints[0].modelId,next.models[0].id);
  assert.equal(next.prints[0].filamentEstimated,true);
  assert.equal(next.prints[0].cost,.0825);
  assert.deepEqual(db.spools,next.spools);
});
test('invalid inputs never mutate inventory', () => {
  const {db,data} = setup();
  const before = structuredClone(db);
  for (const patch of [
    {rows:[data.rows[0],data.rows[0]]},
    {rows:[{spoolId:db.spools[0].id,g:500.01}]},
    {qty:0},{qty:1.6},{minutes:60},{hours:-1},{purge:90},{waste:4,supports:5},{kwh:-1},{date:'2024-02-31'}
  ]) assert.throws(() => storePrint(db,{...data,...patch}));
  assert.deepEqual(db,before);
});
