import test from "node:test";
import assert from "node:assert/strict";
import { filamentPlan } from "./filamentPlan.js";
import { fallbackCosts } from "./profit.js";

const settings = { ...fallbackCosts, kg: 22, watts: 120, kwh: .25, machine: 1000, lifetime: 5000,
  ams: 200, amsLifetime: 2000, accessories: 50, maintenance: .1, fee: 99, margin: 99,
  fixed: 4, shipping: 10, labour: 3, pack: 2, loss: 80 };
const black = { id: "black", material: "PLA Basic", color: "#161616", price: 18,
  remaining: 600, total: 1000, slot: "A1" };
const white = { id: "white", material: "PLA Matte", color: "#ffffff", price: 16,
  remaining: 230, total: 500, slot: "Ext" };
const spec = { seconds: 7200, grams: 100, parts: [
  { material: "PLA", color: "#161616", grams: 70 },
  { material: "PLA", color: "#FFFFFF", grams: 30 }] };
const plan = (spools, model = spec, costs = settings) => filamentPlan({ spools, settings: costs }, model);
const near = (n, expected) => assert.ok(Number.isFinite(n) && Math.abs(n - expected) < 1e-9, n + " ≉ " + expected);

test("Deux filaments, prix de chaque bobine, charges de fabrication seules et aucun débit", () => {
  const db = { settings, spools: [black, white] };
  const before = structuredClone({ db, spec });
  const p = filamentPlan(db, spec);
  assert.equal(p.original.status, "ok");
  assert.deepEqual(p.original.allocations, [{ spoolId: "black", grams: 70 }, { spoolId: "white", grams: 30 }]);
  near(p.original.energy, .24);
  near(p.original.electricity, .06);
  near(p.original.equipment, .82);
  near(p.original.filament, 2.22);
  near(p.original.total, 3.10);
  assert.equal(p.original.missingGrams, 0);
  assert.equal(p.original.estimated, false);
  for (const [mode, price] of [["black", 1.8], ["white", 3.2]]) {
    assert.deepEqual(p[mode].allocations, [{ spoolId: mode, grams: 100 }]);
    near(p[mode].filament, price);
    assert.equal(p[mode].estimated, true);
    assert.match(p[mode].reason, /poids constant.*etranche/);
  }
  assert.deepEqual({ db, spec }, before);
});

test("Les couleurs et gammes explicites ne sont pas substituées en mode original", () => {
  const mono = { grams: 10, parts: [{ material: "Bambu Lab PLA Matte", color: "#161616" }] };
  assert.equal(plan([black], mono).original.status, "missing");
  assert.equal(plan([black], mono).black.status, "ok");
  assert.equal(plan([{ ...black, color: "#000000" }, white]).original.status, "missing");
  const nominal = { ...black, material: "PLA mat", color: "#161616" };
  assert.equal(plan([nominal], mono).original.status, "ok");
});

test("Aucune conversion de PETG, de composite ou de support en PLA", () => {
  const petg = { grams: 100, material: "Generic PETG" };
  assert.equal(plan([black], petg).black.status, "missing");
  assert.equal(plan([{ ...black, material: "PETG HF" }], petg).black.status, "ok");
  assert.equal(plan([black], { ...petg, material: "PLA-CF" }).black.status, "missing");
  assert.equal(plan([{ ...black, material: "PLA-CF" }], { ...petg, material: "PLA" }).black.status, "missing");
  const mixed = { ...spec, parts: [spec.parts[0], { ...spec.parts[1], material: "PVA" }] };
  const p = plan([black, { ...white, material: "PVA" }], mixed);
  assert.equal(p.original.status, "ok");
  assert.equal(p.white.status, "unknown");
  assert.deepEqual(p.black.allocations, []);
  assert.equal(plan([black], { ...spec, material: "PLA + PETG" }).black.status, "unknown");
  assert.equal(plan([black, white], { ...spec, material: "PETG" }).original.status, "unknown");
  assert.equal(plan([black], { ...spec, parts: [{ material: "PLA", grams: -2 }] }).black.status, "unknown");
});

