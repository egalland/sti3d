import test from "node:test";
import { strict as assert } from "node:assert";
import { readCosts, fallbackCosts, simulate } from "./profit.js";

const costs = { ...fallbackCosts, kg: 20, kwh: 0.20, watts: 100, lifetime: 5000, maintenance: 0.10, machine: 1000, fee: 10, margin: 30, fixed: .30, pack: .60, labour: 1 };
const run = { minutes: 120, grams: 100, quantity: 1, batch: 1, sale: "" };
const near = (x, y) => assert.ok(Math.abs(x - y) < 1e-9, String(x) + " ≉ " + y);

test("Marge sur vente, frais variables et amortissement par heure", () => {
  const s = simulate(costs, run);
  near(s.filament, 2);
  near(s.electricity, 0.04);
  near(s.maintenance, 0.20);
  near(s.amortization, 0.40);
  near(s.fabrication, 2.64);
  near(s.suggested, 7.57);
  near(s.breakEven, 5.05);
  near(s.unitCost, 5.297);
  near(s.net, 2.273);
  near(s.perHour, 2.273 / 2);
  assert.ok(s.margin >= costs.margin);
  assert.ok(simulate(costs, { ...run, sale: s.suggested - 0.01 }).margin < costs.margin);
});

test("Arrondi des plateaux entiers et reprise des plateaux perdus", () => {
  const s = simulate({ ...costs, loss: 20 }, { ...run, quantity: 9, batch: 4, energy: 0.7, sale: 12 });
  assert.equal(s.plates, 3);
  assert.equal(s.surplus, 3);
  near(s.runs, 3.75);
  near(s.hours, 7.5);
  near(s.energy, 2.625);
  near(s.kg, 0.375);
  near(s.fixedFees, 2.70);
  near(s.variableFees, 10.80);
  near(s.netPerPiece * 9, s.net);
  near(s.net + s.costTotal, 108);
});

test("Mesure nulle distincte d’une mesure absente et prix à perte", () => {
  const s = simulate({ ...costs, machine: "" }, { ...run, energy: "0", sale: 0 });
  assert.equal(s.energy, 0);
  assert.equal(s.amortization, 0);
  assert.equal(s.margin, null);
  assert.ok(s.net < 0);
  assert.equal(readCosts({ ...costs, kwh: "0,15" }).values.kwh, 0.15);
});

test("Les hypothèses invalides donnent un message exploitable", () => {
  for (const change of [{ margin: 90 }, { kwh: -1 }, { loss: 100 }, { lifetime: 0 }, { machine: "x" }]) {
    assert.ok(simulate({ ...costs, ...change }, run).error);
  }
  for (const change of [{ grams: 0 }, { minutes: "" }, { batch: 1.2 }, { quantity: -2 }, { sale: "?" }]) {
    assert.ok(simulate(costs, { ...run, ...change }).error);
  }
});
