import {env} from "cloudflare:workers";
import {json} from "../../access";
import {isRelay} from "../core.js";
import {publishRevision} from "../../revisions.js";
import {validate} from "../../../backup.js";
import {validCapture,capturePlan,planCaptures,inspectCapture,attachCapture} from "../../../autoGallery.js";
export const dynamic="force-dynamic";

const relay=req=>isRelay(req.headers.get("x-strate-pc"),env.STRATE_PC_DIGEST);
const bad=()=>json({error:"Capture 3D invalide."},400);
async function latest(){
  const last=await env.DB.prepare("SELECT rev,object FROM snapshots ORDER BY rev DESC LIMIT 1").first();
  if(!last)return {db:{journal:[]},rev:0};
  const object=await env.BUCKET.get(last.object);
  return {db:await object.json(),rev:last.rev};
}

export async function POST(req){
  if(!await relay(req))return json({},403);
  const size=Number(req.headers.get("content-length"));
  if(!size||size>128*1024)return bad();
  let items;
  try{({items}=await req.json())}catch{return bad()}
  if(!Array.isArray(items)||items.length>64||!items.every(validCapture))return bad();
  const {db}=await latest();
  return json({plan:planCaptures(db,items)});
}

// Only a self-contained optimized model archive may be attached to a confirmed
// print. The original source and printer instructions remain on the PC.
export async function PUT(req){
  if(!await relay(req))return json({},403);
  const size=Number(req.headers.get("content-length")),hash=req.headers.get("x-strate-sha256");
  if(req.headers.get("content-type")!=="application/zip"||!Number.isSafeInteger(size)||
    size<=22||size>32*1024*1024||!/^[a-f0-9]{64}$/.test(hash||""))return bad();
  let item;
  try{item=JSON.parse(req.headers.get("x-strate-model"))}catch{return bad()}
  if(!validCapture(item))return bad();
  const {db,rev}=await latest(),plan=capturePlan(db,item);
  if(plan.state!=="need")return json({state:plan.state});
  let file;
  try{
    const archive=await req.blob();
    const {source,pieces}=await inspectCapture(archive);
    file={hash,size,type:"application/zip",name:"objets.zip",source,count:pieces.length};
    if(size!==archive.size)return bad();
    const bytes=await archive.arrayBuffer();
    const actual=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),n=>n.toString(16).padStart(2,"0")).join("");
    if(actual!==hash)return bad();
    await env.BUCKET.put("blobs/"+hash,bytes,{
      sha256:hash,onlyIf:{etagDoesNotMatch:"*"},httpMetadata:{contentType:file.type}
    });
  }catch{return bad()}
  const state=attachCapture(db,item,file);
  if(state!=="saved")return json({state});
  validate(db);
  if(!await publishRevision(env,db,rev))return json({retry:true},409);
  return json({state:"saved",count:file.count,source:file.source});
}
