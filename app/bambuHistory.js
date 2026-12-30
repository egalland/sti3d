import {entry,clock,checkEntry,localTime,platePNG} from "./journal.js";
import {storeFile} from "./data.js";

import {chargeParts,alreadyCharged} from "./autoStock.js";

const day=86400000;
const maxPreview=250*1024;
const needsPreview=row=>!row.preview||row.previewFromClip===true;
const paris=new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Paris",year:"numeric",month:"2-digit",day:"2-digit"});
const uuid=/^[a-f0-9]{32}$/;
const utc=s=>typeof s==="string"&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString()===s;
const normalized=s=>String(s||"").normalize("NFD").toLowerCase().replace(/[\u0300-\u036f]/g,"").replace(/[^a-z0-9]/g,"");
const pno=v=>String(v||"").match(/^\d+/)?.[0]||"";
const minute=r=>Date.parse(r.date+"T"+r.time+":00Z")/60000;
const matchingPlate=(a,b)=>!pno(a.plate)||!pno(b.plate)||pno(a.plate)===pno(b.plate);
export const cloudOnly=r=>r?.id?.startsWith("bambu:")===true;

export function historySince(db,now=Date.now()){
  // La première lecture reprend la dernière journée consignée. Ensuite, recouvrir
  // deux jours pour récupérer une clôture publiée après la remise en marche.
  const prior=db.bambuSync;
  // A user-triggered import also checks older gaps, even after a more recent LAN print.
  if(db.bambuRequest)return Math.max(Date.UTC(2020,0,1),now-30*day);
  if(utc(prior?.at)&&Number.isSafeInteger(prior.from))
    return Math.max(Date.UTC(2020,0,1),Math.min(prior.from,now),Math.min(now,Date.parse(prior.at))-2*day);
  const today=paris.format(now);
  const recent=(db.journal||[]).filter(r=>!r.undated&&r.origin!=="lan"&&r.date<=today&&r.date>="2020-01-01")
    .map(r=>r.date).sort().at(-1);
  // Marge d'une heure au changement d'heure, puis filtrage au jour de Paris.
  return recent?Date.parse(recent+"T00:00:00Z")-2*3600000:Date.UTC(2020,0,1);
}

