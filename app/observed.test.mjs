import test from "node:test";
import assert from "node:assert/strict";
import { attempts, checkEntry, entry, figure, mergeRows, summary } from "./journal.js";
import { chartWindow, production } from "./metrics.js";
import { validate } from "./backup.js";

const date = "2026-03-05";
const settings = { kg: 20, watts: 110, kwh: .2, since: date };
const base = { models: [], spools: [], prints: [], settings };
const auto = entry({ title: "Test", origin: "lan", date, time: "15:00", status: "success",
  autoSeq: 7, observedS: 3600, partial: false, jobId: "a".repeat(32),
  firstSeen: date + "T14:00:00Z", lastSeen: date + "T15:00:00.000+00:00",
  estimatedS: 4000, estimatedG: 5, confidence: "high" });
const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-10);

test("L’observation intégrale contribue une fois et reste distincte d’une mesure", () => {
  const db = { ...base, journal: [auto] };
  assert.ok(validate(db));
  const row = figure(auto, settings);
  assert.equal(row.durationKind, "observed");
  assert.equal(row.elapsed, 3600);
  assert.equal(row.s, null);
  assert.equal(row.displayedS, null);
  close(row.estimatedKwh, .11);
  close(row.cost, .122);
  const h = production(db, date);
  assert.equal(h.seconds.total, null);
  assert.equal(h.displayed.count, 0);
  assert.equal(h.observedTime.total, 3600);
  assert.equal(h.pairs.length, 0);
  assert.equal(h.incompleteTime, 0);
  close(h.utilization, 100 / 24);
  close(h.projected.total, .11);
  assert.equal(chartWindow(h,"day",0,"retainedObservedS").buckets.at(-1).value, 3600);
});

test("Un relevé partiel ou en cours ne facture ni intervalle ni durée prévue", () => {
  const partial = { ...auto, partial:true, forecastOnly:true, plannedDisplay:"2h" };
  const running = { ...auto, status:"printing", jobId:"b".repeat(32), id:"running" };
  const h = production({ ...base, journal:[partial, running] }, date);
  assert.equal(h.jobs.length, 1);
  assert.equal(h.incompleteTime, 1);
  assert.equal(h.elapsed.total, null);
  assert.equal(h.cost.total, null);
  assert.equal(h.average, null);
  assert.equal(h.projected.total, null);
  assert.equal(h.completeCosts.count, 0);
  const t = summary([partial, running], settings);
  assert.equal(t.active, 1);
  assert.equal(t.observed.count, 0);
  assert.equal(t.partialCount, 1);
  assert.equal(t.elapsed.total, null);
  assert.equal(t.electricity.total, null);
  assert.equal(t.estimates.total, null);
  const corrected = figure({ ...partial, g:4, display:"30min" }, settings);
  assert.equal(corrected.durationKind,"displayed");
  close(corrected.cost, .091);
});

test("Une correction conserve l’identité et les données de l’agent sans mouvement de stock", () => {
  const second = { ...auto, jobId:"b".repeat(32), id:"second" };
  const db = { ...base, journal:[auto,second] };
  const changed = entry({ ...auto, note:"Pesé", g:"6", actual:"52min", display:"1h" });
  const result = mergeRows(db,[changed],auto.id).db;
  assert.equal(result.spools, base.spools);
  assert.equal(result.journal.length, 2);
  for (const k of ["jobId","firstSeen","lastSeen","autoSeq","partial","observedS","estimatedS","estimatedG"]) {
    assert.equal(result.journal[0][k], auto[k]);
  }
  const t = summary(attempts(result),settings);
  assert.equal(t.measured.total,3120);
  assert.equal(t.rounded.total,null);
  assert.equal(t.observed.total,3600);
  assert.equal(t.elapsed.total,6720);
  assert.equal(t.grams.total,6);
  assert.equal(t.estimates.total,5);
  assert.equal(production(result,date).pairs.length,1);
  const manual = { id:auto.jobId, name:"Test", state:"FAILED", observedMin:60, partial:true,
    firstSeen:auto.firstSeen, lastSeen:auto.lastSeen };
  assert.deepEqual(attempts({ ...db, observations:[manual] }), attempts(db));
});

test("Les annulations et échecs conservent uniquement la durée suivie et la matière mesurée", () => {
  for (const status of ["cancelled", "failed"]) {
    const r = figure({ ...auto, status }, settings);
    assert.equal(r.elapsed, 3600);
    close(r.energyCost, .022);
    assert.equal(r.filamentCost, null);
    assert.equal(r.cost, null);
    const measured = figure({ ...auto, status, kwh:.15, g:8 },settings);
    close(measured.energyCost, .03);
    assert.equal(measured.estimatedKwh, null);
    close(measured.cost, .19);
  }
});

test("Les champs automatiques sont contrôlés, y compris les observations de zéro seconde", () => {
  assert.equal(checkEntry({ ...auto,observedS:0 }).observedS,0);
  for (const fields of [{ jobId:null },{ autoSeq:0 },{ autoSeq:1.5 },{ observedS:-1 },{ observedS:1.2 },
    { partial:"false" },{ firstSeen:"bad" },{ lastSeen:date+"T10:00:00Z" }]) {
    assert.throws(() => checkEntry({ ...auto,...fields }));
  }
});
