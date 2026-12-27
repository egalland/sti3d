import {entry,clock,checkEntry} from "./journal.js";
import {amendJobStock} from "./journalStock.js";

const scale=n=>Math.round(n*1e6);
const amount=n=>Number.isFinite(n)&&n>0&&n<=100000&&scale(n)/1e6===n;
const clean=(v,n)=>typeof v==="string"&&v.trim()&&v.length<=n&&!/[\x00-\x1f]|:\/\//.test(v);
function requireValue(test,msg="Relevé de stock invalide."){if(!test)throw Error(msg)}
const label=s=>[s.slot||"Réserve",s.brand,s.material,s.colorName||s.color].join(" · ");

// Private owner import. Only confirmed successes can be added. Existing balances,
// identity and amounts are checked before any image upload or revision write.
export function reconcile(db,file,now=new Date().toISOString()){
  requireValue(file?.schema==="strate.releve.v1"&&Array.isArray(file.jobs)&&file.jobs.length&&file.jobs.length<=100&&file.spools);
  let next={...db,journal:[...db.journal]};
  const jobs=[],images=[],refs=new Map();
  let added=0,enriched=0,skipped=0;
  function spool(k){
    if(refs.has(k))return refs.get(k);
    requireValue(Object.hasOwn(file.spools,k));
    const ref=file.spools[k];
    requireValue(ref&&Number.isFinite(ref.remaining)&&
      (ref.id||ref.brand&&ref.color||ref.name&&ref.brand||ref.slot));
    const matches=db.spools.filter(s=>!s.archived&&!s.incoming&&!s.unweighed&&
      (!ref.id||ref.id===s.id)&&(!ref.brand||s.brand===ref.brand)&&
      (!ref.color||s.color?.toLowerCase()===ref.color.toLowerCase())&&
      (!ref.name||s.colorName===ref.name)&&(!ref.slot||s.slot===ref.slot)&&
      (!ref.total||s.total===ref.total));
    requireValue(matches.length===1,"Bobine ambiguë ou absente · "+k);
    const s=matches[0];
    requireValue(scale(s.remaining)===scale(ref.remaining),"Solde modifié · "+label(s)+" · "+s.remaining+" g. Actualise le relevé.");
    refs.set(k,s);
    return s;
  }
  for(const item of file.jobs){
    requireValue(item?.status==="success"&&clean(item.title,150)&&/^[a-f0-9]{32}$/.test(item.key)&&
      clean(item.note,1200)&&amount(item.grams)&&/^[1-9]\d{0,2}$/.test(item.plate)&&
      (item.time||item.undated===true)&&(!item.undated||!item.time));
    const code="releve:"+item.key;
    if(next.journal.some(r=>r.reconciliation===code||r.importKey===code)||next.spools.some(s=>s.history.some(h=>h.id===code+":"+s.id||h.jobId===item.key))){
      skipped++;continue;
    }
    const match=r=>item.undated?r.title===item.title:r.date===item.date&&r.time===item.time;
    const matches=next.journal.filter(match);
    const old=matches[0];
    requireValue(matches.length<2&&![...(db.prints||[]),...(db.x2dReview||[])].some(match),"Plusieurs fiches possibles · "+item.title);
    const err="Vérifie la fiche existante · "+item.title;
    if(old){
      requireValue(!old.pending&&!old.undated&&(!old.plate||parseInt(old.plate)===Number(item.plate))&&
        old.g==null&&(!old.estimatedG||old.estimatedG===item.grams)&&
        !next.spools.some(s=>s.history.some(h=>h.journalId===old.id)),err);
    }
    if(item.transfer){
      // An earlier unlinked manual adjustment used the wrong physical reel.
      // Keep that audit trail and record an equal return and withdrawal.
      const {from,to,g,evidence}=item.transfer;
      requireValue(old?.status==="success"&&!old.stockStatus&&!old.reconciliation&&old.title===item.title&&
        clean(evidence,500)&&old.note.includes(evidence)&&amount(g)&&g<=old.estimatedG&&
        old.studioParts?.some(p=>p[1]===g),err);
      const a=spool(from),b=spool(to);
      requireValue(a.id!==b.id);
      const adjustment=s=>{
        if(s.id!==a.id&&s.id!==b.id)return s;
        const delta=s.id===a.id?g:-g, remaining=(scale(s.remaining)+scale(delta))/1e6;
        requireValue(remaining>=0&&remaining<=s.total,"Solde incompatible · "+label(s));
        return {...s,remaining,estimatedStock:true,history:[...s.history,{id:code+":"+s.id,kind:"adjust",at:now,
          date:old.date,delta,text:"Réattribution · "+item.title+" · "+label(a)+" → "+label(b)}]};
      };
      next={...next,spools:next.spools.map(adjustment),journal:next.journal.map(r=>r===old?
        {...old,reconciliation:code,edited:true,note:old.note.replace(evidence,()=>item.note)}:r)};
      jobs.push(item.title+" · "+g+" g · "+label(a)+" → "+label(b));enriched++;continue;
    }
    if(old)requireValue((old.status==="printing"&&old.title===item.previousTitle&&!old.stockStatus||
      old.status==="success"&&old.stockStatus==="review"&&!!old.autoSeq&&!old.edited)&&
      !old.reconciliation&&!/stock déduit/i.test(old.note||""),err);
    requireValue(Array.isArray(item.parts)&&item.parts.length>0&&item.parts.length<=32);
    const amounts=new Map(),parts=[],details=[];
    for(const [k,g,slot] of item.parts){
      const s=spool(k);
      requireValue(amount(g)&&["A1","A2","A3","A4","Ext"].includes(slot));
      amounts.set(s.id,((scale(amounts.get(s.id)||0)+scale(g))/1e6));
      parts.push([s.material,g,slot]);
      details.push((s.colorName||s.color)+" "+g+" g");
    }
    requireValue(item.undated||Number.isSafeInteger(item.minutes)&&item.minutes>0&&item.minutes<86400);
    requireValue(item.estimatedS==null||Number.isSafeInteger(item.estimatedS)&&item.estimatedS>0);
    const row=entry({...old,jobId:old?.jobId||item.key,manualStock:!old?.autoSeq,
      stockStatus:"review",date:item.date,time:item.time||"",undated:!!item.undated,
      title:item.title,origin:old?.origin||(item.undated?"manual":"studio"),
      importKey:old?.importKey||code,status:"success",plate:item.plate,machine:old?.machine||"X2D",
      estimatedG:item.grams,forecastOnly:false,confidence:"high",studioParts:parts,
      display:item.undated?"":clock(item.minutes*60),estimatedS:item.estimatedS||old?.estimatedS||null,
      material:[...new Set(parts.map(p=>p[0]))].join(" + "),
      note:[old?.note,item.note].filter(Boolean).join(" · ")});
    const updated={...row,edited:true,reconciliation:code};
    checkEntry(updated);
    next.journal=old?next.journal.map(r=>r===old?updated:r):[updated,...next.journal];
    next=amendJobStock(next,updated,Object.fromEntries(amounts));
    if(item.png){
      requireValue(typeof item.png==="string"&&item.png.length<=1400000&&/^[a-zA-Z0-9+/]+=*$/.test(item.png),"Vignette invalide.");
      images.push({id:row.id,png:item.png});
    }
    jobs.push(item.title+" · "+details.join(" + "));
    if(old)enriched++;else added++;
  }
  const changes=next.spools.flatMap((s,i)=>s.remaining===db.spools[i].remaining?[]:
    [{label:label(s),before:db.spools[i].remaining,after:s.remaining}]);
  return {db:next,jobs,images,changes,added,enriched,skipped};
}
