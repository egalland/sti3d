import test from "node:test";
import assert from "node:assert/strict";
import { validate } from "./backup.js";
import { attempts, clock, csvHeader, entry, initializeJournal, mergeRows, parseCSV, remember, seconds, summary } from "./journal.js";
import { production, chartWindow } from "./metrics.js";
import { storePrint } from "./stock.js";

const settings = { watts: 120, kwh: 0.25, kg: 22 };
const base = { models: [], prints: [], spools: [], settings };
const csv = [
  csvHeader + ";duree_estimee;poids_estime_g",
  '2024-01-02;08:30;X;2;12s;Annulé;"Test; ""deux""";;',
  '2024-01-02;09:05;X;2;1,5h;Réussi;"Test; ""deux""";;',
  "2024-01-02;11:00;Y;1;2h;En cours;Cube;02:01:04;42,37"
].join("\r\n");
const rows = parseCSV(csv);
const first = initializeJournal(base, csv);
const job = { id: "c".repeat(32), name: "Essai", firstSeen:"2024-03-31T22:15:00Z",
  lastSeen:"2024-03-31T22:25:00Z", state:"FINISH", observedMin:10 };

test("Decimal hours are not minutes. Seconds and empty values survive", () => {
  assert.equal(seconds("2.7h"),9720);
  assert.equal(seconds("2,7 h"),9720);
  assert.equal(seconds("4 min"),240);
  assert.equal(seconds("5s"),5);
  assert.equal(seconds("1h 02min 30s"),3750);
  assert.equal(clock(seconds("101:20:09")),"101:20:09");
  assert.equal(seconds(""),null);
  for (const bad of ["03:70:10","-1h","5","3x"]) assert.throws(() => seconds(bad));
});

test("CSV preserves quoted text and separate attempts. Only closed work contributes", () => {
  assert.equal(validate(first),true);
  assert.equal(rows[0].title,'Test; "deux"');
  assert.equal(rows[2].estimatedS,7264);
  assert.equal(rows[2].plannedDisplay,"2h");
  const completed = entry({ ...rows[2], status:"success", forecast:clock(rows[2].estimatedS) });
  assert.equal(summary([completed],settings).elapsed.total,null);
  assert.equal(rows[2].estimatedG,42.37);
  const t = summary(attempts(first),settings);
  assert.equal(t.jobs.length,2);
  assert.equal(t.active,1);
  assert.equal(t.cancelled,1);
  assert.equal(t.elapsed.total,5412);
  assert.equal(t.measured.total,null);
  assert.equal(t.grams.total,null);
  assert.equal(t.complete.total,null);
  assert.ok(Math.abs(t.electricity.total - 0.0451) < 1e-10);
  assert.equal(t.material.total,null);
  assert.equal(first.spools,base.spools);
  assert.equal(first.models,base.models);
});

test("No duplicate after editing, deleting, restoring or importing twice", () => {
  const update = { ...rows[0], title:"Correction", time:"07:30", g:5, s:10 };
  const changed = mergeRows(first,[update],rows[0].id).db;
  assert.equal(mergeRows(changed,rows).skipped,3);
  assert.equal(initializeJournal(changed,csv),changed);
  const deleted = { ...changed, journal:[] };
  assert.equal(initializeJournal(deleted,csv).journal.length,0);
  assert.equal(summary(changed.journal,settings).elapsed.total,5410);
  assert.equal(summary(changed.journal,settings).grams.total,5);
  assert.equal(summary(changed.journal,settings).complete.count,1);
  assert.equal(summary(changed.journal,settings).rounded.total,5400);
  assert.equal(base.journal,undefined);
});

test("Production keeps quantities, real time and measured energy unknown", () => {
  const h = production(first,"2024-01-02");
  assert.equal(h.jobs.length,2);
  assert.equal(h.rate,50);
  assert.equal(h.quantities,0);
  assert.equal(h.mostPrinted.length,0);
  assert.equal(h.displayed.total,5412);
  assert.equal(h.seconds.total,null);
  assert.equal(h.energy.total,null);
  assert.equal(h.pairs.length,0);
  assert.equal(chartWindow(h,"day",0,"jobs").buckets.at(-1).value,2);
});

