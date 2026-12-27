import {env} from "cloudflare:workers";
import {validate} from "../../backup";
import {publishRevision} from "../revisions.js";
import {studioUpdate} from "../../studioImport.js";
import {initializeJournal} from "../../journal.js";
import {denied,headers,json} from "../access";
export const dynamic = "force-dynamic";
export async function GET(request){
  const guard = await denied(request); if(guard)return guard;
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
  if(query.has("rev"))return json({rev:last.rev,db});
  const current=initializeJournal(db,env.STRATE_JOURNAL_CSV);
  // Do not reapply the historical correction after a deliberate backup restore.
  const updated=last.rev===1 ? await studioUpdate(current,env.STRATE_JOURNAL_CSV,env.STRATE_STUDIO_UPDATE) : current;
  return json({rev:last.rev,db:updated,...(updated!==current?{pendingStudioImport:true}:{})});
}
export async function POST(request){
  const guard=await denied(request);if(guard)return guard;
  if(Number(request.headers.get("content-length"))>16*1024*1024)return json({error:"Base trop volumineuse."},413);
  let db,rev;
  try{
    ({db,rev}=await request.json());
    if(!Number.isSafeInteger(rev)||rev<0)throw Error("Révision invalide.");
    validate(db);
  }catch(e){return json({error:e.message},400)}
  const saved=await publishRevision(env,db,rev);
  return saved?json(saved):json({error:"Une autre session a enregistré des changements. Actualise avant de réessayer."},409);
}
