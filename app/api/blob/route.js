import {env} from "cloudflare:workers";
import {denied,headers,json} from "../access";
import {byteRange} from "../../printMedia.js";
export const dynamic="force-dynamic";
function key(request){
  const value=new URL(request.url).searchParams.get("hash");
  return /^[a-f0-9]{64}$/.test(value)? "blobs/"+value : null;
}
export async function GET(request){
  const guard=await denied(request);if(guard)return guard;
  const k=key(request); if(!k)return json({},400);
  const range=request.headers.get("range");
  if(range){
    const meta=await env.BUCKET.head(k);
    if(meta?.httpMetadata?.contentType==="video/mp4"){
      const part=byteRange(range,meta.size);
      if(!part)return new Response(null,{status:416,headers:{...headers,"Content-Range":"bytes */"+meta.size}});
      const clip=await env.BUCKET.get(k,{range:part});
      if(!clip?.body)return json({},404);
      return new Response(clip.body,{status:206,headers:{...headers,"Content-Type":"video/mp4","Accept-Ranges":"bytes",
        "Content-Length":String(part.length),"Content-Disposition":"inline","Content-Security-Policy":"default-src 'none'; sandbox",
        "Content-Range":"bytes "+part.offset+"-"+(part.offset+part.length-1)+"/"+meta.size}});
    }
  }
  const object=await env.BUCKET.get(k);
  if(!object)return json({error:"Fichier introuvable."},404);
  const mime=object.httpMetadata?.contentType;
  if(mime==="video/mp4")return new Response(object.body,{headers:{...headers,"Content-Type":mime,"Content-Disposition":"inline",
    "Accept-Ranges":"bytes","Content-Length":String(object.size),"Content-Security-Policy":"default-src 'none'; sandbox"}});
  const image=/^image\/(webp|jpeg|png|avif)$/.test(mime);
  return new Response(object.body,{headers:{...headers,"Content-Type":image?mime:"application/octet-stream","Content-Disposition":image?"inline":"attachment","Content-Security-Policy":"default-src 'none'; sandbox"}});
}
export async function PUT(request){
  const guard=await denied(request);if(guard)return guard;
  const k=key(request);if(!k||!request.body)return json({},400);
  const length=Number(request.headers.get("content-length"));
  if(!length||length>90*1024*1024)return json({error:"Fichier vide ou supérieur à 90 Mio."},413);
  if(!await env.BUCKET.head(k)){
    await env.BUCKET.put(k,request.body,{sha256:k.slice(6),httpMetadata:{contentType:request.headers.get("content-type")||"application/octet-stream"}});
  }
  return json({ok:true});
}
