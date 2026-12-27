// These are editable scenario defaults, not a quotation or a fee schedule.
export const fallbackCosts = {
  kg: 20, kwh: 0.20, watts: 110, machine: null, lifetime: 5000,
  ams: 0, amsLifetime: 5000, accessories: 0, shipping: 0,
  maintenance: 0.10, fee: 10, fixed: 0.30, pack: 0.60, margin: 30, labour: 0, loss: 0,
};

export function asAmount(value) {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const raw = String(value).trim().replace(",", ".");
  if (!raw) return null;
  const number = Number(raw);
  return Number.isFinite(number) ? number : null;
}

export function readCosts(raw) {
  const values = {};
  for (const key of Object.keys(fallbackCosts)) {
    // Older backups include the bundled AMS in the printer purchase price.
    if (["ams", "amsLifetime", "accessories", "shipping"].includes(key) &&
        (raw[key] == null || (key !== "amsLifetime" && raw[key] === ""))) {
      values[key] = fallbackCosts[key];
      continue;
    }
    const n = asAmount(raw[key]);
    if (key === "machine" && (raw[key] === "" || raw[key] == null)) {
      values[key] = null;
      continue;
    }
    if (n === null || n < 0) return { error: "Renseigne tous les tarifs avec des montants positifs ou nuls." };
    if ((key === "lifetime" || key === "amsLifetime") && n <= 0)
      return { error: "La durée d’amortissement doit être supérieure à zéro." };
    if (key === "loss" && n >= 100) return { error: "Les pertes doivent rester inférieures à 100 %." };
    values[key] = n;
  }
  if (values.fee + values.margin >= 100) return { error: "La marge et les frais variables cumulés doivent rester sous 100 %." };
  return { values };
}

function ceilCents(value) {
  // Avoid adding an extra cent for e.g. a computed 3.0000000000000004 €.
  return Math.ceil(value * 100 - 1e-8) / 100;
}

function lotsToRecover(investment, contribution) {
  if (investment === null) return null;
  if (investment === 0) return 0;
  if (contribution <= 0) return null;
  const lots = investment / contribution;
  // An exact multiple can round a few ulps above an integer.
  const tolerance = Math.min(1e-8, 16 * Number.EPSILON * lots);
  const count = Math.max(1, Math.ceil(lots - tolerance));
  return Number.isSafeInteger(count) ? count : null;
}

export function simulate(options, run) {
  const { values: cost, error } = readCosts(options);
  if (error) return { error };
  const quantity = asAmount(run.quantity);
  const batch = asAmount(run.batch);
  const minutes = asAmount(run.minutes);
  const grams = asAmount(run.grams);
  const measured = asAmount(run.energy);
  const override = asAmount(run.sale);
  const kgPrice = asAmount(run.kgPrice);
  if (!Number.isSafeInteger(quantity) || !Number.isSafeInteger(batch) || quantity <= 0 || batch <= 0)
    return { error: "Indique un nombre entier positif de pièces à vendre et de pièces par plateau." };
  if (minutes === null || grams === null || minutes <= 0 || grams <= 0)
    return { error: "Indique la durée et le poids de filament d’un plateau pour lancer le calcul." };
  if ((measured !== null && measured < 0) || (measured === null && run.energy != null && run.energy !== ""))
    return { error: "Indique une énergie positive ou laisse ce champ vide." };
  if ((override !== null && override < 0) || (override === null && run.sale != null && run.sale !== ""))
    return { error: "Indique un prix de vente positif ou laisse ce champ vide." };
  if (run.kgPrice != null && run.kgPrice !== "" && (kgPrice === null || kgPrice < 0))
    return { error: "Indique un prix du filament positif ou nul, ou laisse ce champ vide." };

  // Complete trays only. All costs, even for the unsold surplus, are absorbed
  // by the ordered quantity. Expected reprints can include a fraction of a tray.
  const plates = Math.ceil(quantity / batch);
  const surplus = plates * batch - quantity;
  const runs = plates / (1 - cost.loss / 100);
  const hours = runs * minutes / 60;
  const kg = runs * grams / 1000;
  const energy = measured === null ? hours * cost.watts / 1000 : measured * runs;
  const filament = kg * (kgPrice ?? cost.kg);
  const electricity = energy * cost.kwh;
  const machineAmortization = hours * (cost.machine ?? 0) / cost.lifetime;
  const amsAmortization = hours * cost.ams / cost.amsLifetime;
  const accessoriesAmortization = hours * cost.accessories / cost.lifetime;
  const amortization = machineAmortization + amsAmortization + accessoriesAmortization;
  const investment = cost.machine === null ? null : cost.machine + cost.ams + cost.accessories;
  const maintenance = hours * cost.maintenance;
  const packaging = quantity * cost.pack;
  const labour = quantity * cost.labour;
  const shipping = quantity * cost.shipping;
  const fixedFees = quantity * cost.fixed;
  const fabrication = filament + electricity + amortization + maintenance;
  const base = (fabrication + packaging + labour + fixedFees + shipping) / quantity;
  const breakEven = ceilCents(base / (1 - cost.fee / 100));
  const suggested = ceilCents(base / (1 - (cost.fee + cost.margin) / 100));
  const price = override ?? suggested;
  const revenue = price * quantity;
  const variableFees = revenue * cost.fee / 100;
  const costTotal = base * quantity + variableFees;
  const net = revenue - costTotal;
  // Recover the purchase once. Amortization is already included in costTotal.
  const beforePurchase = net + amortization;
  const epsilon = 8 * Number.EPSILON * Math.max(revenue, costTotal);
  const contribution = Math.abs(beforePurchase) <= epsilon ? 0 : beforePurchase;
  const paybackLots = lotsToRecover(investment, contribution);
  const margin = revenue > 0 ? net / revenue * 100 : null;
  const result = {
    plates, surplus, runs, hours, kg, energy, filament, electricity, amortization, maintenance,
    machineAmortization, amsAmortization, accessoriesAmortization, shipping, investment, contribution, paybackLots,
    packaging, labour, fixedFees, variableFees, fabrication, breakEven, suggested, price, revenue,
    costTotal, unitCost: costTotal / quantity, net, netPerPiece: net / quantity, perHour: net / hours, margin,
  };
  if (Object.values(result).some(v => v !== null && (!Number.isFinite(v) || Math.abs(v) > Number.MAX_SAFE_INTEGER / 100)))
    return { error: "Les valeurs saisies dépassent la capacité du simulateur." };
  return result;
}
