// Seules les métadonnées d'une impression observée entrent dans le journal.
import { checkEntry, entry, localTime, clock } from "./journal.js";
import { alreadyCharged, settleAutoStock } from "./autoStock.js";
import { coveredByCloud } from "./bambuHistory.js";

const localDate = new Intl.DateTimeFormat("sv-SE", { timeZone:"Europe/Paris", year:"numeric", month:"2-digit", day:"2-digit" });
const states = { RUNNING:"printing", PAUSE:"printing", PREPARE:"printing", SLICING:"printing", INIT:"printing",
  FINISH:"success", CANCELLED:"cancelled", FAILED:"failed", UNKNOWN:"unknown" };
const safe = (s,max) => typeof s === "string" && s.length <= max && !/[\u0000-\u001f]/.test(s);
const fold = s => s.normalize("NFD").toLowerCase().replace(/[\u0300-\u036f]/g,"").replace(/[^a-z0-9]/g,"");
function observation(j) {
  if (!j || !safe(j.id,32) || !/^[0-9a-f]{32}$/.test(j.id) || !safe(j.name,150) ||
      !safe(j.plate,8) || !/^\d*$/.test(j.plate) || !Object.hasOwn(states,j.state) ||
      !Number.isSafeInteger(j.seq) || j.seq < 1 || typeof j.partial !== "boolean" ||
      !Number.isSafeInteger(j.observedS) || j.observedS<0 ||
      ![j.firstSeen,j.lastSeen].every(t=>safe(t,35) && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|\+00:00)$/.test(t) && Number.isFinite(Date.parse(t))) ||
      j.observedS*1000 > Date.parse(j.lastSeen)-Date.parse(j.firstSeen)+999)
    throw Error("Observation X2D invalide.");
  const status=states[j.state];
  const full=status==="success" && !j.partial && j.observedS>0;
  const dated=new Date(j.firstSeen);
  const row=entry({
    id:"x2d:"+j.id, jobId:j.id, origin:"lan", title:j.name.trim() || "Impression X2D", status,
    date:localDate.format(dated), time:localTime(dated), plate:j.plate, machine:"X2D",
    autoSeq:j.seq, firstSeen:j.firstSeen,lastSeen:j.lastSeen,partial:j.partial||!j.observedS && status!=="printing",
    observedS:j.observedS,
    ...(full && Number.isFinite(j.estimatedG) && j.estimatedG>0 && j.estimatedG<100000 ?
      { estimatedG:j.estimatedG, confidence:"high", material:safe(j.material,50)?j.material:"",
        forecast:Number.isSafeInteger(j.estimatedS) && j.estimatedS>0 ? clock(j.estimatedS) : "" } : {})
  });
  return status==="success" && !full ? {...row,stockStatus:"review"} : row;
}
function candidate(rows, next) {
  // A l'association, un travail déjà commencé peut avoir été consigné à la main.
  // Une durée prévue aide à limiter la fenêtre, sans jamais servir de durée réelle.
  const minute=r=>Date.parse(r.date+"T"+r.time+":00Z")/60000;
  return rows.filter(r=>{
    const lead=minute(next)-minute(r);
    return !r.jobId && r.status==="printing" && (!r.plate||!next.plate||r.plate===next.plate) &&
      lead>=-2 && lead<=(r.estimatedS ? r.estimatedS/60+120 : 720);
  });
}
function apply(old, next) {
  const historical=old.origin!=="lan";
  const progress={ jobId:next.jobId, autoSeq:next.autoSeq, partial:old.partial || next.partial, observedS:next.observedS,
    firstSeen:next.firstSeen, lastSeen:next.lastSeen, status:next.status,
    ...(next.stockStatus ? {stockStatus:next.stockStatus} : {}) };
  if(historical) return checkEntry({...old,...progress});
  return checkEntry({...old,...progress,
    title:next.title==="Impression X2D" ? old.title : next.title, plate:next.plate || old.plate,
    ...(next.estimatedG!=null && old.estimatedG==null && old.g==null ?
      { estimatedG:next.estimatedG, confidence:"high", material:old.material||next.material, estimatedS:old.estimatedS??next.estimatedS } : {}) });
}

