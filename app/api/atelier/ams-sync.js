import {validate} from "../../backup.js";
import {autoAssign,confirmReadings} from "../../ams.js";
import {publishRevision} from "../revisions.js";

// Le PC continue à n'envoyer que son relevé. La fonction serveur produit
// elle-même le seul changement autorisé, sans accepter d'identifiant du PC.
export async function syncAms(env,live,now){
  const last=await env.DB.prepare(
    "SELECT s.rev,s.object,a.seen,a.info FROM snapshots s LEFT JOIN atelier_relay a ON a.id='ams-stable' ORDER BY s.rev DESC LIMIT 1"
  ).first();
  if(!last||last.seen>=now)return;
  const previous=last.info?JSON.parse(last.info):{};
  const {state,stable,current}=confirmReadings(previous.state,live,now);
  let rev=last.rev;
  if(rev===previous.rev&&JSON.stringify(state)===JSON.stringify(previous.state))return;
  if(stable.size){
    const object=await env.BUCKET.get(last.object);
    if(!object)throw Error("Révision de stock indisponible.");
    const db=await object.json();
    // Un paquet déjà stable peut précéder un changement manuel de quelques
    // secondes. Réexaminer ce canal après deux nouvelles observations.
    for(const s of db.spools){
      if(!s.pendingSignal||!s.slot)continue;
      const key=s.slot==="Ext"?db.settings?.externalSource:s.slot;
      if(Date.parse(stable.get(key)?.at)<Date.parse(s.assignedAt))delete state[key];
    }
    const next=autoAssign(db,stable,current,now);
    if(next!==db){
      validate(next);
      const saved=await publishRevision(env,next,rev,now,now);
      if(!saved)return; // Une mise à jour concurrente sera relue au prochain relevé.
      rev=saved.rev;
    }
  }
  await env.DB.prepare(
    "INSERT INTO atelier_relay(id,seen,info) VALUES('ams-stable',?,?) ON CONFLICT(id) DO UPDATE SET seen=excluded.seen,info=excluded.info WHERE excluded.seen>atelier_relay.seen"
  ).bind(now,JSON.stringify({rev,state})).run();
}