test("Une bobine doit couvrir le besoin entier, même si deux soldes suffiraient ensemble", () => {
  const stock = [{ ...black, remaining: 60 }, { ...black, id: "spare", remaining: 55, slot: "" }];
  const repeated = { grams: 100, parts: [50, 50].map(grams => ({ ...spec.parts[0], grams })) };
  const p = plan(stock, repeated);
  for (const scenario of [p.original, p.black]) {
    assert.equal(scenario.status, "missing");
    assert.equal(scenario.missingGrams, 40);
    assert.deepEqual(scenario.allocations, []);
  }
  assert.equal(plan([{ ...black, remaining: 60 }, { ...white, remaining: 20 }]).original.missingGrams, 20);
});

test("Bobine chargée prioritaire si suffisante, réserve et soldes incertains", () => {
  const spare = { ...black, id: "reserve", slot: "", remaining: 115 };
  assert.equal(plan([spare, black]).black.allocations[0].spoolId, black.id);
  const uncertain = { ...black, remaining: 104.99, estimatedStock: true };
  assert.equal(plan([spare, uncertain]).black.allocations[0].spoolId, spare.id);
  assert.equal(plan([uncertain]).black.status, "unknown");
  const enough = plan([{ ...uncertain, remaining: 105 }]).black;
  assert.equal(enough.status, "ok");
  assert.equal(enough.allocations[0].grams, 100);
  assert.match(enough.reason, /5 %/);
  assert.equal(plan([{ ...black, remaining: 100 }]).black.status, "ok");
});

test("Les arrivages, les bobines archivées et les soldes absents ne sont pas alloués", () => {
  for (const change of [{ archived: true }, { incoming: true }, { remaining: null },
    { unweighed: true }, { remaining: -1 }, { remaining: 1100 }, { remaining: "?" }]) {
    const b = plan([{ ...black, ...change }]).black;
    assert.notEqual(b.status, "ok");
    assert.deepEqual(b.allocations, []);
  }
  assert.equal(plan([{ ...black, remaining: null }]).black.missingGrams, null);
  assert.equal(plan([black, black]).black.status, "missing");
});

test("Noms de teinte en français et anglais ou code hexadécimal neutre", () => {
  for (const colorName of ["Noir mat", "Jet Black", "NOIRE"])
    assert.equal(plan([{ ...black, color: "#303030", colorName }]).black.status, "ok");
  for (const colorName of ["Blanc ivoire", "White", "Blanche"])
    assert.equal(plan([{ ...white, color: "#DEDDBB", colorName }]).white.status, "ok");
  for (const color of ["#010139", "#444444", "#99EEFF", "#FFFF00"])
    assert.equal(plan([{ ...black, color }]).black.status, "missing");
});

test("Données de tranchage partielles et contrôles de cohérence", () => {
  assert.equal(plan([black], { grams: 12, material: "PLA" }).original.status, "unknown");
  assert.equal(plan([black], { grams: 12, material: "PLA" }).black.status, "ok");
  assert.equal(plan([black, white], { ...spec, grams: null }).original.status, "ok");
  assert.equal(plan([black, white], { ...spec, grams: 100.01 }).original.status, "unknown");
  assert.equal(plan([black, white], { ...spec, parts: [null] }).original.status, "unknown");
  for (const data of [undefined, null, {}, { grams: "" }, { grams: Infinity }, { grams: -2 }]) {
    const result = filamentPlan(null, data);
    assert.equal(result.black.status, "unknown");
    assert.equal(result.original.filament, null);
    assert.equal(result.white.total, null);
  }
});

test("Prix indicatif, bobine gratuite, durée et investissement manquants", () => {
  const p = plan([{ ...black, price: null }, white]).original;
  assert.equal(p.estimated, true);
  near(p.filament, 70 * 22 / 1000 + 30 * 16 / 500);
  near(plan([{ ...black, price: 0 }]).black.filament, 0);
  const noTime = plan([black], { grams: "0,125", material: "PLA" }).black;
  assert.equal(noTime.energy, null);
  assert.equal(noTime.total, null);
  near(noTime.filament, .125 * 18 / 1000);
  const noMachine = plan([black], spec, { ...settings, machine: null }).black;
  assert.equal(noMachine.equipment, null);
  assert.equal(noMachine.total, null);
  near(noMachine.electricity, .06);
  near(plan([], spec).black.filament, 2.2);
});
