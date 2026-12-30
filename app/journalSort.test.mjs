import test from "node:test";
import assert from "node:assert/strict";
import {initialSort, nextSort, sortJournal} from "./journalSort.js";

const ids = rows => rows.map(row => row.id);
const ordered = (rows,key,direction="ascending",settings) => ids(sortJournal(rows,{key,direction},settings));

test("Le journal démarre sur la tâche la plus récente, le second clic inverse le tri", () => {
  const rows = [
    {id:1,date:"2026-03-01",time:"10:08"},
    {id:2,date:"2026-03-01",time:"11:07"},
    {id:3,date:"2026-04-04",undated:true},
    {id:4,date:"2026-03-01",time:""},
    {id:5,date:"2026-02-28",time:"23:10"}
  ];
  assert.deepEqual(ids(sortJournal(rows)),[2,1,4,5,3]);
  const old = nextSort(initialSort,"date");
  assert.deepEqual(ids(sortJournal(rows,old)),[5,1,2,4,3]);
  assert.deepEqual(nextSort(old,"date"),initialSort);
  assert.deepEqual(ids(rows),[1,2,3,4,5]);
});

test("Les titres et statuts se trient en français, les pièces et grammes en nombres", () => {
  const rows = [
    {id:1,title:"Écrou 11",qty:11,estimatedG:2,status:"success"},
    {id:2,title:"Écrou 2",qty:2,g:10,estimatedG:1,status:"cancelled"},
    {id:3,title:"Axe",pending:true,status:"success"},
    {id:4,title:"Écrou 2",qty:1,g:0,status:"printing"}
  ];
  assert.deepEqual(nextSort(initialSort,"title"),{key:"title",direction:"ascending"});
  assert.deepEqual(ordered(rows,"title"),[3,2,4,1]);
  assert.deepEqual(ordered(rows,"status"),[3,2,4,1]);
  assert.deepEqual(ordered(rows,"qty","descending"),[1,2,4,3]);
  assert.deepEqual(ordered(rows,"grams"),[4,1,2,3]);
  assert.deepEqual(ordered(rows,"grams","descending"),[2,1,4,3]);
});

test("Durées et coûts utilisent les valeurs affichées, y compris les prévisions en cours", () => {
  const rows = [
    {id:1,status:"success",display:"2h",g:10},
    {id:2,status:"printing",plannedDisplay:"45min",estimatedG:100},
    {id:3,status:"cancelled",estimatedS:20,estimatedG:40},
    {id:4,status:"success",s:600,filamentCost:1},
    {id:5,status:"success",autoSeq:1,partial:false,observedS:7200,energyCost:1}
  ];
  const settings = {kg:20,watts:100,kwh:.2};
  assert.deepEqual(nextSort(initialSort,"duration"),{key:"duration",direction:"descending"});
  assert.deepEqual(ordered(rows,"duration","descending",settings),[1,5,2,4,3]);
  assert.deepEqual(ordered(rows,"cost","ascending",settings),[1,4,2,3,5]);
  assert.deepEqual(ordered(rows,"cost","descending",settings),[2,4,1,3,5]);
});
