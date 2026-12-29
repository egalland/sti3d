// Les onglets du même profil partagent les dates, jamais les données de l’imprimante.
export const sessionKey="strate-bambu-session-v1";
export const manualKey="strate-bambu-manual";
export const revisionKey="strate-x2d-revision";
export function announceRevision(rev){
  try{localStorage.setItem(revisionKey,String(rev))}catch{/* Le contrôle périodique reste actif. */}
}

const minute=60000;
function afterPrint(row,last,now){
  if(!row.autoSeq||row.edited||row.status==="printing")return false;
  const end=Date.parse(row.lastSeen);
  if(!Number.isFinite(end))return false;
  // La fiche enregistrée survit à la fermeture de l’onglet qui a acquitté le lot.
  // Une lecture lancée trop tôt ne valide pas les échéances suivantes.
  const due=delay=>last<end+delay&&end+delay<=now;
  if(due(15000))return true;
  if(row.status==="success"&&(row.g!=null||row.studioParts?.length||row.stockStatus==="debited"))return false;
  return due(90000)||due(5*minute);
}

export function historyDue({db,session,boot,now,resume=false,force=false,manual=null}){
  const last=session.at||0;
  const request=db.bambuRequest;
  const waiting=session.retry>now;
  if(waiting&&session.code==="limit")return false;
  if(force)return true;
  if(request&&request!==session.request)return true;
  if(waiting)return false;
  if(manual||session.retry||boot!==session.boot||!last||last>now)return true;
  if(request&&last<Date.parse(request))return true;
  if(now-last>=30*minute||(resume&&now-last>=minute))return true;
  return (db.journal||[]).some(row=>afterPrint(row,last,now))||
    (db.x2dReview||[]).some(row=>afterPrint(row,last,now));
}
