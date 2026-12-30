import {availableStock} from './market.js'
import {filamentPlan} from './filamentPlan.js'
import {fallbackCosts,readCosts} from './profit.js'
import {forecast} from './seriesDemand.js'

const sum=(values,fn)=>values.reduce((n,value)=>n+fn(value),0)
const mass=g=>Math.round(g*1e6)/1e6
const ceiling=n=>Math.ceil(n*100-1e-8)/100
export const maxUnits=999
export const parts=['switch','ring']

export function scenarios(catalog,db,prefs={}){
  const read=readCosts({...fallbackCosts,...db.settings})
  const base=read.values||fallbackCosts
  const settings={share:20,coverage:50,cutoff:catalog.cutoff,
    fee:Math.max(11.64,base.fee),fixed:Math.max(.5,base.fixed),pack:base.pack,
    labour:base.labour||15,loss:Math.max(5,base.loss),margin:base.margin,
    ...prefs.settings}
  const packing={}
  for(const key of parts){
    const first=catalog.offers[key][0]
    const v={price:first.price,count:first.count,stock:0,...prefs.packing?.[key]}
    packing[key]={...v,rate:v.price/v.count}
  }
  return {settings,packing,inventory:availableStock(db),base,complete:!read.error&&base.machine!=null,
    products:catalog.products.map(p=>({...p,stock:0,validated:false,...prefs.products?.[p.key]}))}
}

// Prefer a measured partial tray. Without a trusted slice, show separate runs.
export function runs(product,n){
  const plates=Math.floor(n/product.qty),remainder=n%product.qty
  const partial=product.partial?.[remainder]
  const single=partial?0:remainder
  return {plates,single,partial,remainder,cycles:plates+single+(partial?1:0),
    trays:[{tray:product.lot,times:plates},{tray:partial,times:partial?1:0},{tray:product.one,times:single}].filter(r=>r.times)}
}
export function batch(plan,product,n){
  if(!Number.isSafeInteger(n)||n<=0||n>maxUnits)throw Error('Quantité à imprimer invalide.')
  const run=runs(product,n)
  return {...run,...trayPrice(plan,[{product,n}],run.trays)}
}
export function mixedBatch(plan,mix){
  const rows=Object.entries(mix.items).map(([id,n])=>({product:plan.products.find(p=>p.key===id),n}))
  return {cycles:1,...trayPrice(plan,rows,[{tray:mix,times:1}])}
}

function printed(plan,trays){
  const {inventory,base}=plan
  const groups=new Map()
  for(const {tray,times} of trays)for(const p of tray.parts){
    if(!groups.has(p.color))groups.set(p.color,{...p,grams:0})
    const part=groups.get(p.color)
    part.grams=mass(part.grams+p.grams*times)
  }
  const filaments=[...groups.values()]
  const grams=mass(sum(filaments,p=>p.grams))
  const seconds=sum(trays,t=>t.tray.seconds*t.times)
  const result=filamentPlan({spools:inventory.spools,settings:base},
    {grams,seconds,material:'PLA Matte',parts:filaments}).original
  const rolls=filaments.map(p=>{
    const allocated=result.allocations.map(a=>inventory.spools.find(s=>s.id===a.spoolId))
      .find(s=>s?.color?.toUpperCase()===p.color)
    const actual=allocated?.price!=null&&allocated.price!==''&&Number.isFinite(+allocated.price)&&
      +allocated.price>=0&&+allocated.total>0
    const kg=actual?1000*allocated.price/allocated.total:p.kg??base.kg
    return {...p,kg,cost:kg*p.grams/1000,indicative:!actual,remaining:allocated?.remaining,estimated:!!allocated?.estimatedStock}
  })
  const filament=sum(rolls,r=>r.cost)
  const hours=seconds/3600
  const power=hours*base.watts/1000*base.kwh
  const equipment=hours*(((base.machine??0)+base.accessories)/base.lifetime+base.ams/base.amsLifetime+base.maintenance)
  return {grams,seconds,power,equipment,filament,rolls,status:inventory.unsure?'unknown':result.status,
    reason:inventory.unsure?'Une impression en cours reste à attribuer. Vérifie le poids disponible.':result.reason}
}

