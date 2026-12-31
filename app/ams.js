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

// Les deux profils externes de certaines machines peuvent rester renseignés.
// Conserver leurs identités distinctes jusqu'au choix explicite du support.
export const externalSlots=["Externe","Externe 1","Externe 2"];
export function readings(live,now,includeExternal=false){
  const result=new Map(),seen=new Set();
  for(const t of live?.trays||[]){
    const slot=externalSlots.includes(t?.slot)?t.slot:normalizeSlot(t?.slot);
    if(!isAms(slot)&&!(includeExternal&&externalSlots.includes(slot)))continue;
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
  const state={},stable=new Map(),current=readings(live,now,true);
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
    const action=manual==="stock"?"Changement manuel":manual==="ams"?"AMS confirmé":
      (from==="Ext"||slot==="Ext")?"EXT automatique":"AMS automatique";
    const text=action+" · "+(from||"Réserve")+" → "+(slot||"Réserve");
    const event={id:crypto.randomUUID(),date,at:stamp,kind:"slot",delta:0,text};
    const amsLink=target&&manual==="ams"?{slot,record:profile(s),report:profile(target.tray)}:null;
    const pendingSignal=!!(target&&manual==="stock"&&(!profile(target.tray)||!matches(s,target.tray)));
    return {...s,slot,amsLink,pendingSignal,assignedAt:slot?stamp:null,observedAt:null,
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
  return move(db,new Map([[slot,{spool,tray}]]),now,"ams");
}

export function externalView(live,source){
  if(!live?.trays||!externalSlots.includes(source))return live;
  const selected=live.trays.filter(t=>t.slot===source);
  const trays=live.trays.filter(t=>!externalSlots.includes(t.slot));
  if(selected.length===1)trays.push({...selected[0],slot:"Ext"});
  return {...live,trays};
}

export function setExternal(db,source,enabled){
  if((source||enabled)&&!externalSlots.includes(source))throw Error("Choisis un support externe.");
  if(source&&db.spools.some(s=>active(s)&&s.slot===source&&loaded(s)!=="Ext"))
    throw Error("Une fiche utilise déjà ce support. Replace-la en réserve avant de l’associer à EXT.");
  return {...db,settings:{...db.settings,externalSource:source,autoExt:enabled===true}};
}

// Une intervention dans le stock n'autorise ni une correction de couleur
// ni une commande machine. Attendre la concordance avant de reprendre l'auto.
export function swapSpool(db,slot,id,previous,live,expected,now=Date.now()){
  if(slot!=="Ext"&&!isAms(slot))throw Error("Emplacement inconnu.");
  const old=db.spools.filter(s=>active(s)&&loaded(s)===slot);
  const spool=db.spools.find(s=>active(s)&&!loaded(s)&&s.remaining!==0&&s.id===id);
  if(!spool||old.length>1||(old[0]?.id||"")!==previous)
    throw Error("Le stock a changé. Vérifie la bobine à remplacer.");
  const key=slot==="Ext"?db.settings.externalSource:slot;
  const signal=readings(live,now,true).get(key);
  if(expected&&(!signal||profile(signal)!==expected||!matches(spool,signal)))
    throw Error("Le relevé a changé ou a expiré. Vérifie la bobine.");
  return move(db,new Map([[slot,{spool,tray:{...signal,slot}}]]),now,"stock");
}

// Seule une correspondance exacte et isolée peut remplacer la bobine externe.
// Deux références proches, même de poids différents, restent un choix humain.
export function uniqueReserve(spools,tray,current){
  if(!profile(tray))return null;
  const near=s=>fitsMaterial(s,tray)&&distance(s.color,tray.color)<=75;
  const candidates=spools.filter(s=>active(s)&&s.remaining!==0&&near(s));
  const [s]=candidates;
  if(candidates.length!==1||loaded(s)||distance(s.color,tray.color)!==0)return null;
  if([...current.values()].some(t=>isAms(t.slot)&&t.slot!==tray.slot&&fitsMaterial(s,t)&&distance(t.color,s.color)<=75))return null;
  return s;
}

export function autoAssign(db,stable,current,now=Date.now()){
  if(!stable.size)return db;
  const source=db.settings?.externalSource;
  const ext=externalSlots.includes(source)&&db.settings?.autoExt===true?stable.get(source):null;
  const ams=db.settings?.autoAms===true;
  if(!ams&&!ext)return db;
  const ready=db.spools.filter(s=>{
    const slot=loaded(s),t=slot==="Ext"?ext:ams&&isAms(slot)&&stable.get(slot);
    return active(s)&&s.pendingSignal&&t&&matches(s,t)&&Date.parse(s.assignedAt)<=Date.parse(t.at);
  });
  if(ready.length)db={...db,spools:db.spools.map(s=>ready.includes(s)?{...s,pendingSignal:false}:s)};
  const stock=db.spools.filter(s=>active(s)&&(!loaded(s)||isAms(loaded(s))));
  const assignments=new Map();
  if(ext){
    const old=db.spools.filter(s=>active(s)&&loaded(s)==="Ext");
    const spool=uniqueReserve(db.spools,ext,current);
    if(spool&&old.length<=1&&!old.some(s=>s.pendingSignal||matches(s,ext))&&
       !db.spools.some(s=>active(s)&&s.slot===source&&loaded(s)!=="Ext")&&
       ![...old,spool].some(s=>Date.parse(s.assignedAt)>Date.parse(ext.at)))
      assignments.set("Ext",{spool,tray:{...ext,slot:"Ext"}});
  }
  for(const [slot,tray] of stable){
    if(!ams||!isAms(slot))continue;
    const old=stock.filter(s=>loaded(s)===slot);
    if(old.length>1||old.some(s=>s.pendingSignal||matches(s,tray)))continue;
    // Une seule teinte plausible, avec une marge plus large pour écarter
    // les doublons proches, y compris les petites bobines du même coloris.
    const options=stock.filter(s=>s.remaining!==0&&fitsMaterial(s,tray)&&distance(s.color,tray.color)<=75);
    if(options.length!==1)continue;
    const spool=options[0];
    if(distance(spool.color,tray.color)>32)continue;
    if([...current.values()].some(t=>(isAms(t.slot)||t.slot===source)&&t.slot!==slot&&fitsMaterial(spool,t)&&distance(t.color,spool.color)<=75))continue;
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
  return move(db,assignments,now,"auto");
}
