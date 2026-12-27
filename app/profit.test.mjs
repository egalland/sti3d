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

test("Anciennes options et AMS inclus dans le prix machine", () => {
  const legacy = { ...costs };
  for (const key of ["ams", "amsLifetime", "accessories", "shipping"]) delete legacy[key];
  assert.deepEqual(readCosts(legacy).values, costs);
  const old = simulate(legacy, run);
  assert.deepEqual(old, simulate(costs, run));
  assert.equal(old.investment, costs.machine);
  assert.equal(old.machineAmortization, old.amortization);
  assert.equal(old.amsAmortization, 0);
  assert.equal(old.accessoriesAmortization, 0);
  assert.equal(old.shipping, 0);
  assert.equal(old.paybackLots, Math.ceil(costs.machine / (old.net + old.amortization)));
  assert.equal(readCosts({ ...legacy, ams: "" }).values.ams, 0);
  assert.equal(legacy.ams, undefined);
});

test("Amortissements séparés et frais d’expédition par pièce vendue avec pertes et surplus", () => {
  const options = { ...costs, ams: 200, amsLifetime: 2000, accessories: 250, shipping: 2, loss: 20 };
  const s = simulate(options, { ...run, quantity: 9, batch: 4, energy: 0.7, sale: 12, kgPrice: "24,50" });
  assert.equal(s.investment, 1450);
  near(s.machineAmortization, 1.5);
  near(s.amsAmortization, .75);
  near(s.accessoriesAmortization, .375);
  near(s.amortization, 2.625);
  near(s.filament, 9.1875);
  near(s.shipping, 18);
  near(s.packaging, 5.4);
  near(s.labour, 9);
  near(s.net, 49.0125);
  near(s.contribution, 51.6375);
  near(s.contribution, s.net + s.amortization);
  assert.equal(s.paybackLots, 29);
  assert.ok((s.paybackLots - 1) * s.contribution < s.investment);
  assert.ok(s.paybackLots * s.contribution >= s.investment);
  assert.equal(options.kg, 20);
});

test("Tarif matière ponctuel, y compris gratuit, et expédition incluse dans les seuils", () => {
  for (const kgPrice of [null, undefined, ""]) near(simulate(costs, { ...run, kgPrice }).filament, 2);
  assert.equal(simulate(costs, { ...run, kgPrice: 0 }).filament, 0);
  const s = simulate({ ...costs, shipping: "1,80" }, run);
  near(s.breakEven, 7.05);
  near(s.suggested, 10.57);
});

test("Prix inconnu, gratuité explicite et amortissements connus sans prix machine", () => {
  const unknown = simulate({ ...costs, machine: null, ams: 100, accessories: 50 }, run);
  assert.equal(unknown.investment, null);
  assert.equal(unknown.paybackLots, null);
  near(unknown.amortization, .06);
  assert.equal(simulate({ ...costs, machine: 0 }, run).paybackLots, 0);
  assert.equal(simulate({ ...costs, machine: 0, ams: 100 }, run).investment, 100);
  assert.equal(simulate(costs, { ...run, sale: 0 }).paybackLots, null);
});

test("Récupération du capital hors amortissements, sans arrondir les marges au centime", () => {
  const options = { ...costs, machine: 3, lifetime: 1, kg: 0, kwh: 0, fee: 0, pack: 0, fixed: 0, labour: 0 };
  const calc = sale => simulate(options, { ...run, sale, minutes: 60 });
  assert.equal(calc(.10).contribution, 0);
  assert.equal(calc(.10).paybackLots, null);
  assert.equal(calc(.40).paybackLots, 10);
  assert.equal(calc(.3999).paybackLots, 11);
  assert.ok(calc(.40).net < 0);
  assert.equal(calc(4).paybackLots, 1);
});

test("Les montants négatifs et durées invalides restent refusés", () => {
  for (const change of [{ ams: -1 }, { amsLifetime: 0 }, { accessories: -10 }, { shipping: "?" }, { shipping: -2 }])
    assert.ok(simulate({ ...costs, ...change }, run).error);
  for (const kgPrice of ["inconnu", -1, Infinity, false]) assert.ok(simulate(costs, { ...run, kgPrice }).error);
});
