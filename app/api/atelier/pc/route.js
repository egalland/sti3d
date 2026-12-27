import {env} from 'cloudflare:workers'
import {json} from '../../access'
import {syncAms} from '../ams-sync.js'
import {relayInfo} from '../../../live-x2d.js'
import {pcAction,isRelay,Problem} from '../core.js'
export const dynamic='force-dynamic'
export async function POST(req){
 if(!(await isRelay(req.headers.get('x-strate-pc'),env.STRATE_PC_DIGEST)))return json({error:'Accès refusé.'},403)
 if(Number(req.headers.get('content-length'))>90000)return json({error:'Trop volumineux.'},413)
 try{
   const body=await req.json(),now=Date.now()
   const result=await pcAction(env.DB,body,now)
   if(body.op==='poll'||body.op==='status'){
     try{await syncAms(env,relayInfo(body,now).live,now)}
     catch{console.warn('Synchronisation AMS différée au prochain relevé.')}
   }
   return json(result)
 }
 catch(e){return json({error:e instanceof Problem?e.message:'Message invalide.'},e.status||400)}
}
