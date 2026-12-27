// Link only movements recorded for this particular automatic observation.
// The one-time historical balance is independent of later corrections.
const scaled = n => Math.round(n*1e6);
export function debits(db, row) {
  if (!row?.stockStatus || (!row.autoSeq && !row.manualStock) || !row.jobId) return {};
  const amounts = {};
  for (const s of db.spools) {
    const n=(s.history||[]).filter(h=>h.journalId===row.id && h.jobId===row.jobId)
      .reduce((n,h)=>n-scaled(h.delta),0);
    if (n>0) amounts[s.id]=n/1e6;
  }
  return amounts;
}

export function amendJobStock(db, prev, values) {
  if(!prev?.stockStatus || (!prev.autoSeq && !prev.manualStock) || !prev.jobId) return db;
  const row=db.journal.find(r=>r.id===prev.id);
  if(row && row.jobId!==prev.jobId) throw Error("La tâche a changé.");
  const old=debits(db,prev);
  if(prev.stockStatus==="debited" && !Object.keys(old).length)
    throw Error("Mouvements de stock introuvables. Vérifie l’historique des bobines.");
  const wanted=new Map();
  let sum=0;
  if(row?.status==="success") {
    for(const [id,value] of Object.entries(values)) {
      if(value==null || value==="") continue;
      const n=scaled(Number(value));
      if(!Number.isSafeInteger(n) || n<0) throw Error("Vérifie les grammes à déduire.");
      if(!n) continue;
      const s=db.spools.find(s=>s.id===id);
      if(!s || s.incoming || s.unweighed || (s.archived && !old[id]))
        throw Error("Bobine indisponible pour cette tâche.");
      wanted.set(id,n);
      sum+=n;
    }
    const total=row.g ?? (!row.forecastOnly ? row.estimatedG : null);
    if(sum && (total==null || scaled(total)!==sum))
      throw Error("La somme des bobines doit correspondre au poids mesuré ou, à défaut, à l’estimation retenue.");
  }
  const spools=db.spools.map(s=>{
    const delta=scaled(old[s.id]||0)-(wanted.get(s.id)||0);
    if(!delta) return s;
    const left=scaled(s.remaining)+delta;
    if(s.incoming || s.unweighed || s.remaining==null || left<0 || left>scaled(s.total))
      throw Error("Quantité incompatible avec le stock de "+(s.colorName || s.material)+". Vérifie les mouvements de la bobine.");
    const event={id:crypto.randomUUID(),kind:"journal",journalId:prev.id,jobId:prev.jobId,
      at:new Date().toISOString(),date:row?.date || prev.date,delta:delta/1e6,
      text:(row?(prev.stockStatus==="review"&&delta<0?"Impression · ":"Correction · "):"Suppression · ")+(row?.title||prev.title)};
    return {...s,remaining:left/1e6,estimatedStock:s.estimatedStock||!!(delta<0 && row?.g==null),
      history:[...s.history,event]};
  });
  return {...db,spools,journal:db.journal.map(r=>r===row ? {...r,stockStatus:sum?"debited":"review"} : r)};
}
