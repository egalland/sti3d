import {env} from 'cloudflare:workers'
import {denied,json} from '../../access'
import {saveSignals} from '../../../marketSignals.js'
export const dynamic='force-dynamic'
export async function POST(request){
  const guard=await denied(request);if(guard)return guard
  if(!Number(request.headers.get('content-length'))||Number(request.headers.get('content-length'))>256000)return json({},413)
  try{
    const data=await request.json()
    if(!['everbee','shop','evidence'].includes(data?.kind)||data.kind==='evidence'&&data.entries?.some(r=>r.indexed!==false))return json({},400)
    return json(await saveSignals(env.BUCKET,data))
  }catch(e){return json({error:e.message},400)}
}
