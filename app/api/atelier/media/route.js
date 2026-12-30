import {env} from "cloudflare:workers";
import {json} from "../../access";
import {isRelay} from "../core.js";
import {publishRevision} from "../../revisions.js";
import {validate} from "../../../backup.js";
import {validItem,mediaPlan,attachMedia} from "../../../printMedia.js";
export const dynamic="force-dynamic";

const relay=req=>isRelay(req.headers.get("x-strate-pc"),env.STRATE_PC_DIGEST);
const sha=h=>typeof h==="string"&&/^[a-f0-9]{64}$/.test(h);
const bad=()=>json({error:"Média invalide."},400);
async function latest(){
  const last=await env.DB.prepare("SELECT rev,object FROM snapshots ORDER BY rev DESC LIMIT 1").first();
  if(!last)return {db:{journal:[]},rev:0};
  const object=await env.BUCKET.get(last.object);
  return {db:await object.json(),rev:last.rev};
}

// Le relais peut déposer uniquement un média manquant pour une tâche reconnue.
// Le contenu est vérifié par R2 au fil de l'envoi. Aucune lecture de fichier par le relais.
export async function PUT(req){
  if(!await relay(req))return json({},403);
  const size=Number(req.headers.get("content-length")),hash=req.headers.get("x-strate-sha256");
  const type=req.headers.get("content-type");
  if(!sha(hash)||!req.body||!Number.isSafeInteger(size)||size<24||size>90*1024*1024)return bad();
  let item;
  try{item=JSON.parse(req.headers.get("x-strate-media"))}catch{return bad()}
  if(!validItem(item))return bad();
  const video=type==="video/mp4";
  if(video?item.kind!=="clip":type!==(item.kind==="plate"?"image/png":"image/jpeg")||size>4*1024*1024)return bad();
  const {db}=await latest();
  if(!mediaPlan(db,[item])[0]?.[video?"video":"preview"])return json({retry:true},409);
  const key="blobs/"+hash;
  if(!await env.BUCKET.head(key)){
    await env.BUCKET.put(key,req.body,{sha256:hash,httpMetadata:{contentType:type}});
  }
  return json({ok:true});
}

async function descriptor(hash,type,name){
  if(!sha(hash))throw Error();
  const file=await env.BUCKET.get("blobs/"+hash,{range:{offset:0,length:24}});
  if(!file?.body||file.httpMetadata?.contentType!==type)throw Error();
  const bytes=new DataView(await file.arrayBuffer());
  if(bytes.byteLength<24||(type==="video/mp4"?bytes.getUint32(4)!==0x66747970:
    type==="image/png"?bytes.getUint32(0)!==0x89504e47:bytes.getUint16(0)!==0xffd8))throw Error();
  return {hash,size:file.size,type,name};
}

export async function POST(req){
  if(!await relay(req))return json({},403);
  const size=Number(req.headers.get("content-length"));
  if(!size||size>384*1024)return bad();
  let input;
  try{input=await req.json()}catch{return bad()}
  const {items,uploads}=input||{};
  if(!Array.isArray(items)||items.length>1200||!items.every(validItem))return bad();
  const {db,rev}=await latest();
  if(uploads==null){
    const rows=db.journal||[];
    return json({plan:mediaPlan(db,items),counts:{rows:rows.length,images:rows.filter(r=>r.preview).length,
      videos:rows.filter(r=>r.timelapse).length}});
  }
  if(!Array.isArray(uploads)||uploads.length>16)return bad();
  const files=[];
  try{
    for(const {i,video,preview} of uploads){
      if(!Number.isSafeInteger(i)||!items[i]||files[i])return bad();
      const f=files[i]={},item=items[i];
      if(video){
        if(item.kind!=="clip"||!Number.isSafeInteger(item.durationMs)||item.durationMs<0||item.durationMs>86400000)return bad();
        f.video=await descriptor(video,"video/mp4","timelapse.mp4");
      }
      if(preview)f.preview=item.kind==="plate"?await descriptor(preview,"image/png","plateau.png"):
        await descriptor(preview,"image/jpeg","impression.jpg");
    }
  }catch{return bad()}
  const result=attachMedia(db,items,files);
  if(result.images||result.videos){
    validate(db);
    if(!await publishRevision(env,db,rev))return json({retry:true},409);
  }
  return json(result);
}
