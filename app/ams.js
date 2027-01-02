// Une couleur et une matière décrivent un profil, jamais une identité physique.
import {normalizeSlot,trayTraits,validTagRef} from "./live-x2d.js";

const material=m=>typeof m==="string"?m.trim().replace(/\s+/g," ").toUpperCase():"";
const valid=c=>typeof c==="string"&&/^#[a-f\d]{6}$/i.test(c);
const active=s=>!s.archived&&!s.incoming;
const loaded=s=>normalizeSlot(s.slot||"");
export const isAms=slot=>/^[AB][1-4]$/.test(slot);
export const profile=t=>t&&valid(t.color)&&material(t.material)?material(t.material)+" "+t.color.toUpperCase():"";
const grades=new Map([["GFA00","PLA BASIC"],["GFA01","PLA MATTE"],["GFG00","PETG BASIC"],["GFG02","PETG HF"]]);
const knownGrades=new Set(grades.values());
const bambu=s=>/^BAMBU(?:\s*LAB)?$/.test(material(s.brand));
const sameGrade=(s,t)=>!grades.has(t.profileId)||!knownGrades.has(material(s.material))||
  grades.get(t.profileId)===material(s.material);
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
  if(t.tagRef&&(!bambu(s)||s.tagRef!==t.tagRef||!validTagRef(t.tagRef)))return false;
  if(!sameGrade(s,t))return false;
  if(t.tagRef)return linked(s,t)||(fitsMaterial(s,t)&&distance(s.color,t.color)===0);
  return linked(s,t)||(!material(t.material)||fitsMaterial(s,t))&&(!valid(t.color)||distance(s.color,t.color)<=42);
}
function canLink(spools,s,t){
  return validTagRef(t.tagRef)&&isAms(t.slot)&&bambu(s)&&sameGrade(s,t)&&fitsMaterial(s,t)&&
    (!s.tagRef||s.tagRef===t.tagRef)&&!spools.some(other=>other!==s&&other.tagRef===t.tagRef);
}
export function choices(spools,t){
  return spools.filter(s=>active(s)&&!loaded(s)&&s.remaining!==0&&fitsMaterial(s,t)&&sameGrade(s,t)&&
      (!t.tagRef||canLink(spools,s,t)))
    .sort((a,b)=>distance(a.color,t.color)-distance(b.color,t.color));
}

// Les deux profils externes de certaines machines peuvent rester renseignés.
// Conserver leurs identités distinctes jusqu'au choix explicite du support.
export const externalSlots=["Externe","Externe 1","Externe 2"];
export function readings(live,now,includeExternal=false){
  const result=new Map(),seen=new Set(),tags=new Map();
  for(const t of live?.trays||[]){
    const slot=externalSlots.includes(t?.slot)?t.slot:normalizeSlot(t?.slot);
    if(!isAms(slot)&&!(includeExternal&&externalSlots.includes(slot)))continue;
    const traits=trayTraits(t);
    if(traits.tagRef)tags.set(traits.tagRef,(tags.get(traits.tagRef)||0)+1);
    if(seen.has(slot)){result.delete(slot);continue}
    seen.add(slot);
    const age=now-Date.parse(t.at);
    if(!(age>=-10000&&age<180000)||!profile(t))continue;
    result.set(slot,{slot,color:t.color.toUpperCase(),material:material(t.material),at:t.at,...traits});
  }
  for(const [slot,t] of result)if(t.tagRef&&tags.get(t.tagRef)>1)result.delete(slot);
  return result;
}

// Deux dates distinctes de la machine, même profil. Répéter une requête PC
// ou changer seulement le pourcentage n'est pas un nouveau chargement.
export function confirmReadings(previous,live,now){
  const state={},stable=new Map(),current=readings(live,now,true);
  for(const [slot,t] of current){
    const p=previous?.[slot],key=JSON.stringify([profile(t),t.profileId,t.tagRef,t.writable]),time=Date.parse(t.at);
    if(p&&time<p.first){state[slot]=p;continue}
    const same=p&&p.key===key;
    if(same&&(p.stable||time-p.first<180000)){
      state[slot]=p.stable||time-p.first<4000?p:{...p,stable:true};
    }else state[slot]={key,first:time,stable:false};
    if(state[slot].stable)stable.set(slot,t);
  }
  return {state,stable,current};
}

