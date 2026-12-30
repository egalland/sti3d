import {parisDay,validDay} from './market.js'
import {follow} from './marketView.js'
import {isEaster} from './seriesKits.js'

const day=86400000
const elapsed=(end,start)=>(Date.parse(end)-Date.parse(start))/day
const median=values=>{
  const a=[...values].sort((a,b)=>a-b)
  return (a[Math.floor((a.length-1)/2)]+a[Math.floor(a.length/2)])/2
}
const usable=n=>Number.isFinite(n)&&n>=0

// Preserve the distinction between an article signal and a seller counter.
// The window moves with the Paris date even between market checks.
export function seriesEvidence(catalog,days,signals,today=parisDay()){
  const wanted=new Set(catalog.products.flatMap(p=>p.refs.map(r=>r.id)))
  const current=days.filter(d=>d.date<=today&&elapsed(today,d.date)<30)
  const observations=signals.filter(d=>d.date<=today)
  if(current[0]?.date!==today)current.unshift({date:today,items:[]})
  const rows={}
  for(const {item:i,demand} of follow(current,30,observations)){
    if(!wanted.has(i.id))continue
    const w=demand.window
    const line={id:i.id,shop:i.shop,title:i.title,date:i.date,price:i.price,
      count:w?.count||w?.complete?w.count:null,checked:w?.checked,complete:w?.complete,
      from:w?.from,to:w?.to,units:null,method:'none'}
    const p=demand.period
    if(usable(i.monthlySales)&&validDay(i.salesDate)&&elapsed(today,i.salesDate)<30){
      Object.assign(line,{units:i.monthlySales,method:i.salesType==='observed'?'observed':i.everbee?'export':'estimate',asOf:i.salesDate})
    }else if(p&&p.days>=14&&usable(p.units)&&elapsed(today,p.to)<=7&&p.confidence!=='Fragile'){
      // Keep the period itself visible. A normalised rate is only a comparison scenario.
      Object.assign(line,{units:p.units*30/p.days,method:'period',period:p})
    }else if(w?.count>0&&usable(w.scenario?.units)&&elapsed(today,w.checked)<30){
      Object.assign(line,{method:'reviews',units:w.scenario.units,sales:w.scenario.sales,ratings:w.scenario.ratings,asOf:w.scenario.asOf})
    }
    const prior=rows[i.id]
    // Multi-option listings use one shared signal. Never sum their variants.
    if(!prior||prior.units==null&&line.units!=null||line.method==='observed'&&prior.method!=='observed')rows[i.id]=line
  }
  return {today,latest:days.find(d=>d.date<=today)?.date??null,rows}
}

export function benchmark(product,evidence){
  const all=product.refs.map(r=>({...evidence?.rows?.[r.id],...r}))
  const present=all.filter(x=>usable(x.units))
  const close=present.filter(x=>!x.indirect)
  const used=close.length?close:present
  const byShop=new Map()
  for(const r of used){
    const seller=r.shop?.toLowerCase()||r.id
    if(!byShop.has(seller))byShop.set(seller,new Map())
    byShop.get(seller).set(r.id,r.units)
  }
  const sellers=[...byShop.values()].map(s=>median(s.values()))
  const fragile=!close.length||sellers.length<2||used.some(x=>x.method==='reviews'||x.method==='estimate')
  return {all,used,sellers:sellers.length,units:sellers.length?median(sellers):null,indirect:!!used.length&&!close.length,fragile}
}

export function forecast(product,evidence,settings,choice,today=parisDay()){
  const bench=benchmark(product,evidence)
  const cutoff=isEaster(product)?settings.easterCutoff:settings.cutoff
  const days=product.seasonal?Math.max(0,1+elapsed(cutoff,today)):30
  const manual=choice.target!=null
  const estimate=manual?choice.target:bench.units==null?null:bench.units*days/30*settings.share/100
  const goal=days&&estimate!=null?Math.round(estimate*settings.coverage/100):0
  const gap=Math.max(0,goal-(choice.stock||0))
  return {bench,days,manual,estimate:days?estimate:0,goal,gap}
}
