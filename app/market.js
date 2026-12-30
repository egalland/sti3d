import {makerLink,modelSpec} from './maker.js'
import {listingLink} from './etsy.js'
import {fallbackCosts,simulate,readCosts} from './profit.js'
import {filamentPlan} from './filamentPlan.js'
import {occasions} from './marketSelection.js'

const clean=(s,n=250)=>typeof s==='string'?s.replace(/[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/g,' ').replace(/\s+/g,' ').trim().slice(0,n):''
const requireValue=(ok,msg)=>{if(!ok)throw new Error(msg)}
const number=(n,max=1000000,int=false)=>{
  if(n==null)return null
  requireValue(Number.isFinite(n)&&n>=0&&n<=max&&(!int||Number.isSafeInteger(n)),'Montant ou quantité invalide.')
  return n
}
const pos=(n,max=1000000,int=false)=>number(n,max,int)||null
export const parisDay=(now=new Date())=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Paris',day:'2-digit',month:'2-digit',year:'numeric'}).format(now)
export const validDay=s=>typeof s==='string'&&/^20\d\d-\d\d-\d\d$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s
export function marketPhoto(s){
  if(typeof s!=='string'||s.length>450||!/^https:\/\/i\.etsystatic\.com\/[0-9]+\/[a-zA-Z0-9_/.~-]+\.(jpg|jpeg|webp|png|avif)$/i.test(s)||s.includes('..'))return null
  return s
}
const main=m=>m.versions?.find(v=>v.id===m.main)||m.versions?.[0]
export function availableStock(db){
  const spools=(db.spools||[]).map(s=>({...s}))
  let unsure=false,held=0
  for(const row of db.journal||[]){
    if(row.status!=='printing'||row.stockStatus==='debited')continue
    let accounted=0
    for(const [material,g,slot] of row.studioParts||[]){
      const matched=spools.filter(s=>!s.archived&&!s.incoming&&s.slot&&s.slot.toUpperCase()===slot?.toUpperCase())
      const s=matched[0]
      if(matched.length!==1||!Number.isFinite(s.remaining)||!g||!s.material?.toUpperCase().startsWith(material.toUpperCase())){unsure=true;continue}
      const debit=(s.history||[]).filter(h=>h.journalId===row.id&&h.delta<0).reduce((a,b)=>a-b.delta,0)
      const pending=Math.max(0,g-debit)
      s.remaining=Math.max(0,Math.round((s.remaining-pending)*1e6)/1e6)
      s.estimatedStock=true
      held+=pending
      accounted+=g
    }
    if(!accounted||Math.abs(accounted-(row.estimatedG||accounted))>.000001)unsure=true
  }
  return {spools,unsure,held:Math.round(held*1000)/1000}
}
export function marketContext(db){
  const {held,unsure,spools}=availableStock(db)
  const {values:settings}=readCosts({...fallbackCosts,...db.settings})
  return {settings,held,unsure,
    stock:spools.filter(s=>!s.archived&&!s.incoming).map(s=>[s.material,s.colorName,s.color,s.unweighed?null:s.remaining,!!s.estimatedStock]),
    models:(db.models||[]).map(m=>{
      const spec=modelSpec(m,main(m))
      return {id:m.id,name:m.name,url:makerLink(m.makerworld)?.url,grams:spec.grams,minutes:spec.seconds?spec.seconds/60:null,material:spec.material,x2d:spec.x2d,plates:spec.plates}
    })}
}
function snapshot(input,db,stock){
  const id=input?.id,key=input?.key||'standard'
  requireValue(listingLink(id)&&typeof key==='string'&&/^[a-z0-9_-]{1,48}$/.test(key),'Annonce ou variante invalide.')
  const title=clean(input.title,120),signal=clean(input.signal,400)
  requireValue(title&&signal,'Intitulé et source de la demande requis.')
  const image=marketPhoto(input.image)
  requireValue(!input.image||image,'Photo Etsy invalide.')
  const price=pos(input.price)
  const salesSource=clean(input.salesSource)
  const monthlySales=number(input.monthlySales,100000000,true)
  const salesType=monthlySales===null?null:input.salesType
  requireValue(monthlySales===null||(salesSource&&['estimate','observed'].includes(salesType)),'Précise la nature et la source du volume mensuel.')
  const model=input.modelId?(db.models||[]).find(m=>m.id===input.modelId):null
  requireValue(!input.modelId||model,'Modèle de la collection introuvable.')
  const ref=makerLink(model?.makerworld||input.makerworld)
  requireValue(model||!input.makerworld||ref,'Lien MakerWorld invalide.')
  const scenario=input.scenario||{}
  const grams=pos(scenario.grams),minutes=pos(scenario.minutes)
  const parts=scenario.parts||[]
  requireValue(Array.isArray(parts)&&parts.length<=32&&parts.every(p=>pos(p?.grams)&&/^#[A-Fa-f0-9]{6}$/.test(p.color)&&clean(p.material||scenario.material,50)),'Répartition des couleurs invalide.')
  if(parts.length)requireValue(grams&&Math.abs(parts.reduce((n,p)=>n+p.grams,0)-grams)<.000001,'Poids des couleurs incohérent.')
  const spec=model?modelSpec(model,main(model)):{
    grams,seconds:minutes?minutes*60:null,material:clean(scenario.material,50),plates:pos(scenario.plates,1000,true),
    x2d:typeof scenario.x2d==='boolean'?scenario.x2d:null,
    parts:parts.map(p=>({material:clean(p.material||scenario.material,50),color:p.color,grams:p.grams})),
    source:scenario.kind==='profile'&&ref?'Profil MakerWorld':'Scénario indicatif'
  }
  const events=input.events??[]
  requireValue(Array.isArray(events)&&events.length<=occasions.length&&events.every(id=>occasions.some(e=>e.id===id)),'Événement non reconnu.')
  const item={id,key,uid:id+'-'+key,title,shop:clean(input.shop,80),category:clean(input.category,60)||'Autres',events:[...new Set(events)],image,price,
    variant:clean(input.variant),regularPrice:pos(input.regularPrice),shippingFrance:number(input.shippingFrance),material:clean(input.material,120),
    signal,monthlySales,salesType,salesSource,badge:input.bestsellerAtIndex===true,reviews:number(input.articleReviewsAtIndex,1e8,true),
    age:number(input.signalIndexAgeMonths,120,true),limits:clean(input.limits,500),rights:clean(input.rights,350)||'Origine et autorisation à vérifier.',
    makerworld:ref?.url||null,match:clean(input.match,650),modelId:model?.id||null,modelName:model?.name||null,
    reference:/^https:\/\/(?:polyzon\.org|slisearch\.com)\/[a-zA-Z0-9._/-]+$/.test(input.reference||'')?input.reference:null,
    spec,batch:pos(scenario.batch,10000,true)||1,held:stock.held,unsure:stock.unsure}
  // Per unit provisions are floors, never added a second time to an existing setting.
  const cfg={...fallbackCosts,...db.settings}
  const manual=number(scenario.manualMinutes,1440)??10
  const labourRate=number(scenario.hourly,1000)??15
  const extra=number(scenario.extra)??0
  const costs={...cfg,fee:Math.max(cfg.fee,number(scenario.fee,99)??11.64),
    fixed:Math.max(cfg.fixed,number(scenario.fixed)??.50),shipping:Math.max(cfg.shipping,number(scenario.port)??1.50),
    labour:Math.max(cfg.labour,manual*labourRate/60),loss:Math.max(cfg.loss,number(scenario.loss,99)??5)}
  const {values:settings,error}=readCosts(costs)
  requireValue(!error,error)
  item.assumptions={manual,labourRate,extra,settings}
  const plans=filamentPlan({spools:stock.spools,settings},spec)
  item.options={}
  for(const [mode,plan] of Object.entries(plans)){
    const pending=stock.unsure&&plan.status==='ok'
    const status=pending?'unknown':plan.status
    const option={status,pending,reason:pending?'Une impression en cours n’est pas ventilée par bobine.':plan.reason}
    if(price&&spec.grams&&spec.seconds&&plan.filament!=null){
      const calc=simulate({...settings,pack:settings.pack+extra},{sale:price,quantity:item.batch,batch:item.batch,
        minutes:spec.seconds/60,grams:spec.grams,kgPrice:plan.filament*1000/spec.grams})
      requireValue(!calc.error,calc.error)
      const {netPerPiece,margin,unitCost,breakEven,suggested,perHour,filament,electricity,amortization,maintenance,variableFees}=calc
      option.calc={net:netPerPiece,margin,cost:unitCost,breakEven,suggested,perHour,
        filament:filament/item.batch,electricity:electricity/item.batch,equipment:(amortization+maintenance)/item.batch,fees:variableFees/item.batch+settings.fixed}
    }
    item.options[mode]=option
  }
  item.mode=['original','black','white'].find(m=>item.options[m].status==='ok')||'original'
  return item
}
export function makeReport(data,db,now=new Date()){
  const date=parisDay(now)
  requireValue(data?.date===date,'Seul le relevé du jour à Paris peut être complété.')
  requireValue(Array.isArray(data.items)&&data.items.length>0&&data.items.length<=100,'Envoie de 1 à 100 annonces par lot.')
  const stock=availableStock(db)
  const items=data.items.map(row=>snapshot(row,db,stock))
  requireValue(new Set(items.map(i=>i.uid)).size===items.length,'Même annonce et même variante en double.')
  return {date,at:now.toISOString(),items}
}
export function combineReports(old,next){
  if(old&&old.date!==next.date)throw Error('Jour incompatible.')
  const index=new Map((old?.items||[]).map(i=>[i.uid,i]))
  for(const i of next.items)index.set(i.uid,i)
  return {...next,items:[...index.values()]}
}
export async function saveReport(bucket,report){
  const key='market-v1/'+report.date+'.json'
  for(let n=0;n<3;n++){
    const prev=await bucket.get(key)
    const result=combineReports(prev?await prev.json():null,report)
    const saved=await bucket.put(key,JSON.stringify(result),{onlyIf:prev?{etagMatches:prev.etag}:{etagDoesNotMatch:'*'}})
    if(saved)return result
  }
  throw Error('Relevé concurrent, réessaie.')
}
export async function marketHistory(bucket,before){
  const prefix='market-v1/'
  let cursor,keys=[]
  do{
    const page=await bucket.list({prefix,cursor,limit:1000})
    keys.push(...page.objects.map(o=>o.key.slice(prefix.length,-5)).filter(d=>validDay(d)&&(!before||d<before)))
    cursor=page.truncated?page.cursor:null
  }while(cursor)
  keys.sort().reverse()
  const dates=keys.slice(0,14)
  const days=await Promise.all(dates.map(async d=>(await bucket.get(prefix+d+'.json')).json()))
  return {days,more:keys.length>dates.length?dates.at(-1):null,total:keys.length}
}
export async function verifyMarket(body,signature,pubkey,now=Date.now(),purpose='market'){
  try{
    if(!pubkey||!signature||signature.length>100)return null
    const bytes=s=>Uint8Array.from(atob(s),x=>x.charCodeAt(0))
    const key=await crypto.subtle.importKey('spki',bytes(pubkey),{name:'ECDSA',namedCurve:'P-256'},false,['verify'])
    if(!await crypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},key,bytes(signature),body))return null
    const message=JSON.parse(new TextDecoder().decode(body))
    const allowed=purpose==='series'?['seriesAsset','seriesManifest','seriesCheck','priceRead','priceWrite']:['context','history','save','signals']
    if(!Number.isSafeInteger(message.time)||Math.abs(message.time-now/1000)>180||!allowed.includes(message.action))return null
    return message
  }catch{return null}
}