export function shopping(packing,need){
  return parts.map(key=>{
    const offer=packing[key],required=need[key]||0
    const missing=Math.max(0,required-offer.stock)
    const packs=Math.ceil(missing/offer.count)
    return {key,...offer,required,missing,packs,buy:packs*offer.price,left:offer.stock+packs*offer.count-required,
      cost:offer.rate*required}
  }).filter(x=>x.required)
}
function trayPrice(plan,rows,trays){
  const {settings:s,packing}=plan
  const total=fn=>sum(rows,r=>fn(r.product)*r.n)
  const n=total(()=>1),pieces=total(p=>p.pc)
  const measure=printed(plan,trays)
  const {filament,power,equipment}=measure
  const needs=Object.fromEntries(parts.map(k=>[k,total(p=>p[k])]))
  const supply=shopping(packing,needs)
  const hardware=sum(supply,o=>o.cost)
  const consumables=total(p=>p.consumables),inbound=total(p=>p.inbound),design=total(p=>p.design)
  const materials=filament+hardware+consumables
  const wastage=(filament+power+equipment)*s.loss/(100-s.loss)
  const wrap=total(p=>Math.min(p.manual,3)),assembly=total(p=>Math.max(0,p.manual-3))
  const upfront=materials+power+equipment+wastage+inbound+design+assembly*s.labour/60
  const shipping=total(p=>p.ship),revenue=total(p=>p.price)
  const fees=revenue*s.fee/100+s.fixed*n,pack=n*s.pack
  const distribution=shipping+fees+pack+wrap*s.labour/60
  const cost=upfront+distribution,net=revenue-cost
  const spread=(revenue-distribution)/n
  const noFee=(cost-revenue*s.fee/100)/n
  const required=spread<=0?null:Math.max(1,Math.ceil(upfront/spread-1e-8))
  const minPrice=ceiling(noFee/(1-s.fee/100))
  const targetPrice=s.fee+s.margin<100?ceiling(noFee/(1-(s.fee+s.margin)/100)):null
  return {...measure,n,pieces,supply,needs,hardware,consumables,inbound,design,materials,wastage,wrap,assembly,
    labour:(assembly+wrap)*s.labour/60,upfront,shipping,revenue,fees,pack,cost,net,spread,required,
    unitCost:cost/n,unitNet:net/n,ratio:revenue?net*100/revenue:null,minPrice,targetPrice,
    perHour:net*3600/measure.seconds,buy:sum(supply,o=>o.buy),complete:plan.complete}
}

export function stockResult(batch,sold){
  const count=Math.max(0,Math.min(batch.n,Math.floor(sold)))
  return {sold:count,unsold:batch.n-count,net:count*batch.spread-batch.upfront}
}

export function suggestion(plan,p,evidence,today){
  const f=forecast(p,evidence,plan.settings,p,today)
  const one=batch(plan,p,1),lot=batch(plan,p,p.qty)
  const limit=!p.validated?Math.max(0,1-p.stock):f.bench.fragile&&!f.manual?p.qty:maxUnits
  const capped=Math.min(f.gap,limit,maxUnits)
  let amount=capped
  let reason='Objectif après déduction des produits déjà prêts.'
  if(!f.days)reason='Date limite passée.'
  else if(f.estimate==null)reason='Aucun volume exploitable. Un objectif manuel reste possible.'
  else if(!f.gap)reason=f.goal?'Le stock de produits finis couvre l’objectif.':'Demande estimée trop faible pour constituer du stock.'
  else if(!p.validated)reason=amount?'Un exemplaire pour valider la fabrication avant la série.':'Valide le premier exemplaire avant de poursuivre.'
  else if(f.gap>capped)reason='Quantité plafonnée par prudence. Ajuste ton objectif ou simule une autre quantité.'
  const proposed=capped?batch(plan,p,capped):null
  if(proposed&&(!plan.complete||proposed.net<=0||proposed.status!=='ok')){
    amount=0
    reason=!plan.complete?'Coûts machine à compléter.':proposed.net<=0?'Aucune marge à cette quantité.':'Stock de filament à vérifier.'
  }
  return {p,one,lot,...f,amount,reason}
}

// Aggregate before rounding to packs. Two products may share the same box of switches.
export function basket(plan,rows){
  const active=rows.filter(x=>x.n>0)
  const runsTotal=key=>sum(active,x=>x[key])
  const need=Object.fromEntries(parts.map(k=>[k,sum(active,x=>x.needs[k])]))
  const supply=shopping(plan.packing,need)
  const stock=active.length?printed(plan,active.map(x=>({times:1,tray:{parts:x.rolls,seconds:x.seconds}}))):null
  return {supply,stock,buy:sum(supply,o=>o.buy),
    ...Object.fromEntries(['n','pieces','cycles','seconds','grams','upfront','net','cost','revenue','materials'].map(k=>[k,runsTotal(k)]))}
}