export function mergeAuto(db, jobs) {
  if(!Array.isArray(jobs) || jobs.length>32) throw Error("Lot X2D invalide.");
  const rows=[...(db.journal||[])], review=[...(db.x2dReview||[])];
  let changed=false, spools=db.spools||[];
  for(const j of jobs) {
    const next=observation(j);
    const i=rows.findIndex(r=>r.jobId===j.id);
    if(i<0 && coveredByCloud(db,next)) continue;
    if((db.prints||[]).some(p=>p.jobId===j.id)) continue;
    // A prior import or manual record may predate job IDs. Preserve an exact
    // historical match and withhold stock for ambiguous same-minute records.
    // Distinct IDs on two actual short runs remain distinct.
    const older=[...rows,...(db.prints||[])].filter(r=>(!r.jobId||r.manualStock) && r.date===next.date && r.time===next.time &&
      (!r.plate || !next.plate || String(r.plate).split(" ")[0]===next.plate));
    if(i<0 && (older.some(r=>r.manualStock && r.status==="success") || rows.some(r=>r.id===next.id) || alreadyCharged(spools,next) ||
        older.some(r=>r.status!=="printing" && fold(j.name) && r.title && fold(j.name)===fold(r.title)))) continue;
    function settle(row) {
      const ambiguous = older.length>0 || db.stockOpening?.through>row.date ||
        (i>=0 && alreadyCharged(spools,row)) ||
        rows.some(r=>r.jobId!==row.jobId && r.firstSeen && Date.parse(r.firstSeen)===Date.parse(row.firstSeen));
      const result=settleAutoStock(spools,row,j,ambiguous);
      spools=result.spools;
      return checkEntry(result.row);
    }
    if(i>=0) {
      const r=rows[i];
      if(r.edited || !r.autoSeq || r.autoSeq>=next.autoSeq || r.firstSeen!==j.firstSeen ||
          Date.parse(r.lastSeen)>Date.parse(next.lastSeen) || r.observedS>next.observedS ||
          (r.status!=="printing" && !(r.status==="failed" && next.status==="cancelled"))) continue;
      rows[i]=settle(apply(r,next));
    } else {
      const k=review.findIndex(r=>r.jobId===j.id);
      if(k>=0) {
        if(review[k].autoSeq>=next.autoSeq) continue;
        review[k]={...next,possible:review[k].possible};
      } else {
        const overlap=j.initial && j.partial ? candidate(rows,next) : [];
        const prior=overlap[0];
        if(!prior) rows.unshift(settle(next));
        else if(overlap.length===1 && !prior.edited && j.name && fold(j.name)===fold(prior.title))
          rows[rows.indexOf(prior)]=apply(prior,next);
        else review.push({...next,possible:overlap.map(r=>r.id)});
      }
    }
    changed=true;
  }
  return changed ? {...db,journal:rows,spools,...(review.length?{x2dReview:review}:{})} : db;
}

export function resolveReview(db, jobId, targetId) {
  const item=db.x2dReview.find(r=>r.jobId===jobId);
  if(!item) throw Error("Observation introuvable.");
  const {possible,...next}=item;
  const rows=[...db.journal];
  if(targetId) {
    const i=rows.findIndex(r=>r.id===targetId && possible.includes(targetId));
    if(i<0 || rows[i].jobId || rows[i].edited || rows[i].status!=="printing") throw Error("Cette ligne a changé.");
    rows[i]=apply(rows[i],next);
  } else rows.unshift(checkEntry(next));
  return {...db,journal:rows,x2dReview:db.x2dReview.filter(r=>r!==item)};
}

// L'accusé local est envoyé uniquement après sauvegarde conditionnelle ou
// relecture d'une révision contenant déjà ces identifiants.
export async function syncQueue({local,load,write,allowed=()=>true,onSaved=()=>{}}) {
  const snapshot=await local("/v1/queue");
  if(snapshot?.schema!=="strate.queue.v1" || !Array.isArray(snapshot.jobs)) throw Error("Agent incompatible.");
  if(!snapshot.jobs.length || !allowed()) return snapshot;
  const latest=await load();
  if(!latest?.rev || !allowed()) return snapshot;
  const db=mergeAuto(latest.db,snapshot.jobs);
  const rev=db!==latest.db ? await write(db,latest.rev) : latest.rev;
  if(!Number.isSafeInteger(rev) || rev<latest.rev || (db!==latest.db && rev!==latest.rev+1))
    throw Error("Sauvegarde non confirmée.");
  onSaved({db,rev});
  await local("/v1/ack",snapshot.jobs.map(j=>[j.id,j.seq]));
  return {...snapshot,pending:Math.max(0,snapshot.pending-snapshot.jobs.length),lastSync:new Date().toISOString()};
}
