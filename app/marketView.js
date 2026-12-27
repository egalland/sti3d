import {attachDemand} from './marketDemand.js'
import {reviewWindow} from './reviewWindow.js'

export function shopHistory(shop,signals,first=0){
  const key='s-'+shop.toLowerCase(),points=new Map()
  let undated
  for(const s of signals){
    const exact=s.shop?.[key],cache=s.index?.[key]
    if(exact!=null)points.set(s.date,{total:exact,date:s.date,source:'Compteur Etsy'})
    if(cache?.asOf&&Date.parse(cache.asOf)>=first&&!points.has(cache.asOf))points.set(cache.asOf,{date:cache.asOf,total:cache.total,source:'Index Etsy',link:cache.source,indexed:true})
    if(cache&&!cache.asOf&&!undated)undated={...cache,seen:s.date}
  }
  const samples=[...points.values()].sort((a,b)=>b.date.localeCompare(a.date))
  const latest=samples[0],previous=samples[1]
  const delta=previous?latest.total-previous.total:null
  const span=previous?(Date.parse(latest.date)-Date.parse(previous.date))/86400000:null
  return {latest,previous,samples,delta,span,undated,indirect:!!(latest?.indexed||previous?.indexed)}
}
export function shopsOf(groups){
  const shops=new Map()
  for(const group of groups){
    const {shop}=group.item
    if(!shop)continue
    const key=shop.toLowerCase()
    if(!shops.has(key))shops.set(key,{name:shop,...group.shop,items:[]})
    shops.get(key).items.push(group.item)
  }
  return [...shops.values()].sort((a,b)=>(b.delta??-Infinity)-(a.delta??-Infinity)||
    Number(!!b.latest)-Number(!!a.latest)||Number(!!b.undated)-Number(!!a.undated)||
    (b.latest?.total??b.undated?.total??0)-(a.latest?.total??a.undated?.total??0)||a.name.localeCompare(b.name))
}
export function follow(days,period,signals=[]){
  const end=Math.max(Date.parse(days[0]?.date)||0,Date.parse(signals[0]?.date)||0)
  const first=period?end-(period-1)*86400000:0
  const active=signals.filter(s=>Date.parse(s.date)>=first)
  const byId=new Map()
  for(const day of days){
    if(Date.parse(day.date)<first)continue
    for(const item of day.items){
      const samples=byId.get(item.uid)||[]
      samples.push({...item,date:day.date})
      byId.set(item.uid,samples)
    }
  }
  const groups=[...byId.values()].map(samples=>{
    const last=samples[0],option=last.options[last.mode],calc=option.calc
    const timeline=new Map(samples.map(r=>[r.date,r]))
    for(const s of active){
      const estimate=s.everbee?.[last.id]
      if(estimate==null)continue
      const point=timeline.get(s.date)||{date:s.date}
      if(point.salesType==='observed')continue
      timeline.set(s.date,{...point,monthlySales:estimate,salesType:'estimate',salesSource:'EverBee · export CSV',everbee:true})
    }
    const history=[...timeline.values()].sort((a,b)=>b.date.localeCompare(a.date))
    const sales=history.find(r=>r.monthlySales!=null)
    const item=sales?{...last,monthlySales:sales.monthlySales,salesType:sales.salesType,salesSource:sales.salesSource,salesDate:sales.date,everbee:sales.everbee}:last
    const delta=item.price!=null&&samples[1]?.price!=null?item.price-samples[1].price:null
    return {item,calc,delta,samples,history,shop:shopHistory(item.shop||'',active,first),available:option.status==='ok'&&item.spec.x2d!==false,latest:item.date===days[0].date}
  })
  return attachDemand(groups,active).map(group=>{
    const dated=new Map(group.history.map(r=>[r.date,{...r,reviews:null}]))
    for(const p of group.demand.rows){
      if(p.article==null)continue
      dated.set(p.date,{...dated.get(p.date),date:p.date,reviews:p.article})
    }
    const window=reviewWindow(group.item,signals,group.demand.rows,new Date(end).toISOString().slice(0,10))
    return {...group,demand:{...group.demand,window},history:[...dated.values()].sort((a,b)=>b.date.localeCompare(a.date))}
  })
}
export function summary(groups){
  const prices=groups.map(g=>g.item.price).filter(Number.isFinite).sort((a,b)=>a-b)
  const middle=Math.floor(prices.length/2)
  const median=prices.length?(prices[middle]+prices[Math.floor((prices.length-1)/2)])/2:null
  return {count:groups.length,median,stock:groups.filter(g=>g.available).length,
    positive:groups.filter(g=>g.calc?.net>0).length,costed:groups.filter(g=>g.calc).length,
    volume:groups.filter(g=>g.item.monthlySales!=null).length,badges:groups.filter(g=>g.demand?.badge?.badge??g.item.badge).length}
}
export function ordered(groups,sort){
  const value=({item,calc,latest,shop})=>sort==='shop'?shop.delta:sort==='price'?item.price:sort==='profit'?calc?.net:sort==='volume'?item.monthlySales:
    sort==='hour'?calc?.perHour:(latest?8:0)+(item.badge?4:0)+(item.monthlySales!=null?2:0)+(calc?1:0)
  return [...groups].sort((a,b)=>(value(b)??-Infinity)-(value(a)??-Infinity))
}