function makeRequest(db,s,slot,signal,phase,stamp){
  if(db.settings.pushProfiles!==true||!["IDLE","FINISH"].includes(phase)||
     signal?.writable!==true||signal.tagRef||s.remaining===0)return null;
  const source=signal.slot,before=profile(signal),after=profile(s);
  if(slot==="Ext"){
    if(!externalSlots.includes(source)||source!==db.settings.externalSource||
       db.spools.some(other=>active(other)&&other.slot===source&&loaded(other)!=="Ext"))return null;
  }else if(!/^A[1-4]$/.test(slot)||slot!==source)return null;
  if(!before||!after||before===after||matches(s,signal))return null;
  return {id:crypto.randomUUID(),source,before,beforeProfileId:signal.profileId||"",after,at:stamp};
}

export function requestProfile(db,slot,live,now=Date.now()){
  const rows=db.spools.filter(s=>active(s)&&loaded(s)===slot);
  const source=slot==="Ext"?db.settings.externalSource:slot;
  const signal=readings(live,now,true).get(source),stamp=new Date(now).toISOString();
  const request=rows.length===1&&makeRequest(db,rows[0],slot,signal,live?.phase,stamp);
  if(!request)throw Error("Vérifie le profil, le support et la disponibilité de la X2D au repos.");
  return {...db,spools:db.spools.map(s=>s===rows[0]?{...s,pendingSignal:true,profileRequest:request}:s)};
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
    const signal=target?.tray,before=profile(signal);
    const bind=signal?.tagRef&&canLink(db.spools,s,signal)&&
      (manual==="ams"||distance(s.color,signal.color)===0);
    const record=bind?{...s,tagRef:signal.tagRef}:s;
    const pendingSignal=!!(target&&manual==="stock"&&(!before||!matches(record,signal)));
    const profileRequest=pendingSignal?makeRequest(db,s,slot,target.signal,target.phase,stamp):null;
    return {...record,slot,amsLink,pendingSignal,profileRequest,assignedAt:slot?stamp:null,observedAt:null,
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
  const spools=source===db.settings.externalSource?db.spools:db.spools.map(s=>
    loaded(s)==="Ext"&&s.profileRequest?{...s,profileRequest:null}:s);
  return {...db,spools,settings:{...db.settings,externalSource:source,autoExt:enabled===true}};
}

// La demande éventuelle ne concerne que le profil déclaré. Un relevé récent
// et modifiable est obligatoire. Le choix reste protégé jusqu'à concordance.
export function swapSpool(db,slot,id,previous,live,expected,now=Date.now()){
  if(slot!=="Ext"&&!isAms(slot))throw Error("Emplacement inconnu.");
  const old=db.spools.filter(s=>active(s)&&loaded(s)===slot);
  const spool=db.spools.find(s=>active(s)&&!loaded(s)&&s.remaining!==0&&s.id===id);
  if(!spool||old.length>1||(old[0]?.id||"")!==previous)
    throw Error("Le stock a changé. Vérifie la bobine à remplacer.");
  const key=slot==="Ext"?db.settings.externalSource:slot;
  const signal=(slot!=="Ext"||externalSlots.includes(key))?readings(live,now,true).get(key):null;
  const exact=signal?.tagRef&&canLink(db.spools,spool,signal)&&distance(spool.color,signal.color)===0;
  if(expected&&(!signal||profile(signal)!==expected||!(exact||matches(spool,signal))))
    throw Error("Le relevé a changé ou a expiré. Vérifie la bobine.");
  return move(db,new Map([[slot,{spool,tray:{...signal,slot},signal,phase:live?.phase}]]),now,"stock");
}

// Une référence déjà connue identifie la bobine même en présence de doublons.
// Une première liaison automatique exige la gamme et la couleur exactes.
function taggedSpool(spools,tray,current){
  if(!validTagRef(tray.tagRef)||!isAms(tray.slot))return null;
  const others=[...current.values()].filter(t=>t.slot!==tray.slot);
  if(others.some(t=>t.tagRef===tray.tagRef))return null;
  const known=spools.filter(s=>s.tagRef===tray.tagRef);
  if(known.length){
    const [s]=known;
    return known.length===1&&active(s)&&s.remaining!==0&&matches(s,tray)?s:null;
  }
  const grade=grades.get(tray.profileId);
  if(!grade)return null;
  const options=spools.filter(s=>active(s)&&s.remaining!==0&&!s.tagRef&&bambu(s)&&
    material(s.material)===grade&&fitsMaterial(s,tray)&&distance(s.color,tray.color)===0);
  if(options.length!==1)return null;
  const [s]=options;
  // Ne pas deviner laquelle de deux puces inconnues doit recevoir la fiche.
  if(others.some(t=>t.tagRef&&isAms(t.slot)&&fitsMaterial(s,t)&&sameGrade(s,t)&&distance(s.color,t.color)===0&&
    !spools.some(other=>other.tagRef===t.tagRef)))return null;
  return s;
}

// Seule une correspondance exacte et isolée peut remplacer la bobine externe.
// Deux références proches, même de poids différents, restent un choix humain.
export function uniqueReserve(spools,tray,current){
  if(!profile(tray))return null;
  if(tray.tagRef){
    const s=taggedSpool(spools,tray,current);
    return s&&!loaded(s)?s:null;
  }
  const near=s=>fitsMaterial(s,tray)&&sameGrade(s,tray)&&distance(s.color,tray.color)<=75;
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
  // Une puce reconnue sur une fiche déjà en place ne crée aucun faux mouvement.
  // Le retour d'une commande est vérifié même si l'auto-affectation est coupée.
  const confirmed=new Map();
  for(const [key,t] of stable){
    const slot=key===source&&externalSlots.includes(key)?"Ext":key;
    if(slot!=="Ext"&&!isAms(slot))continue;
    const old=db.spools.filter(s=>active(s)&&loaded(s)===slot);
    if(old.length!==1)continue;
    const [s]=old,request=s.profileRequest;
    if(!(slot==="Ext"?ext:ams)&&!request)continue;
    if(Date.parse(s.assignedAt)>Date.parse(t.at))continue;
    if(request&&(request.source!==key||Date.parse(request.at)>Date.parse(t.at)||
      request.after!==profile(s)||distance(s.color,t.color)!==0))continue;
    const bind=ams&&isAms(slot)&&t.tagRef&&!s.tagRef&&taggedSpool(db.spools,t,current)===s;
    if(!bind&&!s.pendingSignal&&!request)continue;
    const next=bind?{...s,tagRef:t.tagRef}:s;
    if(matches(next,t))confirmed.set(s,{...next,pendingSignal:false,profileRequest:null});
  }
  if(confirmed.size)db={...db,spools:db.spools.map(s=>confirmed.get(s)||s)};
  if(!ams&&!ext)return db;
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
    if(tray.tagRef){
      const spool=taggedSpool(db.spools,tray,current);
      if(spool&&stock.includes(spool)&&loaded(spool)!==slot&&
        ![...old,spool].some(s=>s.pendingSignal||Date.parse(s.assignedAt)>Date.parse(tray.at)))
        assignments.set(slot,{spool,tray});
      continue;
    }
    // Une seule teinte plausible, avec une marge plus large pour écarter
    // les doublons proches, y compris les petites bobines du même coloris.
    const options=stock.filter(s=>s.remaining!==0&&fitsMaterial(s,tray)&&sameGrade(s,tray)&&distance(s.color,tray.color)<=75);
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
