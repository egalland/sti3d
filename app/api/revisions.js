// Publications immuables avec contrôle de concurrence partagé entre le
// propriétaire et le rapprochement des emplacements. Aucun accès PC au coffre.
export async function publishRevision(env,db,rev,now=Date.now(),relaySeen=null){
  const key="revisions/"+crypto.randomUUID()+".json";
  const time=new Date(now).toISOString();
  const body=JSON.stringify(db);
  if(new TextEncoder().encode(body).length>16*1024*1024)throw Error("Base trop volumineuse.");
  await env.BUCKET.put(key,body);
  const gate=relaySeen==null?"":" AND EXISTS(SELECT 1 FROM atelier_relay WHERE id='desktop' AND seen=?)";
  const result=await env.DB.prepare(
    "INSERT OR IGNORE INTO snapshots(rev, object, time) SELECT ?,?,? WHERE (SELECT COALESCE(MAX(rev),0) FROM snapshots)=?"+gate
  ).bind(rev+1,key,time,rev,...(relaySeen==null?[]:[relaySeen])).run();
  if(!result.meta.changes){
    await env.BUCKET.delete(key);
    return null;
  }
  return {rev:rev+1,time};
}
