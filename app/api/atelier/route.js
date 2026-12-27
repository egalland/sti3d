import {env} from 'cloudflare:workers'
import {denied,json} from '../access'
import {owner,list,Problem} from './core.js'
export const dynamic='force-dynamic'
export async function GET(req){
 const guard=await denied(req);if(guard)return guard
 return json(await list(env.DB))
}
export async function POST(req){
 const guard=await denied(req);if(guard)return guard
 if(Number(req.headers.get('content-length'))>175000)return json({error:'Lot trop grand.'},413)
 try{
   const body=await req.json()
   if(!body?.op)return json({error:'Données manquantes.'},400)
   return json(await owner(env.DB,body))
 }catch(e){return json({error:e instanceof Problem?e.message:'Impossible de valider la demande.'},e.status||400)}
}
