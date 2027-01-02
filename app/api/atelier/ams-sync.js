import {validate} from "../../backup.js";
import {autoAssign,confirmReadings,profile,matches} from "../../ams.js";
import {publishRevision} from "../revisions.js";

// Une demande est une déclaration précise, sans commande arbitraire, issue
// d'une fiche du propriétaire. La télémétrie seule ne peut jamais la créer.
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const currentRequest=(s,now)=>s.pendingSignal===true&&!s.incoming&&!s.archived&&s.remaining!==0&&
  s.slot&&uuid.test(s.profileRequest?.id)&&now-Date.parse(s.profileRequest.at)>=-5000&&
  now-Date.parse(s.profileRequest.at)<90000;

export function eligibleProfiles(db,stable,live,now){
  if(db.settings?.pushProfiles!==true||!["IDLE","FINISH"].includes(live?.phase)||live.error||live.partial!==false)return [];
  const jobs=[];
  for(const s of db.spools){
    if(!currentRequest(s,now))continue;
    const r=s.profileRequest,source=s.slot==="Ext"?db.settings.externalSource:s.slot;
    if(source!==r.source||!(s.slot==="Ext"?source==="Externe 2":/^A[1-4]$/.test(source)))continue;
    if(db.spools.some(o=>o!==s&&!o.archived&&!o.incoming&&(o.slot===s.slot||o.slot===source)))continue;
    const t=stable.get(source);
    if(!t?.writable||t.tagRef||!t.profileId||t.profileId!==r.beforeProfileId||matches(s,t)||
       profile(t)!==r.before||profile(s)!==r.after||Date.parse(t.at)<Date.parse(r.at)||
       now-Date.parse(t.at)>18000||!s.brand||!s.material)continue;
    const {id,before,beforeProfileId,after,at}=r;
    jobs.push({id,source,before,beforeProfileId,after,at,brand:s.brand,material:s.material,color:s.color});
  }
  return jobs;
}

// Vérifier la révision courante une seconde fois quand Studio a préparé
// la fiche. Une annulation, un autre choix ou une nouvelle phase bloque l'envoi.
export async function authorizeProfile(env,id,now){
  if(typeof id!=="string"||!uuid.test(id))return null;
  const row=await env.DB.prepare(
    "SELECT s.rev,s.object,a.info,p.info AS pc FROM snapshots s JOIN atelier_relay a ON a.id='ams-stable' JOIN atelier_relay p ON p.id='desktop' JOIN atelier_relay j ON j.id=? AND j.seen>? ORDER BY s.rev DESC LIMIT 1"
  ).bind("profile:"+id,now-90000).first();
  if(!row)return null;
  const previous=JSON.parse(row.info),live=JSON.parse(row.pc).live;
  if(!live||row.rev!==previous.rev||now-Date.parse(live.at)>18000)return null;
  const {stable}=confirmReadings(previous.state,live,now);
  const object=await env.BUCKET.get(row.object);
  if(!object)return null;
  return eligibleProfiles(await object.json(),stable,live,now).find(j=>j.id===id)||null;
}

export async function syncAms(env,live,now,accept=false){
  const last=await env.DB.prepare(
    "SELECT s.rev,s.object,a.seen,a.info FROM snapshots s LEFT JOIN atelier_relay a ON a.id='ams-stable' ORDER BY s.rev DESC LIMIT 1"
  ).first();
  if(!last||last.seen>=now)return;
  const previous=last.info?JSON.parse(last.info):{};
  const {state,stable,current}=confirmReadings(previous.state,live,now);
  let rev=last.rev;
  let pending=false,jobs=[];
  if(!previous.pending&&rev===previous.rev&&JSON.stringify(state)===JSON.stringify(previous.state))return;
  if(stable.size){
    const object=await env.BUCKET.get(last.object);
    if(!object)throw Error("Révision de stock indisponible.");
    const db=await object.json();
    // Un paquet déjà stable peut précéder un changement manuel de quelques
    // secondes. Réexaminer ce canal après deux nouvelles observations.
    for(const s of db.spools){
      if(!s.pendingSignal||!s.slot)continue;
      const key=s.slot==="Ext"?db.settings?.externalSource:s.slot;
      if(Date.parse(stable.get(key)?.at)<Date.parse(s.profileRequest?.at||s.assignedAt))delete state[key];
    }
    const next=autoAssign(db,stable,current,now);
    if(next!==db){
      validate(next);
      const saved=await publishRevision(env,next,rev,now,now);
      if(!saved)return; // Une mise à jour concurrente sera relue au prochain relevé.
      rev=saved.rev;
    }
    pending=next.settings?.pushProfiles===true&&next.spools.some(s=>currentRequest(s,now));
    if(pending&&accept)jobs=eligibleProfiles(next,stable,live,now);
  }
  await env.DB.prepare(
    "INSERT INTO atelier_relay(id,seen,info) VALUES('ams-stable',?,?) ON CONFLICT(id) DO UPDATE SET seen=excluded.seen,info=excluded.info WHERE excluded.seen>atelier_relay.seen"
  ).bind(now,JSON.stringify({rev,state,pending})).run();
  if(jobs.length){
    await env.DB.prepare("DELETE FROM atelier_relay WHERE id LIKE 'profile:%' AND seen<?").bind(now-180000).run();
    for(const job of jobs){
      const lock=await env.DB.prepare(
        "INSERT OR IGNORE INTO atelier_relay(id,seen,info) SELECT ?,?,'{}' WHERE (SELECT MAX(rev) FROM snapshots)=? AND (SELECT seen FROM atelier_relay WHERE id='desktop')=?"
      ).bind("profile:"+job.id,now,rev,now).run();
      if(lock.meta.changes)return job;
    }
  }
}
