import {env} from "cloudflare:workers";
import {json,denied} from "../../access";
import {isRelay} from "../core.js";
export const dynamic="force-dynamic";

// The relay can propose an archive. Only the owner can read, inspect and
// attach it through the ordinary versioned save. Never expose the vault to the PC.
const proposal="inbox/gallery.json";
export async function PUT(req){
  if(!await isRelay(req.headers.get("x-strate-pc"),env.STRATE_PC_DIGEST))return json({},403);
  const size=Number(req.headers.get("content-length")),hash=req.headers.get("x-strate-sha256");
  if(!req.body||req.headers.get("content-type")!=="application/zip"||
    !Number.isSafeInteger(size)||size<22||size>90*1024*1024||!/^[a-f0-9]{64}$/.test(hash||""))return json({},400);
  const type="application/zip";
  try{
    await env.BUCKET.put("blobs/"+hash,req.body,{
      onlyIf:{etagDoesNotMatch:"*"},sha256:hash,httpMetadata:{contentType:type}
    });
    await env.BUCKET.put(proposal,JSON.stringify({name:"galerie.zip",type,size,hash}));
    return json({ok:true});
  }catch{return json({error:"Dépôt impossible."},400)}
}
export async function GET(req){
  const guard=await denied(req);if(guard)return guard;
  const object=await env.BUCKET.get(proposal);
  return json({file:object?await object.json():null});
}
