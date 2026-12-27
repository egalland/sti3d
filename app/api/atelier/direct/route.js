import {env} from 'cloudflare:workers'
import {denied,json} from '../../access'
export const dynamic='force-dynamic'
export async function GET(req){
 const guard=await denied(req);if(guard)return guard
 const row=await env.DB.prepare("SELECT seen,info FROM atelier_relay WHERE id='desktop'").first()
 return json({now:Date.now(),pc:row?{seen:row.seen,...JSON.parse(row.info)}:null})
}
