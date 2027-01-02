import {env} from 'cloudflare:workers'
import {json,headers} from '../../access'
import {syncAms,authorizeProfile} from '../ams-sync.js'
import {relayInfo} from '../../../live-x2d.js'
import {pcAction,isRelay,Problem,activeSource} from '../core.js'
export const dynamic='force-dynamic'
export async function POST(req){
 if(!(await isRelay(req.headers.get('x-strate-pc'),env.STRATE_PC_DIGEST)))return json({error:'Accès refusé.'},403)
 if(Number(req.headers.get('content-length'))>90000)return json({error:'Trop volumineux.'},413)
 try{
   const body=await req.json(),now=Date.now()
   if(body.op==='profileCheck')return json({profile:await authorizeProfile(env,body.id,now)})
   if(body.op==='source'){
     const src=await activeSource(env.DB,body,now)
     const file=await env.BUCKET.get('blobs/'+src.hash)
     if(!file||file.size!==src.size)return json({error:'3MF indisponible.'},404)
     return new Response(file.body,{headers:{...headers,'Content-Type':'application/octet-stream','Content-Length':String(src.size)}})
   }
   const result=await pcAction(env.DB,body,now)
   if(body.op==='poll'||body.op==='status'){
     try{
       const accept=body.op==='poll'&&body.profileSync===1&&!result.job&&!body.busy
       const profile=await syncAms(env,relayInfo(body,now).live,now,accept)
       if(profile)result.profile=profile
     }
     catch{console.warn('Synchronisation AMS différée au prochain relevé.')}
   }
   return json(result)
 }
 catch(e){return json({error:e instanceof Problem?e.message:'Message invalide.'},e.status||400)}
}
