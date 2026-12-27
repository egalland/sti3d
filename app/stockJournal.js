// Explicit, one-time opening balance for the set of spools observed in Studio.
// Work in centigrams. Replaying a snapshot must never charge a print twice.
export function estimateStock(db) {
  if (db.stockOpening || !db.spools?.length) return null;
  const slots = new Map();
  for (const s of db.spools) {
    if (!s.observedAt || s.archived || !s.slot || !s.unweighed || s.remaining != null ||
        (s.total != null && s.total !== 1000) || s.history?.length || slots.has(s.slot) ||
        s.id !== "studio:1:" + s.slot) return null;
    slots.set(s.slot, {spool:s, used:0, events:[]});
  }
  const jobs = (db.journal || []).filter(r => r.status === "success" && !r.pending &&
      !r.stockStatus && !r.partial && !r.autoSeq && !r.forecastOnly && r.studioParts?.length).sort((a,b) =>
      (a.date+(a.time||"")).localeCompare(b.date+(b.time||"")));
  if (!jobs.length) return null;
  let used = 0;
  const seen = new Set();
  for (const r of jobs) {
    if (seen.has(r.id)) return null;
    seen.add(r.id);
    const amounts = new Map();
    let sum = 0;
    for (const [mat,g,source] of r.studioParts) {
      const slot = source.toLowerCase() === "ext" ? "Ext" : source;
      const item = slots.get(slot);
      if (!item || !Number.isFinite(g) || g < 0 ||
          item.spool.material.toUpperCase().split(/\s/)[0] !== mat.toUpperCase().split(/\s/)[0]) return null;
      const cg = Math.round(g * 100);
      sum += cg;
      amounts.set(slot, (amounts.get(slot) || 0) + cg);
    }
    const grams = r.g ?? r.estimatedG;
    if (!Number.isFinite(grams) || sum !== Math.round(grams*100)) return null;
    used += sum;
    for (const [slot,cg] of amounts) {
      if (!cg) continue;
      const item = slots.get(slot);
      item.used += cg;
      if (item.used > 100000) return null;
      const time = r.time || "";
      item.events.push({
        id: "opening:" + item.spool.id + ":" + r.id,
        kind:"journal", journalId:r.id, date:r.date, at:r.date+"T"+(time || "00:00"),
        delta: -cg/100, text:[time,r.title,r.plate && "Plateau "+r.plate].filter(Boolean).join(" · ")
      });
    }
  }
  const date = jobs[0].date;
  const spools = Array.from(slots.values(), ({spool,used:cg,events}) => ({
    ...spool, total:1000, remaining:(100000-cg)/100, unweighed:false, estimatedStock:true,
    history:[{id:"opening:"+spool.id,kind:"initial",date,at:date,delta:1000,text:"Poids initial estimé"},...events]
  }));
  const opening = {count:jobs.length, used:used/100, date, through:jobs.at(-1).date};
  return {db:{...db,spools,stockOpening:opening}, ...opening};
}
