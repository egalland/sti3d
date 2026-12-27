import {env} from 'cloudflare:workers'
import {denied,json} from '../access'
import {marketContext,marketHistory,makeReport,saveReport,validDay,verifyMarket} from '../../market.js'
import {initializeJournal} from '../../journal.js'
import {studioUpdate} from '../../studioImport.js'
import {readSignals,saveSignals} from '../../marketSignals.js'
import {follow} from '../../marketView.js'
export const dynamic='force-dynamic'

async function workshop(){
  const last=await env.DB.prepare('SELECT * FROM snapshots ORDER BY rev DESC LIMIT 1').first()
  if(!last)return null
  const file=await env.BUCKET.get(last.object)
  if(!file)return null
  const db=initializeJournal(await file.json(),env.STRATE_JOURNAL_CSV)
  return last?.rev===1?studioUpdate(db,env.STRATE_JOURNAL_CSV,env.STRATE_STUDIO_UPDATE):db
}
function history(before){
  if(before&&!validDay(before))return json({error:'Date de lecture invalide.'},400)
  return marketHistory(env.BUCKET,before).then(async data=>json(before?data:{...data,signals:await readSignals(env.BUCKET)}))
}
export async function GET(request){
  const guard=await denied(request);if(guard)return guard
  return history(new URL(request.url).searchParams.get('before'))
}
// A device signature can request only the market report, a reduced planning
// view or today's observations. No general file, ledger or account access.
export async function POST(request){
  const sig=request.headers.get('x-strate-signature')
  if(!sig||request.headers.has('origin')||request.headers.has('sec-fetch-site'))return json({error:'Signature requise.'},403)
  const size=Number(request.headers.get('content-length'))
  if(!size||size>512000)return json({error:'Taille refusée.'},413)
  const body=await request.arrayBuffer()
  if(body.byteLength!==size)return json({},400)
  const msg=await verifyMarket(body,sig,env.STRATE_MARKET_PUBLIC_KEY)
  if(!msg)return json({error:'Signature invalide ou expirée.'},403)
  if(msg.action==='history')return history(msg.before)
  if(msg.action==='signals'){
    try{return json(await saveSignals(env.BUCKET,msg.data))}
    catch(e){return json({error:e.message},400)}
  }
  const db=await workshop()
  if(!db)return json({error:'Atelier indisponible.'},503)
  if(msg.action==='context'){
    const {days,more}=await marketHistory(env.BUCKET)
    const panel=new Map()
    for(const day of days)for(const item of day.items){
      if(panel.has(item.uid))continue
      const {id,key,title,variant,price,monthlySales,modelId,makerworld}=item
      panel.set(item.uid,{date:day.date,id,key,title,variant,price,monthlySales,modelId,makerworld,shop:item.shop})
    }
    const signals=await readSignals(env.BUCKET)
    const trends=new Map(follow(days,30,signals).map(g=>[g.item.uid,g.demand]))
    const summaries=[...panel.entries()].map(([uid,item])=>{
      const recent=signals.find(d=>d.everbee?.[item.id]!=null)
      const key='s-'+item.shop?.toLowerCase()
      const counter=signals.find(d=>d.shop?.[key]!=null)
      const demand=trends.get(uid)
      const w=demand?.window
      return {...item,everbee:recent?.everbee[item.id],everbeeDate:recent?.date,shopTotal:counter?.shop[key],shopDate:counter?.date,
        reviews30:w?{from:w.from,to:w.to,visible:w.count||w.complete?w.count:null,complete:w.complete,dated:w.dated,
          last:w.days[0]?.date,scenario:w.scenario,checked:w.checked}:null,
        stratePeriod:demand?.period,strateReason:demand?.reason,reviewDelta:demand?.comparison,
        historicalScenario:demand?.simulation,latestBadge:demand?.badge?.badge,badgeDate:demand?.badge?.date}
    })
    return json({...marketContext(db),panel:summaries,more})
  }
  let report
  try{report=makeReport(msg.data,db)}catch(e){return json({error:e.message},400)}
  const saved=await saveReport(env.BUCKET,report)
  return json({date:saved.date,at:saved.at,total:saved.items.length,saved:report.items.map(i=>i.uid)})
}
