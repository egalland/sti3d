import {env} from "cloudflare:workers";
import {validate} from "../../backup";
import {initializeJournal} from "../../journal.js";
import {denied,headers,json} from "../access";
export const dynamic = "force-dynamic";
export async function GET(request){
  const guard = denied(request); if(guard)return guard;
  const query = new URL(request.url).searchParams;
  if(query.has("log")){
    const result = await env.DB.prepare("SELECT rev, time FROM snapshots ORDER BY rev DESC LIMIT 50").all();
    return json(result.results);
  }
  const last = query.has("rev")
    ? await env.DB.prepare("SELECT * FROM snapshots WHERE rev=?").bind(Number(query.get("rev"))).first()
    : await env.DB.prepare("SELECT * FROM snapshots ORDER BY rev DESC LIMIT 1").first();
  if(!last){
    if(query.has("rev"))return json({error:"Version introuvable."},404);
    if(query.get("after")==="0")return new Response(null,{status:204,headers});
    // On the first visit the file catalogue is loaded separately in the client.
    return json({rev:0,initial:initializeJournal({},env.STRATE_JOURNAL_CSV)});
  }
  if(query.get("after")===String(last.rev))return new Response(null,{status:204,headers});
  const body=await env.BUCKET.get(last.object);
  if(!body)return json({error:"Sauvegarde introuvable."},503);
  const db=await body.json();
  return json({rev:last.rev,db:query.has("rev")?db:initializeJournal(db,env.STRATE_JOURNAL_CSV)});
}
export async function POST(request){
  const guard=denied(request);if(guard)return guard;
  if(Number(request.headers.get("content-length"))>16*1024*1024)return json({error:"Base trop volumineuse."},413);
  let db,rev;
  try{
    ({db,rev}=await request.json());
    if(!Number.isSafeInteger(rev)||rev<0)throw Error("Révision invalide.");
    validate(db);
  }catch(e){return json({error:e.message},400)}
  const key="revisions/"+crypto.randomUUID()+".json";
  const time=new Date().toISOString();
  await env.BUCKET.put(key,JSON.stringify(db));
  // One conditional insert serializes competing writes; files are immutable.
  const result=await env.DB.prepare(
    "INSERT OR IGNORE INTO snapshots(rev, object, time) SELECT ?,?,? WHERE (SELECT COALESCE(MAX(rev),0) FROM snapshots)=?"
  ).bind(rev+1,key,time,rev).run();
  if(!result.meta.changes){
    await env.BUCKET.delete(key);
    return json({error:"Une autre session a enregistré des changements. Actualise avant de réessayer."},409);
  }
  return json({rev:rev+1,time});
}
