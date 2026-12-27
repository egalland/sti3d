import test from "node:test";
import { strict as assert } from "node:assert";
import { calendar, chartWindow, offsetDate, parisDate, production, validDate } from "./metrics.js";

const today = "2024-04-01";
const db = {
  models: [{ id: "a", name: "Alpha" }, { id: "b", name: "Beta" }],
  settings: { since: "2024-03-30" },
  prints: [
    { modelId: "a", date: "2024-03-28", status: "success", cost: 4000, qty: 100 },
    { modelId: "a", date: "2024-03-30", status: "success", cost: 5, s: 900, estimatedS: 500, g: 10, kwh: 0.4, qty: 3 },
    { modelId: "b", date: "2024-03-31", status: "failed", cost: 7, s: 2400, g: 40, estimatedKwh: 0.2, estimatedS: 1200, qty: 5 },
    { modelId: "b", date: "2024-04-01", status: "cancelled", s: 300, cost: null, g: null, qty: 6 },
    { modelId: "b", date: "2024-04-01", status: "success", cost: 0, s: null, estimatedS: 121, qty: 2 },
    { modelId: "a", date: "2024-04-01", status: "printing", cost: 2, qty: 3 },
    { modelId: "a", date: "2024-04-03", status: "success", cost: 3, qty: 1 },
  ],
};

test("La date civile suit Europe/Paris avant et après le changement d’heure", () => {
  assert.equal(parisDate(new Date("2024-03-30T23:30:00Z")), "2024-03-31");
  assert.equal(parisDate(new Date("2024-03-31T22:30:00Z")), "2024-04-01");
  assert.equal(validDate("2024-02-29"), true);
  assert.equal(validDate("2023-02-29"), false);
  assert.equal(offsetDate("2024-03-01", -1), "2024-02-29");
});

test("Le bilan ne compte que les tentatives terminées dans la période d’achat", () => {
  const h = production(db, today);
  assert.equal(h.jobs.length, 4);
  assert.equal(h.pieces, 5);
  assert.equal(h.rate, 50);
  assert.equal(h.capacity, 71 * 3600);
  assert.equal(h.utilization, 1 / 71 * 100);
  assert.equal(h.mostPrinted[0].id, "a");
  assert.equal(h.mostCostly[0].id, "b");
  assert.equal(h.cost.total, 12);
  assert.equal(h.average, 4);
  assert.equal(h.grams.total, 50);
  assert.equal(h.grams.count, 2);
  assert.equal(h.energy.total, 0.4);
  assert.equal(h.projected.total, 0.2);
  assert.equal(h.pairs.length, 1);
  assert.equal(h.estimated, 500);
  assert.equal(h.observed, 900);
});

test("Aucune mesure manquante n’est imputée à zéro", () => {
  const h = production({ ...db, settings: {}, prints: [] }, today);
  assert.equal(h.rate, null);
  assert.equal(h.grams.total, null);
  assert.equal(h.average, null);
  assert.equal(h.utilization, null);
  const sparse = production({ ...db, prints: [db.prints[3]] }, today);
  assert.equal(chartWindow(sparse, "day", 0, "cost").buckets.at(-1).value, null);
  assert.equal(chartWindow(sparse, "day", 0, "jobs").buckets.at(-1).value, 1);
});

test("L’électricité seule entre dans le sous-total mais pas dans la moyenne", () => {
  const prints = [
    { id: "p1", modelId: "a", date: today, status: "success", qty: 2, cost: 1.12, filamentCost: 1, energyCost: 0.12 },
    { id: "p2", modelId: "a", date: today, status: "cancelled", qty: 2, cost: null, energyCost: 0.061 },
  ];
  const h = production({ ...db, prints }, today);
  assert.equal(h.cost.total, 1.12 + 0.061);
  assert.equal(h.completeCosts.count, 1);
  assert.equal(h.average, 1.12);
  for (const unit of ["day", "week", "month", "year"]) {
    const bucket = chartWindow(h, unit, 0, "cost").buckets.at(-1);
    assert.equal(bucket.value, h.cost.total);
    assert.equal(bucket.partial, true);
  }
  const partial = production({ ...db, prints: [prints[1]] }, today);
  assert.equal(partial.average, null);
  assert.equal(partial.cost.total, 0.061);
});

