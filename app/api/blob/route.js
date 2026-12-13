import {env} from "cloudflare:workers";
import {denied,headers,json} from "../access";
export const dynamic="force-dynamic";
function key(request){
  const value=new URL(request.url).searchParams.get("hash");
  return /^[a-f0-9]{64}$/.test(value)? "blobs/"+value : null;
}
export async function GET(request){
  const guard=denied(request);if(guard)return guard;
  const k=key(request); if(!k)return json({},400);
  const object=await env.BUCKET.get(k);
  if(!object)return json({error:"Fichier introuvable."},404);
  const mime=object.httpMetadata?.contentType;
  const image=/^image\/(webp|jpeg|png|avif)$/.test(mime);
  return new Response(object.body,{headers:{...headers,"Cache-Control":"private, max-age=86400, immutable","Content-Type":image?mime:"application/octet-stream","Content-Disposition":image?"inline":"attachment","Content-Security-Policy":"default-src 'none'; sandbox"}});
}
export async function PUT(request){
  const guard=denied(request);if(guard)return guard;
  const k=key(request);if(!k||!request.body)return json({},400);
  const length=Number(request.headers.get("content-length"));
  if(!length||length>90*1024*1024)return json({error:"Fichier vide ou supérieur à 90 Mio."},413);
  if(!await env.BUCKET.head(k)){
    await env.BUCKET.put(k,request.body,{sha256:k.slice(6),httpMetadata:{contentType:request.headers.get("content-type")||"application/octet-stream"}});
  }
  return json({ok:true});
}
