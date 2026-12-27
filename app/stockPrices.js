const known = n => Number.isFinite(n) && n >= 0;
const scaled = grams => Math.round(grams * 1e6);

// A slot may have changed hands many times. Sum debits and returns on the
// original reel, even if it is now archived, before applying its purchase price.
function ledger(spools) {
  const index = new Map();
  for (const spool of spools) {
    const balances = new Map();
    for (const event of spool.history || []) {
      if (!event?.journalId) continue;
      const current = balances.get(event.journalId) ?? 0;
      const delta = Number.isFinite(event.delta) ? scaled(event.delta) : NaN;
      balances.set(event.journalId,current-delta);
    }
    for (const [id,amount] of balances) {
      if (amount === 0) continue;
      if (!index.has(id)) index.set(id,[]);
      index.get(id).push({spool,amount});
    }
  }
  return index;
}

// Apply to raw attempts before figure() or summary(). Derived prices belong
// only to this view. The persisted job and its original inputs stay intact.
export function priceJournalRows(db, rows, settings = db.settings) {
  const index = ledger(db.spools || []);
  return rows.map(job=>{
    const movements = index.get(job.id);
    if (!movements?.length || job.origin === "catalog" || job.pending ||
        !["success","cancelled","failed"].includes(job.status)) return job;
    const grams = known(job.g) ? job.g :
      job.status === "success" && !job.forecastOnly ? job.estimatedG : null;
    if (!known(grams)) return job;
    const kg = job.rates?.kg ?? settings?.kg;
    let filamentCost = 0, mass = 0, pricedMass = 0;
    for (const {spool,amount} of movements) {
      if (!Number.isSafeInteger(amount) || amount < 0 || spool.incoming) return job;
      mass += amount;
      const priced = known(spool.price) && known(spool.total) && spool.total > 0;
      if (!priced && !known(kg)) return job;
      if (priced) pricedMass += amount;
      filamentCost += amount / 1e6 * (priced ? spool.price/spool.total : kg/1000);
    }
    // Never extrapolate the relative shares of a stale or incomplete allocation.
    if (!pricedMass || mass !== scaled(grams) || !known(filamentCost)) return job;
    return {...job,filamentCost,filamentSource:pricedMass===mass ? "stock" : "default"};
  });
}
