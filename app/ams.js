// Une couleur et une matière décrivent un profil, jamais une identité physique.
import {normalizeSlot} from "./live-x2d.js";

const material=m=>typeof m==="string"?m.trim().replace(/\s+/g," ").toUpperCase():"";
const valid=c=>typeof c==="string"&&/^#[a-f\d]{6}$/i.test(c);
const active=s=>!s.archived&&!s.incoming;
const loaded=s=>normalizeSlot(s.slot||"");
export const isAms=slot=>/^[AB][1-4]$/.test(slot);
export const profile=t=>t&&valid(t.color)&&material(t.material)?material(t.material)+" "+t.color.toUpperCase():"";
export function distance(a,b){
  if(!valid(a)||!valid(b))return Infinity;
  return Math.hypot(...[1,3,5].map(i=>parseInt(a.slice(i,i+2),16)-parseInt(b.slice(i,i+2),16)));
}
export function fitsMaterial(s,t){
  const spool=material(s.material),signal=material(t.material);
  return !!signal&&(signal===spool||
    (signal==="PLA"&&["PLA BASIC","PLA MATTE"].includes(spool))||
    (signal==="PETG"&&["PETG BASIC","PETG HF"].includes(spool)));
}
export function linked(s,t){
  return !!s?.amsLink&&s.amsLink.slot===loaded(s)&&s.amsLink.record===profile(s)&&
    s.amsLink.report===profile(t)&&!!profile(t);
}
export function matches(s,t){
  return linked(s,t)||(!material(t.material)||fitsMaterial(s,t))&&(!valid(t.color)||distance(s.color,t.color)<=42);
}
export function choices(spools,t){
  return spools.filter(s=>active(s)&&!loaded(s)&&s.remaining!==0&&fitsMaterial(s,t))
    .sort((a,b)=>distance(a.color,t.color)-distance(b.color,t.color));
}

// Données récentes du relais uniquement. Un emplacement absent peut être un delta
// incomplet. Les supports externes et les pourcentages ne pilotent aucun déplacement.
export function readings(live,now){
  const result=new Map(),seen=new Set();
  for(const t of live?.trays||[]){
    const slot=normalizeSlot(t.slot);
    if(!isAms(slot))continue;
    if(seen.has(slot)){result.delete(slot);continue}
    seen.add(slot);
    const age=now-Date.parse(t.at);
    if(!(age>=-10000&&age<180000)||!profile(t))continue;
    result.set(slot,{slot,color:t.color.toUpperCase(),material:material(t.material),at:t.at});
  }
  return result;
}

// Deux dates distinctes de la machine, même profil. Répéter une requête PC
// ou changer seulement le pourcentage n'est pas un nouveau chargement.
export function confirmReadings(previous,live,now){
  const state={},stable=new Map(),current=readings(live,now);
  for(const [slot,t] of current){
    const p=previous?.[slot],key=profile(t),time=Date.parse(t.at);
    if(p&&time<p.first){state[slot]=p;continue}
    const same=p&&p.key===key;
    if(same&&(p.stable||time-p.first<180000)){
      state[slot]=p.stable||time-p.first<4000?p:{...p,stable:true};
    }else state[slot]={key,first:time,stable:false};
    if(state[slot].stable)stable.set(slot,t);
  }
  return {state,stable,current};
}

function move(db,assignments,now,manual){
  if(!assignments.size)return db;
  const stamp=new Date(now).toISOString();
  const date=new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Paris"}).format(new Date(now));
  const targets=new Map([...assignments.values()].map(item=>[item.spool.id,item]));
  const spools=db.spools.map(s=>{
    if(!active(s))return s;
    const from=loaded(s),target=targets.get(s.id);
    if(!target&&!assignments.has(from))return s;
    const slot=target?.tray.slot||"";
    const text=(manual?"AMS confirmé":"AMS automatique")+" · "+(from||"Réserve")+" → "+(slot||"Réserve");
    const event={id:crypto.randomUUID(),date,at:stamp,kind:"slot",delta:0,text};
    const amsLink=target&&manual?{slot,record:profile(s),report:profile(target.tray)}:null;
    return {...s,slot,amsLink,assignedAt:slot?stamp:null,observedAt:null,
      history:[...s.history,event]};
  });
  return {...db,spools};
}

export function assignTray(db,live,slot,id,expected,now=Date.now()){
  const tray=readings(live,now).get(slot);
  if(!tray||profile(tray)!==expected)throw Error("Le relevé a changé ou a expiré. Vérifie le nouvel emplacement.");
  const spool=choices(db.spools,tray).find(s=>s.id===id);
  if(!spool||db.spools.filter(s=>active(s)&&loaded(s)===slot).length>1)
    throw Error("Vérifie les emplacements et les bobines disponibles.");
  return move(db,new Map([[slot,{spool,tray}]]),now,true);
}

export function autoAssign(db,stable,current,now=Date.now()){
  if(db.settings?.autoAms!==true||!stable.size)return db;
  const stock=db.spools.filter(s=>active(s)&&(!loaded(s)||isAms(loaded(s))));
  const assignments=new Map();
  for(const [slot,tray] of stable){
    const old=stock.filter(s=>loaded(s)===slot);
    if(old.length>1||old.some(s=>matches(s,tray)))continue;
    // Une seule teinte plausible, avec une marge plus large pour écarter
    // les doublons proches, y compris les petites bobines du même coloris.
    const options=stock.filter(s=>s.remaining!==0&&fitsMaterial(s,tray)&&distance(s.color,tray.color)<=75);
    if(options.length!==1)continue;
    const spool=options[0];
    if(distance(spool.color,tray.color)>32)continue;
    if([...current.values()].some(t=>t.slot!==slot&&fitsMaterial(spool,t)&&distance(t.color,spool.color)<=75))continue;
    if([...old,spool].some(s=>Date.parse(s.assignedAt)>Date.parse(tray.at)))continue;
    assignments.set(slot,{spool,tray});
  }
  // Une permutation n'est possible que si le départ et l'arrivée sont établis
  // ensemble. Ne jamais emprunter une bobine d'un canal absent.
  let removed;
  do{
    removed=false;
    for(const [slot,{spool}] of assignments){
      if(loaded(spool)&&!assignments.has(loaded(spool))){
        assignments.delete(slot);removed=true;
      }
    }
  }while(removed);
  return move(db,assignments,now,false);
}