test("Une répétition hors collection compte sans inventer de pièce ni de durée mesurée", () => {
  const task = { date: today, title: "Test", status: "success", display: "15min", estimatedS: 920,
    origin: "studio", estimatedG: 10, confidence: "medium", qty: null };
  const journal = [
    { ...task, id: "a", time: "09:00" },
    { ...task, id: "b", time: "10:00", estimatedG: null, confidence: null },
    { ...task, id: "c", time: "11:00", status: "printing", display: "", plannedDisplay: "15min" },
  ];
  const h = production({ ...db, settings: { watts: 100, kwh: 0.2, kg: 20 }, prints: [], journal }, today);
  assert.equal(h.success, 2);
  assert.equal(h.pieces, null);
  assert.equal(h.unknownQuantities, 2);
  assert.equal(h.pairs.length, 0);
  assert.equal(h.mostCostly.length, 1);
  assert.equal(h.mostCostly[0].name, "Test");
  assert.equal(h.seconds.total, null);
  assert.equal(h.elapsed.total, 1800);
  assert.equal(h.displayed.total, 1800);
  assert.equal(h.grams.total, 10);
  assert.equal(h.measuredGrams.total, null);
  assert.equal(h.estimatedGrams.total, 10);
  assert.equal(chartWindow(h, "day", 0, "elapsed").buckets.at(-1).value, 1800);
  assert.equal(chartWindow(h, "day", 0, "s").buckets.at(-1).value, null);
  assert.equal(chartWindow(h, "day", 0, "knownGrams").buckets.at(-1).value, 10);
  assert.equal(chartWindow(h, "day", 0, "g").buckets.at(-1).value, null);
  assert.deepEqual(h.byDay.get(today).map(j => j.time), ["10:00", "09:00"]);
  assert.ok(Math.abs(h.cost.total - 0.21) < 1e-10);
  assert.ok(Math.abs(h.average - 0.205) < 1e-10);
});

test("Regroupement aux changements de semaine, mois et année", () => {
  const h = production(db, today);
  const weeks = chartWindow(h, "week", 0, "jobs").buckets;
  assert.equal(weeks.at(-2).start, "2024-03-25");
  assert.equal(weeks.at(-2).value, 2);
  assert.equal(weeks.at(-1).start, "2024-04-01");
  assert.equal(weeks.at(-1).value, 2);
  assert.equal(chartWindow(h, "month", 0, "cost").buckets.at(-2).value, 12);
  assert.equal(chartWindow(h, "month", 0, "cost").buckets.at(-1).value, 0);
  assert.equal(chartWindow(h, "year", 0, "s").buckets.at(-1).value, 3600);
  for (const unit of ["day", "week", "month", "year"]) {
    const current = chartWindow(h, unit, 0, "jobs");
    const previous = chartWindow(h, unit, 1, "jobs");
    assert.equal(offsetDate(previous.end, 1), current.begin);
    assert.equal(current.end, today);
  }
});

test("Le calendrier aligne les lundis et ne duplique pas les jours", () => {
  assert.equal(calendar(today, "").flat().filter(Boolean).length, 365);
  const all = calendar("2025-01-03", "2024");
  assert.equal(all[0][0], "2024-01-01");
  assert.equal(new Set(all.flat().filter(Boolean)).size, 366);
  assert.equal(calendar("2025-01-03", "2025").flat().filter(Boolean).length, 3);
  assert.equal(production({ ...db, settings: { since: "2024-10-27" } }, "2024-10-27").capacity, 25 * 3600);
});
