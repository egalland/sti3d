import {attempts, figure, isDone} from "./journal.js";
import {priceJournalRows} from "./stockPrices.js";

const known = n => Number.isFinite(n) && n >= 0;
const expenses = ["filament","electricity","maintenance","machine","ams","accessories"];

function materialCost(job, grams, kg) {
  if (job.origin === "catalog" && known(job.filamentCost) &&
      (job.status === "success" || known(job.g)))
    return {filament:job.filamentCost,source:"saved"};
  if (known(grams) && ["stock","default"].includes(job.filamentSource) && known(job.filamentCost))
    return {filament:job.filamentCost,source:job.filamentSource};
  return known(grams) && known(kg) ? {filament:grams*kg/1000,source:"default"} : {filament:null,source:"unknown"};
}

// Charge only the part of this job that precedes the end of each lifetime.
// The difference between cumulative amounts avoids rounding cents per job.
function depreciation(price, lifetime, start, duration) {
  if (price === 0) return 0;
  if (!known(price) || !known(lifetime) || lifetime === 0) return null;
  const limit = lifetime * 3600;
  if (start >= limit) return 0;
  if (!known(duration)) return null;
  return price * Math.min(1,(start+duration)/limit) - price * (start/limit);
}

function sum(values) {
  const amounts = values.filter(known);
  return amounts.length ? amounts.reduce((a,b)=>a+b,0) : null;
}

export function costHistory(db, settings = db.settings) {
  const completed = attempts(db).filter(job=>isDone(job) && (!settings.since || job.date>=settings.since));
  // attempts() orders by workshop date and time, most recent first.
  let seconds = 0;
  const rows = priceJournalRows(db,completed,settings).reverse().map(job=>{
    const info = figure(job,settings);
    const elapsed = known(info.elapsed) ? info.elapsed : null;
    const grams = known(job.g) ? job.g : info.projectedMaterial ? job.estimatedG : null;
    const {filament,source} = materialCost(job,grams,job.rates?.kg ?? settings.kg);
    const energyEstimated = !known(job.kwh) && known(info.estimatedKwh);
    const energy = known(job.kwh) ? job.kwh : energyEstimated ? info.estimatedKwh : null;
    const electricity = known(info.energyCost) ? info.energyCost : null;
    const maintenance = settings.maintenance===0 ? 0 : elapsed!==null && known(settings.maintenance)
      ? elapsed/3600*settings.maintenance : null;
    const machine = depreciation(settings.machine, settings.lifetime, seconds, elapsed);
    const ams = depreciation(settings.ams ?? 0, settings.amsLifetime ?? settings.lifetime, seconds, elapsed);
    const accessories = depreciation(settings.accessories ?? 0, settings.lifetime, seconds, elapsed);
    seconds += elapsed ?? 0;
    const costs = {filament,electricity,maintenance,machine,ams,accessories};
    const complete = expenses.every(k=>known(costs[k]));
    const total = elapsed===null && filament===null && electricity===null ? null : sum(Object.values(costs));
    // An included AMS contributes zero even when the printer's hours are unknown.
    // That zero alone does not establish a cost for the equipment.
    const equipment=[machine,ams,accessories];
    const amortization=equipment.every(known)||equipment.some(n=>n>0)?sum(equipment):null;
    return {...info,elapsed,grams,energy,energyEstimated,...costs,amortization,total,complete,source};
  }).reverse();
  const totals = {
    count:rows.length,
    completeCount:rows.filter(r=>r.complete).length,
    stockCount:rows.filter(r=>r.source==="stock").length,
    energyEstimatedCount:rows.filter(r=>r.energyEstimated).length
  };
  for (const key of ["elapsed","grams","energy",...expenses,"amortization","total"]) totals[key]=sum(rows.map(r=>r[key]));
  // Summing hundreds of fractional charges in reverse order can overshoot
  // the purchase price by a few floating-point units. Cap the aggregate too.
  if (known(totals.elapsed)) {
    totals.machine = depreciation(settings.machine, settings.lifetime, 0, totals.elapsed);
    totals.ams = depreciation(settings.ams ?? 0, settings.amsLifetime ?? settings.lifetime, 0, totals.elapsed);
    totals.accessories = depreciation(settings.accessories ?? 0, settings.lifetime, 0, totals.elapsed);
    totals.total = sum(expenses.map(k=>totals[k]));
  }
  return {rows,totals};
}
