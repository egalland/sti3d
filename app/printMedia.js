import {localTime,seconds} from "./journal.js";

const paris=new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Paris",year:"numeric",month:"2-digit",day:"2-digit"});
const minute=(date,time)=>Date.parse(date+"T"+time+":00Z")/1000;
const clockMinute=t=>minute(paris.format(t*1000),localTime(t*1000));
const norm=s=>String(s||"").normalize("NFD").toLowerCase().replace(/[\u0300-\u036f]/g,"").replace(/[^a-z0-9]/g,"");
const titleMatch=(a,b)=>{
  const x=norm(a),y=norm(b);
  return x.length>=5&&y.length>=5&&(x===y||Math.min(x.length,y.length)>=10&&(x.includes(y)||y.includes(x)));
};
const refOf=r=>r.bambuImageRef||r.bambuRef||(r.id.startsWith("bambu:")?r.jobId:"");
export function validItem(x){
  return x&&Number.isSafeInteger(x.time)&&x.time>=1577836800&&x.time<Date.now()/1000+300&&
    (x.kind==="plate"?typeof x.plate==="string"&&/^[1-9]\d{0,2}$/.test(x.plate):
      x.kind==="clip"&&typeof x.name==="string"&&x.name.length<=160&&!/[\x00-\x1f/\\]/.test(x.name)&&
      typeof x.ref==="string"&&/^(?:[a-f0-9]{32})?$/.test(x.ref));
}

// Les vidéos portent une heure de fin Unix. Le cache Studio date l'envoi du plateau.
// Les noms de fichiers du micrologiciel ne sont pas en heure locale.
function candidate(eligible,item){
  const one=(matches,reason)=>matches.length===1?{row:matches[0],reason}:null;
  const rows=eligible.filter(r=>!r.undated&&(item.kind==="plate"||r.status!=="printing"));
  if(item.kind==="clip"&&item.ref){
    const same=rows.filter(r=>refOf(r)===item.ref);
    if(same.length)return one(same,"id");
  }
  const wall=clockMinute(item.time);
  if(item.kind==="plate"){
    return one(rows.filter(r=>{
      if(r.plate&&parseInt(r.plate,10)!==+item.plate)return false;
      if(r.firstSeen)return Math.abs(Date.parse(r.firstSeen)/1000-item.time)<=30;
      return r.time&&minute(r.date,r.time)===wall;
    }),"start");
  }
  const compatible=rows.filter(r=>!(item.ref&&refOf(r)&&item.ref!==refOf(r)));
  const ended=compatible.filter(r=>r.lastSeen&&Math.abs(Date.parse(r.lastSeen)/1000-item.time)<=45);
  if(ended.length)return one(ended,"end");
  const historic=compatible.filter(r=>{
    if(!r.time||r.lastSeen)return false;
    const duration=r.s||seconds(r.display);
    if(!duration)return false;
    if(Math.abs(wall-duration-minute(r.date,r.time))>3720)return false;
    const start=clockMinute(item.time-duration);
    const delta=Math.abs(start-minute(r.date,r.time));
    const plate=item.name.match(/[_ ]plate[_ ](\d+)$/i)?.[1];
    if(plate&&r.plate&&parseInt(r.plate,10)!==+plate)return false;
    if(delta===0||delta<=60&&titleMatch(r.title,item.name))return true;
    // Les premiers imports Studio ont des titres traduits et des durées
    // affichées arrondies. Seulement pour un plateau déjà documenté.
    return r.origin==="studio"&&r.importKey&&r.preview&&duration>=600&&
      /^[ABC]$/.test(r.machine)&&delta<=180;
  });
  if(historic.length)return one(historic,"duration");
  // Reprise vérifiée d'anciennes fiches sans clé d'import ou sans date.
  // Le collecteur automatique ne renseigne jamais ce champ.
  if(typeof item.confirmedTitle==="string"&&item.confirmedTitle.length>=12&&item.confirmedTitle.length<=150){
    const same=eligible.filter(r=>r.title===item.confirmedTitle);
    const suffix=norm(item.confirmedTitle).slice(-12);
    const r=same[0];
    if(same.length!==1||suffix.length!==12||!norm(item.name).includes(suffix)||
       r.status!=="success"||refOf(r)&&refOf(r)!==item.ref)return null;
    if(r.undated&&r.reconciliation&&r.origin==="manual"&&r.machine==="X2D")return one(same,"confirmed");
    if(!r.undated&&r.time&&r.origin==="studio"&&r.display&&r.preview&&
       minute(r.date,r.time)===clockMinute(item.time-seconds(r.display)))return one(same,"confirmed");
  }
  return null;
}

export function matchMedia(db,items){
  const rows=(db.journal||[]).filter(r=>
    (!r.machine||/^x2d$/i.test(r.machine)||/^[ABC]$/.test(r.machine)&&r.origin==="studio")&&
    (r.origin==="lan"||r.origin==="studio"||r.bambuHistory||r.reconciliation));
  const result=items.map(x=>candidate(rows,x));
  // Un même plateau ne doit pas recevoir deux vidéos concurrentes ni
  // deux vignettes de cache. Un identifiant exact l'emporte sur une date.
  return result.map((hit,i)=>{
    if(!hit)return null;
    const competitors=result.filter((v,j)=>v?.row===hit.row&&items[j].kind===items[i].kind);
    if(competitors.length>1&&(hit.reason!=="id"||competitors.filter(v=>v.reason==="id").length!==1))return null;
    return hit;
  });
}

export function mediaPlan(db,items){
  const matches=matchMedia(db,items);
  const planned=new Set(matches.flatMap((m,i)=>m&&items[i].kind==="plate"?[m.row]:[]));
  return matches.map((hit,i)=>{
    if(!hit)return null;
    const {row,reason}=hit,clip=items[i].kind==="clip";
    return {reason,video:clip&&!row.timelapse,preview:clip?!row.preview&&!planned.has(row):
      !row.preview||row.previewFromClip===true};
  });
}

export function attachMedia(db,items,files){
  const matches=matchMedia(db,items);
  let images=0,videos=0;
  // Le descripteur est construit par le serveur après contrôle de l'objet.
  for(const kind of ["plate","clip"])matches.forEach((m,i)=>{
    if(!m||items[i].kind!==kind||!files[i])return;
    const {row}=m,{preview,video}=files[i];
    if(preview&&(!row.preview||kind==="plate"&&row.previewFromClip)){
      row.preview=preview;
      if(kind==="clip")row.previewFromClip=true;
      else delete row.previewFromClip;
      images++;
    }
    if(kind==="clip"&&video&&!row.timelapse&&!db.journal.some(r=>r.timelapse?.hash===video.hash)){
      row.timelapse={...video,durationMs:items[i].durationMs};
      videos++;
    }
  });
  return {images,videos};
}

export function byteRange(header,size){
  if(!header)return null;
  const m=/^bytes=(\d*)-(\d*)$/.exec(header);
  if(!m||!m[1]&&!m[2])return false;
  const start=m[1]?Number(m[1]):Math.max(0,size-Number(m[2]));
  const end=m[1]&&m[2]?Math.min(Number(m[2]),size-1):size-1;
  return start<=end&&start<size?{offset:start,length:end-start+1}:false;
}