function asRow(t,now){
  if(!t||typeof t.id!=="string"||!uuid.test(t.id)||!utc(t.start)||!utc(t.end)||Date.parse(t.start)<Date.UTC(2020,0,1)||
      Date.parse(t.end)>now+300000||!(Date.parse(t.end)>Date.parse(t.start))||Date.parse(t.end)-Date.parse(t.start)>60*day||
      !["success","stopped"].includes(t.outcome)||typeof t.plate!=="string"||!/^(?:[1-9]\d{0,2})?$/.test(t.plate)||
      ![t.name,t.material].every(s=>typeof s==="string"&&!/[\u0000-\u001f]|:\/\//.test(s))||
      !t.name.trim()||t.name.length>150||t.material.length>64||
      (t.grams!=null&&(!Number.isFinite(t.grams)||t.grams<=0||t.grams>=100000)))throw Error("format");
  const success=t.outcome==="success";
  const seconds=Math.round((Date.parse(t.end)-Date.parse(t.start))/1000);
  // Le temps Bambu est un intervalle fourni par l'historique, jamais une observation LAN.
  return entry({id:"bambu:"+t.id,importKey:"bambu:"+t.id,jobId:t.id,origin:"studio",machine:"X2D",
    autoSeq:1,observedS:0,partial:true,firstSeen:t.start,lastSeen:t.end,
    date:paris.format(new Date(t.start)),time:localTime(t.start),plate:t.plate,title:t.name,
    status:success?"success":"unknown",display:success&&seconds?clock(seconds):"",
    material:t.material,estimatedG:success?t.grams:null,confidence:success&&t.grams?"high":null,
    ...(success?{stockStatus:"review"}:{note:"Arrêt signalé par Bambu. Annulation ou échec à préciser."})});
}

function hits(r,n){
  if(cloudOnly(r)||!matchingPlate(r,n))return false;
  const start=Date.parse(n.firstSeen),end=Date.parse(n.lastSeen);
  if(r.firstSeen){
    const first=Date.parse(r.firstSeen),last=Date.parse(r.lastSeen);
    // Le premier relevé peut se situer au milieu du travail en cas de réveil du PC.
    if(first>=start&&first<end)return true;
    if(last>start&&first<end)return true;
    return Math.abs(first-start)<90000 && first<end && last>=start && normalized(r.title)===normalized(n.title);
  }
  if(!r.time)return false;
  const delta=Math.abs(minute(r)-minute(n));
  return delta===0 || (delta<=10&&normalized(r.title)===normalized(n.title));
}

export function coveredByCloud(db,n){
  return (db.journal||[]).some(r=>cloudOnly(r)&&matchingPlate(n,r)&&
    (Date.parse(n.firstSeen)>=Date.parse(r.firstSeen)&&Date.parse(n.firstSeen)<Date.parse(r.lastSeen)||
      (Date.parse(n.firstSeen)<Date.parse(r.firstSeen)&&Date.parse(n.lastSeen)>Date.parse(r.firstSeen)&&normalized(n.title)===normalized(r.title))));
}

function complete(old,n){
  const success=n.status==="success";
  const fillWeight=success&&n.estimatedG!=null&&old.g==null&&old.estimatedG==null;
  const needsStock=success&&!old.stockStatus&&!old.edited;
  return checkEntry({...old,
    status:n.status,display:success?old.display||n.display:"",
    ...(old.status==="printing"&&old.plannedDisplay?{plannedDisplay:old.plannedDisplay}:{}),
    ...(fillWeight?{estimatedG:n.estimatedG,confidence:"high"}:{}),
    ...(success&&old.estimatedG!=null?{forecastOnly:false}:{}),
    material:old.material||n.material,note:success?old.note:[old.note,n.note].filter(Boolean).join(" · "),
    ...(!old.autoSeq&&!old.jobId?{jobId:n.jobId,autoSeq:1,firstSeen:n.firstSeen,lastSeen:n.lastSeen,partial:true,observedS:0}:{}),
    ...(needsStock&&(!old.jobId||old.autoSeq)?{stockStatus:"review"}:{}),
    bambuHistory:true});
}

// Le rattachement des médias est indépendant de l’imputation du filament.
// Une date et une heure saisies à la minute ne suffisent pas à identifier un tirage.
function mediaMatch(row,n,items){
  if(!matchingPlate(row,n)||row.bambuRef&&row.bambuRef!==n.jobId||
     row.bambuImageRef&&row.bambuImageRef!==n.jobId)return false;
  if(items.some(other=>other!==n&&(other.jobId===n.jobId||hits(row,other))))return false;
  if(cloudOnly(row))return row.id===n.id&&row.jobId===n.jobId;
  if(row.bambuImageRef===n.jobId||row.bambuRef===n.jobId||row.jobId===n.jobId)return true;
  if(row.origin!=="lan"||!hits(row,n))return false;
  const sameTitle=normalized(row.title)&&normalized(row.title)===normalized(n.title);
  const sameStart=Math.abs(Date.parse(row.firstSeen)-Date.parse(n.firstSeen))<90000;
  const sameEnd=Math.abs(Date.parse(row.lastSeen)-Date.parse(n.lastSeen))<90000;
  const lateStart=row.partial&&Date.parse(row.firstSeen)>=Date.parse(n.firstSeen)&&Date.parse(row.firstSeen)<Date.parse(n.lastSeen);
  return sameEnd&&(sameStart||sameTitle&&lateStart);
}

export function mergeBambu(db,result,since,now=Date.now(),previews=null){
  if(!result?.ok||!Array.isArray(result.jobs)||result.jobs.length>600||
     !Number.isSafeInteger(result.ignored)||result.ignored<0||!Number.isSafeInteger(since))throw Error("format");
  const rows=[...(db.journal||[])],seen=new Set(db.bambuSync?.seen||[]);
  const archive=[...(db.prints||[]),...(db.x2dReview||[])];
  const pending=[], stats={added:0,completed:0,known:0,review:result.ignored};
  let spools=db.spools||[];
  const byId=new Map(result.jobs.map(t=>[t?.id,t]));
  function withFilaments(row,n) {
    const parts=byId.get(n.jobId)?.parts;
    if(!n.estimatedG||row.status!=="success"||row.studioParts||row.manualStock||row.reconciliation||
       !row.autoSeq||row.stockStatus!=="review"||row.g!=null||row.forecastOnly||row.edited||
       (row.estimatedG!=null&&row.estimatedG!==n.estimatedG)||alreadyCharged(spools,row)||
       (row.jobId!==n.jobId&&alreadyCharged(spools,n))||
       db.stockOpening?.through>=n.date||/stock déduit/i.test(row.note||""))return row;
    const updated=row.estimatedG==null
      ? checkEntry({...row,estimatedG:n.estimatedG,confidence:"high",material:row.material||n.material})
      : row;
    if(!Array.isArray(parts)||!parts.length)return updated;
    const r=chargeParts(spools,updated,{historyStart:n.firstSeen,spoolParts:parts,estimatedG:n.estimatedG},false);
    spools=r.spools;
    return r.row.studioParts?checkEntry(r.row):updated;
  }
  const items=result.jobs.map(t=>asRow(t,now)).sort((a,b)=>a.firstSeen.localeCompare(b.firstSeen));
  function linkMedia(old,n){
    if(!mediaMatch(old,n,items))return;
    const index=rows.findIndex(r=>r.id===old.id);
    const row=rows[index];
    if(!row||row.status==="printing"||(row.status==="success")!==(n.status==="success")||
       rows.some(r=>r!==row&&(r.bambuImageRef===n.jobId||r.bambuRef===n.jobId)))return;
    if(!row.bambuImageRef)rows[index]={...row,bambuImageRef:n.jobId};
    const png=byId.get(n.jobId)?.previewPng;
    if(needsPreview(row)&&previews&&previews.size<20&&typeof png==="string"&&png.length>0&&png.length<=4*Math.ceil(maxPreview/3))
      previews.set(row.id,png);
  }
  function enrich(old,n){
    // Un travail LAN conserve son propre identifiant. Un simple chevauchement
    // ne suffit pas pour lui attribuer des grammes communiqués plus tard.
    const exact=old.id===n.id&&old.jobId===n.jobId&&old.firstSeen===n.firstSeen&&old.lastSeen===n.lastSeen;
    // Le nom envoyé par Studio peut différer du titre du modèle. Dans ce cas
    // les deux bornes de la tâche doivent coïncider.
    const sameStart=Math.abs(Date.parse(old.firstSeen)-Date.parse(n.firstSeen))<90000;
    const sameName=normalized(old.title)&&normalized(old.title)===normalized(n.title);
    const lan=old.origin==="lan"&&(!old.bambuRef||old.bambuRef===n.jobId)&&
      (sameName||(!old.partial&&sameStart&&(!seen.has(n.jobId)||old.bambuRef===n.jobId)))&&
      Math.abs(Date.parse(old.lastSeen)-Date.parse(n.lastSeen))<90000&&hits(old,n)&&
      !items.some(other=>other!==n&&hits(old,other));
    const next=(exact||lan)&&matchingPlate(old,n)?withFilaments(old,n):old;
    if(next===old)stats.known++;
    else{rows[rows.indexOf(old)]=next;stats.completed++}
    // Si les deux titres diffèrent, retenir la correspondance initiale tant que
    // la ventilation manque. Une relecture ne peut pas la deviner a posteriori.
    if(lan&&!sameName&&!old.bambuRef&&!old.edited&&!old.manualStock&&!old.reconciliation&&
       old.status==="success"&&n.status==="success"&&next.stockStatus==="review"&&
       !next.studioParts&&next.g==null&&!next.forecastOnly&&!alreadyCharged(spools,next))
      rows[rows.indexOf(next)]={...next,bambuRef:n.jobId};
  }
  for(const n of items){
    if(Date.parse(n.lastSeen)<since)continue;
    const candidates=[...rows,...archive].filter(r=>r.jobId===n.jobId||r.id===n.id||hits(r,n));
    const old=candidates[0];
    if(seen.has(n.jobId)||candidates.some(r=>r.jobId===n.jobId||r.id===n.id)){
      // L'absence de la ligne peut résulter d'une suppression volontaire.
      if(candidates.length===1&&rows.includes(old)){
        enrich(old,n);
        linkMedia(old,n);
      }
      else stats.known++;
      seen.add(n.jobId);continue;
    }
    if(candidates.length>1 || (old&&archive.includes(old)&&old.possible)){
      pending.push(n);continue;
    }
    if(old){
      const inProgress=old.status==="printing"||old.status==="unknown"&&old.origin==="lan";
      const exact=old.time===n.time&&old.date===n.date;
      if(inProgress&&!old.edited&&rows.includes(old)&&
        (exact||normalized(old.title)===normalized(n.title)||old.firstSeen&&Date.parse(old.firstSeen)>=Date.parse(n.firstSeen)&&Date.parse(old.firstSeen)<Date.parse(n.lastSeen))){
        rows[rows.indexOf(old)]=withFilaments(complete(old,n),n);stats.completed++;
      }else if(old.origin==="lan"&&old.status==="success"&&rows.includes(old)&&!old.edited&&old.stockStatus==="review"){
        enrich(old,n);
      }else if(inProgress&&old.edited){
        pending.push(n);continue;
      }else if(old.edited||!inProgress){
        stats.known++;
      }else{pending.push(n);continue;}
    }else{
      rows.unshift(withFilaments(n,n));stats.added++;
    }
    if(!old||!archive.includes(old))linkMedia(old||n,n);
    seen.add(n.jobId);
  }
  stats.review+=pending.length;
  const sync={at:new Date(now).toISOString(),from:db.bambuSync?.from??since,
    ...stats,seen:[...seen].slice(-4096),conflicts:pending.slice(0,40).map(r=>({name:r.title,date:r.date,time:r.time}))};
  return {...db,spools,journal:rows,bambuSync:sync,bambuRequest:null,bambuIssue:null};
}

function previewedJobs(db){
  const known=new Set();
  for(const row of db.journal||[]){
    if(needsPreview(row))continue;
    const ref=row.bambuImageRef||row.bambuRef||(cloudOnly(row)&&row.jobId);
    if(typeof ref==="string"&&uuid.test(ref))known.add(ref);
  }
  return [...known].slice(0,4096);
}

async function savePreview(png){
  try{
    if(png.length%4||!/^[a-z0-9+/]+={0,2}$/i.test(png))return null;
    const bytes=Uint8Array.from(atob(png),c=>c.charCodeAt(0));
    if(bytes.length<24||bytes.length>maxPreview)return null;
    const header=new DataView(bytes.buffer);
    if(header.getUint32(16)>320||header.getUint32(20)>320)return null;
    const blob=await platePNG(new Blob([bytes]));
    return await storeFile(blob,"plateau.png");
  }catch{
    // Un PNG illisible ou un envoi refusé sera repris avec le prochain historique.
    return null;
  }
}

// Un nouveau chargement est obligatoire après le trajet vers MakerWorld.
// Une modification faite dans l'intervalle reste prioritaire.
export async function recoverHistory({load,write,allowed,read,initial,deep=false,at=Date.now()}){
  const since=historySince(deep?{...initial,bambuRequest:true}:initial,at);
  const result=await read(since,previewedJobs(initial));
  if(!result?.ok)throw Error(result?.error||"extension");
  const uploaded=new Map();
  for(let i=0;i<2;i++){
    const fresh=await load();
    if(!fresh?.rev||!allowed())throw Error("busy");
    if(!deep&&Date.parse(fresh.db.bambuSync?.at)>=at&&!fresh.db.bambuRequest)return fresh;
    const previews=new Map();
    const db=mergeBambu(fresh.db,result,since,at,previews);
    // Ne jamais écrire les octets bruts dans le coffre JSON. Une relecture
    // après conflit recalcule les associations et réutilise les fichiers envoyés.
    for(const [id,png] of previews){
      if(!allowed())throw Error("busy");
      if(!uploaded.has(png))uploaded.set(png,await savePreview(png));
      const preview=uploaded.get(png);
      if(!preview)continue;
      const index=db.journal.findIndex(r=>r.id===id);
      const {previewFromClip,...row}=db.journal[index];
      db.journal[index]={...row,preview};
      db.bambuSync.previews=(db.bambuSync.previews||0)+1;
    }
    if(!allowed())throw Error("busy");
    db.bambuSync.mode=deep||initial.bambuRequest?"manual":"auto";
    if(fresh.db.bambuRequest&&fresh.db.bambuRequest!==initial.bambuRequest)db.bambuRequest=fresh.db.bambuRequest;
    try{
      const rev=await write(db,fresh.rev);
      if(rev!==fresh.rev+1)throw Error("save");
      return {db,rev};
    }catch{if(i===1)throw Error("save")}
  }
}
