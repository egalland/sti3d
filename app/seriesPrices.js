import {parisDay,validDay} from './market.js'

// Le journal des prix est indépendant de l'inventaire et du manifeste signé.
// Une référence décrit un vendeur et un conditionnement, jamais un utilisateur.
const key='series-v1/prices.json'
const assert=ok=>{if(!ok)throw Error('Relevé de prix invalide.')}
const statuses=['ok','out','blocked','review']
const cent=n=>Number.isFinite(n)&&n>0&&n<=1000&&Math.abs(n*100-Math.round(n*100))<1e-7
export const validRef=x=>typeof x==='string'&&/^[a-f0-9]{16}$/.test(x)

function each(catalog,visit){
  for(const [k,list] of Object.entries(catalog.offers))for(const offer of list)visit(k,offer,offer.checked??catalog.asOf)
  for(const o of catalog.baskets?.offers||[])visit(o.key,o,catalog.baskets.checked)
  for(const o of catalog.easter?.tiers||[])if(o.min>1)visit('sealed',o,catalog.asOf,catalog.offers.sealed[0])
}

export function priceTargets(catalog){
  const found=new Map()
  each(catalog,(k,o,date,parent=o)=>{
    if(o.ref===undefined)return
    assert(validRef(o.ref)&&!found.has(o.ref)&&cent(o.price)&&validDay(date))
    found.set(o.ref,{ref:o.ref,key:k,count:parent.count,name:parent.name,seller:parent.seller||'',
      url:parent.url,price:o.price,baseDate:date,...(o.min?{min:o.min}:{})})
  })
  return found
}

export function priceHistory(catalog,before,input,day=parisDay()){
  const targets=priceTargets(catalog)
  assert(input?.date===day&&validDay(day)&&Array.isArray(input.items)&&input.items.length>0&&input.items.length<=targets.size)
  const seen=new Set()
  const records={}
  for(const ref of targets.keys())if(before?.records?.[ref])records[ref]=before.records[ref]
  for(const item of input.items){
    const {ref,status,price,method}=item||{}
    assert(targets.has(ref)&&day>=targets.get(ref).baseDate&&!seen.has(ref)&&statuses.includes(status))
    assert(Object.keys(item).every(k=>['ref','status','price','method'].includes(k)))
    assert((status==='ok'?cent(price):price===undefined)&&['site','manual'].includes(method))
    seen.add(ref)
    const list=records[ref]||[]
    const prev=list.find(r=>r.day===day)
    // Un échec de lecture ne remplace jamais une observation du même jour.
    if(prev&&['ok','out'].includes(prev.status)&&(!['ok','out'].includes(status)||prev.method==='manual'&&method!=='manual'))continue
    records[ref]=[{day,status,method,...(price?{price}:{})},...list.filter(r=>r.day!==day)]
      .sort((a,b)=>b.day.localeCompare(a.day)).slice(0,90)
  }
  return {records}
}

export function pricedCatalog(original,history,day=parisDay()){
  if(!original)return original
  const catalog=structuredClone(original)
  const monitor={today:day,last:null,ok:0,out:0,review:0,blocked:0,total:0,changes:0}
  each(catalog,(k,o,baseDate)=>{
    if(!o.ref)return
    const list=(history?.records?.[o.ref]||[]).filter(r=>r.day>=baseDate&&r.day<=day)
    const recent=list[0],stock=list.find(r=>r.status==='ok'||r.status==='out')
    const prices=list.filter(r=>r.status==='ok').map(({day,price})=>({day,price}))
    if(!prices.some(r=>r.day===baseDate))prices.push({day:baseDate,price:o.price})
    const [current,previous]=prices
    o.price=current.price
    o.market={day:current.day,checked:recent?.day||null,status:recent?.status||null,
      out:stock?.status==='out',method:recent?.method,history:prices.slice(0,14)}
    monitor.total++
    if(recent&&(!monitor.last||monitor.last<recent.day))monitor.last=recent.day
    if(recent?.day===day){
      monitor[recent.status]++
      if(recent.status==='ok'&&previous&&current.price!==previous.price)monitor.changes++
    }
  })
  const tier=catalog.easter?.tiers?.find(t=>t.min===1)
  if(tier)tier.price=catalog.offers.sealed[0].price
  if(monitor.total)catalog.monitor=monitor
  return catalog
}

async function current(bucket){
  const saved=await bucket.get(key)
  return {etag:saved?.etag,history:saved?await saved.json():null}
}
export async function readPrices(bucket,catalog){
  if(!catalog)return null
  return pricedCatalog(catalog,(await current(bucket)).history)
}
export async function survey(bucket,catalog,input){
  assert(catalog)
  const {etag,history}=await current(bucket)
  const day=parisDay()
  const next=input?priceHistory(catalog,history,input,day):history
  if(input){
    const saved=await bucket.put(key,JSON.stringify(next),{onlyIf:etag?{etagMatches:etag}:{etagDoesNotMatch:'*'}})
    if(!saved)throw Error('Relevé modifié entre-temps. Relance la vérification.')
  }
  const priced=pricedCatalog(catalog,next,day)
  const targets=[...priceTargets(priced).values()]
  const refs=new Map()
  each(priced,(_,o)=>refs.set(o.ref,o.market))
  return {date:day,monitor:priced.monitor,...(!input?{targets:targets.map(t=>{
    const m=refs.get(t.ref)
    return {...t,verified:m.day,checked:m.checked,status:m.status,out:m.out}
  })}:{})}
}
