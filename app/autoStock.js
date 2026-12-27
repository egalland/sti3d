import {linked} from "./ams.js";
// No guess from a model name, a palette or a spool currently in stock.
// The collector must identify every source and account for the whole plate.
const locations = new Set(["A1","A2","A3","A4","Ext"]);
const rgb = value => typeof value === "string" && /^#[a-f\d]{6}$/i.test(value);
const normalized = value => typeof value === "string" ? value.trim().replace(/\s+/g," ").toUpperCase() : "";

// Keep the slicer's six decimal places and the stock ledger's precision.
function micrograms(g) {
  if (!Number.isFinite(g) || g < 0) return null;
  const scaled = g * 1e6, n = Math.round(scaled);
  return Number.isSafeInteger(n) && Math.abs(scaled-n) <= 1e-5 ? n : null;
}

function compatible(spool, part) {
  const material = normalized(spool.material);
  // Studio can report a base polymer for these ordinary commercial finishes.
  // An explicit variant, composite or blend must otherwise match exactly.
  if (material !== part.material &&
      !(part.material === "PLA" && ["PLA BASIC","PLA MATTE"].includes(material)) &&
      !(part.material === "PETG" && ["PETG BASIC","PETG HF"].includes(material))) return false;
  if (!rgb(spool.color)) return false;
  // Teinte exacte du profil validé sur ce chargement par le propriétaire.
  if (linked(spool,part)) return true;
  // Five levels per channel cover small palette discrepancies such as
  // #46A8F9 vs #49AAFA. A larger discrepancy on any channel requires review.
  return [1,3,5].every(i => Math.abs(parseInt(spool.color.slice(i,i+2),16) -
    parseInt(part.color.slice(i,i+2),16)) <= 5);
}

function allocation(job, row) {
  const parts = job.spoolParts;
  if (!Array.isArray(parts) || !parts.length || parts.length > locations.size) return null;
  const bySlot = new Map();
  let sum = 0;
  for (const p of parts) {
    if (!p || !locations.has(p.slot) || bySlot.has(p.slot) || !rgb(p.color) ||
        typeof p.material !== "string" || !/^[a-z][a-z\d ._+-]{0,28}$/i.test(p.material)) return null;
    const amount = micrograms(p.g);
    if (!amount) return null;
    bySlot.set(p.slot,{amount, material:normalized(p.material), color:p.color});
    sum += amount;
  }
  if (sum !== micrograms(job.estimatedG) || sum !== micrograms(row.estimatedG)) return null;
  const expected = new Set(Array.from(bySlot.values(),p=>p.material));
  if (row.material) {
    const declared = new Set(normalized(row.material).split(" + "));
    if (expected.size !== declared.size || [...expected].some(m=>!declared.has(m))) return null;
  }
  return bySlot;
}

export function alreadyCharged(spools, row) {
  return spools.some(s=>s.history?.some(h=>h?.jobId===row.jobId || h?.journalId===row.id));
}

// Build one immutable revision. If any slot is uncertain no reel is charged,
// even if all the other slots matched. A later replay never retries a review.
export function settleAutoStock(spools, row, job, ambiguous) {
  if (job.state !== "FINISH") return {row,spools};
  const review = () => ({row:{...row,stockStatus:"review"},spools});
  if (row.origin !== "lan" || row.partial || row.forecastOnly || row.g != null ||
      job.partial || job.initial || !row.observedS || row.status !== "success") return review();
  return chargeParts(spools,row,job,ambiguous);
}

// Same strict material, colour, amount and provenance checks for history and LAN.
export function chargeParts(spools,row,job,ambiguous){
  const review = () => ({row:{...row,stockStatus:"review"},spools});
  const parts = allocation(job,row);
  if (!parts) return review();
  const studioParts = Array.from(parts, ([slot,p])=>[p.material,p.amount/1e6,slot]);
  row = {...row,studioParts,material:row.material || [...new Set(studioParts.map(p=>p[0]))].join(" + ")};
  const amended = new Map();
  if (ambiguous) return review();
  for (const [slot,p] of parts) {
    const candidates = spools.filter(s=>!s.archived && !s.incoming && s.slot===slot);
    if (candidates.length!==1) return review();
    const s = candidates[0], left = micrograms(s.remaining);
    if (s.unweighed || left==null || left<p.amount || !Number.isFinite(s.total) ||
        s.total<s.remaining || !compatible(s,p)) return review();
    // A replacement or a physical stock correction made while the queue was
    // offline can already include the print. Never debit across that boundary.
    const start = Date.parse(job.historyStart||row.firstSeen);
    if(job.historyStart && (slot==="Ext" ||
       !(Date.parse(s.assignedAt||s.observedAt)<=start) ||
       s.history?.some(h=>h.kind==="slot"&&Date.parse(h.at)>start))) return review();
    if ((s.assignedAt != null && !(Date.parse(s.assignedAt) <= start)) ||
        s.date > row.date || Date.parse(s.observedAt)>start || s.history?.some(h=>
        ["adjust","initial","purchase"].includes(h?.kind) &&
        (h.at?.length>10 ? Date.parse(h.at)>start : h.date>row.date))) return review();
    const event = {
      id:"x2d:"+row.jobId+":"+slot, kind:"journal", journalId:row.id, jobId:row.jobId,
      date:row.date, at:row.lastSeen, delta:-p.amount/1e6,
      text:[row.time,row.title,row.plate && "Plateau "+row.plate].filter(Boolean).join(" · ")
    };
    amended.set(s,{...s,estimatedStock:true,remaining:(left-p.amount)/1e6,history:[...(s.history||[]),event]});
  }
  return {row:{...row,stockStatus:"debited"},spools:spools.map(s=>amended.get(s) || s)};
}