test("A LAN observation is retained, matched once and never billed before confirmation", () => {
  const withLive = remember(remember(base,{jobs:[job]}),{jobs:[]});
  const pending = attempts(withLive)[0];
  assert.equal(pending.date,"2024-04-01");
  assert.equal(pending.time,"00:15");
  assert.equal(pending.s,undefined);
  assert.equal(production(withLive,"2024-04-02").jobs.length,0);
  const checked = mergeRows(withLive,[entry(pending)]).db;
  assert.equal(validate(checked),true);
  assert.equal(attempts(checked).length,1);
  assert.equal(production(checked,"2024-04-02").jobs.length,1);
  assert.equal(mergeRows(checked,[{...entry(pending),id:"another"}]).added,0);
  assert.throws(() => storePrint(checked,{},null,job),/déjà/);
  const active = mergeRows(withLive,[entry({...pending,status:"printing"})]).db;
  assert.equal(attempts(active)[0].suggested,"success");
  assert.equal(summary(attempts(active),settings).jobs.length,0);
});

test("An exact cross-source duplicate cannot change inventory", () => {
  const form = { date:rows[1].date, time:rows[1].time, name:rows[1].title, qty:1, machine:"X",
    plate:"2", status:"success", rows:[] };
  assert.throws(() => storePrint(first,form),/déjà/);
  const created = storePrint(base,form);
  assert.equal(mergeRows(created,rows).skipped,1);
  assert.equal(mergeRows(created,rows).added,2);
  assert.equal(created.spools.length,0);
});

test("Invalid or ambiguous fields are rejected before merge", () => {
  assert.throws(() => parseCSV(csv.replace("08:30","25:30")));
  assert.throws(() => parseCSV(csv.replace("2024-01-02","2024-02-31")));
  assert.throws(() => parseCSV(csv.replace("Réussi","Surprise")));
  assert.throws(() => parseCSV(csv.replace("1,5h","bad")));
  assert.throws(() => validate({...base,journal:[rows[0],rows[0]]}));
  assert.throws(() => validate({...base,journal:[{ ...rows[1], modelId:"missing" }]}));
  assert.throws(() => entry({ ...rows[0], makerworld:"https://makerworld.com.example.org" }));
  assert.throws(() => entry({ ...rows[0], qty:0 }));
});

test("A forecast never turns into consumption just by closing a task", () => {
  const active = summary([rows[2]],settings);
  assert.equal(active.subtotal.total,null);
  const closed = entry({...rows[2],status:"success",display:"1h",forecast:"2h"});
  const t = summary([closed],settings);
  assert.equal(t.estimates.count,0);
  assert.equal(t.material.total,null);
  assert.equal(t.complete.count,0);
  assert.equal(t.electricity.total,0.03);
  assert.equal(t.elapsed.total,3600);
});

test("Supplemental CSV fills only blank estimates and respects manual corrections", () => {
  const data = csvHeader + ";poids_estime_g;matiere;confiance\n" +
    '2024-01-02;09:05;X;2;1,5h;Réussi;"Test; ""deux""";3.25;PLA;Moyenne';
  const supplement = parseCSV(data);
  const updated = mergeRows(first,supplement);
  assert.equal(updated.enriched,1);
  assert.equal(updated.added,0);
  assert.equal(mergeRows(updated.db,supplement).skipped,1);
  const result = summary(updated.db.journal,settings);
  assert.equal(result.uncertain.total,3.25);
  assert.equal(result.grams.total,null);
  assert.equal(result.estimates.total,3.25);
  assert.equal(result.material.total,3.25*22/1000);
  const empty = {...rows[1],edited:true};
  assert.equal(mergeRows({...base,journal:[empty]},supplement).enriched,0);
  const measured=summary([{...supplement[0],g:2}],settings);
  assert.equal(measured.uncertain.total,null);
  assert.equal(measured.estimates.total,null);
  assert.equal(measured.grams.total,2);
  assert.equal(measured.material.total,2*22/1000);
  assert.throws(()=>parseCSV(data.replace("Moyenne","autre")));
});
