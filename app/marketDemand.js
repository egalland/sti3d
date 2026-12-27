// Inputs are observations, never inferred zeros. One row per Etsy listing,
// even when several colours / sizes have separate costs in the workshop.
function observed(values,key,shop){
  const v=values?.[key]??values?.['index-'+key]
  return v?.shop===shop?v:null
}
const descending=(a,b)=>b.date.localeCompare(a.date)
function changedBackwards(rows,field){
  let last
  for(const row of rows){
    if(row[field]==null)continue
    if(last!=null&&row[field]>last)return true
    last=row[field]
  }
  return false
}
function observations({item,shop},signals){
  const seller=item.shop?.toLowerCase(),points=new Map()
  function get(date){
    if(!points.has(date))points.set(date,{date})
    return points.get(date)
  }
  for(const p of shop.samples)Object.assign(get(p.date),{sales:p.total,salesLink:p.link,salesIndex:!!p.indexed})
  for(const {date,evidence} of signals){
    if(!evidence)continue
    for(const [name,key] of [['article','i-'+item.id],['store','s-'+seller],['badge','b-'+item.id]]){
      const o=observed(evidence,key,seller)
      if(o)Object.assign(get(date),{[name]:o.value,[name+'Link']:o.source,[name+'Index']:o.indexed})
    }
  }
  return [...points.values()].sort(descending)
}
// Check the full set of tracked observations before filtering out sparse
// listings. A contradiction on one listing affects the denominator for all.
function conflicts(listings,bounds){
  const invalid=new Set(),byDay=new Map(),deltas=new Map()
  let inconsistent=false
  for(const rows of listings.values()){
    const paired=rows.filter(p=>p.article!=null&&p.store!=null)
    for(const point of paired){
      const total=(byDay.get(point.date)||0)+point.article
      byDay.set(point.date,total)
      if(total>point.store)invalid.add(point.date)
    }
    if(!bounds)continue
    const within=r=>r.date>=bounds[0]&&r.date<=bounds[1]
    if(changedBackwards(rows.filter(within),'article'))inconsistent=true
    const active=paired.filter(within)
    if(active.length<2)continue
    const first=active.at(-1),last=active[0]
    const key=first.date+'/'+last.date
    const sum=(deltas.get(key)||0)+last.article-first.article
    deltas.set(key,sum)
    if(sum>last.store-first.store)inconsistent=true
  }
  if(bounds&&[...invalid].some(d=>d>=bounds[0]&&d<=bounds[1]))inconsistent=true
  return {invalid,inconsistent}
}
const indexed=p=>!!(p.salesIndex||p.articleIndex||p.storeIndex)
function estimate(rows,bounds){
  const paired=rows.filter(p=>p.article!=null&&p.store!=null)
  const current=paired[0],previous=paired.at(-1),badge=rows.find(p=>p.badge!=null)
  const comparison=paired.length>1?{from:previous.date,to:current.date,article:current.article-previous.article,store:current.store-previous.store}:null
  const p=paired.find(p=>p.sales!=null)
  const simulation=p&&p.sales>0&&p.article>0&&p.article<=p.store?
    {date:p.date,total:p.sales,article:p.article,store:p.store,units:p.sales*p.article/p.store,indexed:indexed(p)}:null
  const result={rows,comparison,simulation,badge,dated:rows.some(p=>p.article!=null),paired:!!current,period:null}
  const missing=reason=>({...result,reason})
  if(!result.dated)return missing('Il manque le nombre exact d’avis de cet article à une date connue.')
  if(!current)return missing('Il manque le total des avis de la boutique à la même date.')
  if(current.article>current.store)return missing('Les deux compteurs d’avis sont incohérents.')
  if(!bounds)return missing('Il faut deux dates avec le compteur de ventes et les avis de la boutique.')
  const [start,end]=bounds
  const selection=rows.filter(p=>p.date>=start&&p.date<=end)
  const a=selection.at(-1),b=selection[0]
  if(a?.date!==start||b?.date!==end||a.article==null||b.article==null)
    return missing('Il manque les avis de la fiche à une des deux dates retenues pour la boutique.')
  if(['store','sales','article'].some(field=>changedBackwards(selection,field))||selection.some(r=>r.store!=null&&r.article>r.store))
    return missing('Un compteur a baissé ou les totaux se contredisent. Vérifie les relevés.')
  const sales=b.sales-a.sales,store=b.store-a.store,article=b.article-a.article
  if(article>store)return missing('La hausse des avis de la fiche dépasse celle de la boutique.')
  if(!sales)return missing('Le compteur de ventes est stable. Des annulations peuvent masquer des achats.')
  if(!article)return missing('Aucun nouvel avis sur la fiche. Des ventes restent possibles.')
  if(store<5)return missing('Moins de cinq nouveaux avis boutique. La part de l’article est encore trop incertaine.')
  const days=(Date.parse(end)-Date.parse(start))/86400000
  const indirect=indexed(a)||indexed(b)
  const matched=selection.find(r=>r.badge!=null)?.badge??null
  // A badge is an independent, qualitative signal. Never multiply a
  // volume by an arbitrary coefficient or extrapolate to a 30-day rate.
  const fragile=days<14||store<20||article<3||indirect
  const period={from:start,to:end,days,sales,store,article,units:sales*article/store,indexed:indirect,
    badge:matched,confidence:fragile?'Fragile':'Indicative',concordant:matched===true}
  return {...result,period}
}
export function attachDemand(groups,signals){
  const sellers=new Map()
  for(const group of groups){
    const key=group.item.shop?.toLowerCase()||''
    if(!sellers.has(key))sellers.set(key,new Map())
    const listings=sellers.get(key)
    if(!listings.has(group.item.id))listings.set(group.item.id,observations(group,signals))
  }
  const results=new Map()
  for(const [shop,listings] of sellers){
    // Share common endpoints and denominator across a seller's catalogue.
    const dates=[...listings.values()][0].filter(p=>p.store!=null&&p.sales!=null).map(p=>p.date)
    const bounds=dates.length>=2?[dates.at(-1),dates[0]]:null
    const {invalid,inconsistent}=conflicts(listings,bounds)
    for(const [id,rows] of listings){
      const r=estimate(rows,bounds)
      if(invalid.has(r.simulation?.date)||inconsistent)r.simulation=null
      if(inconsistent||invalid.has(rows.find(p=>p.article!=null&&p.store!=null)?.date)){
        r.period=null
        r.reason='Les avis des fiches et de la boutique se contredisent. Vérifie les relevés.'
      }
      results.set(shop+'/'+id,r)
    }
  }
  return groups.map(g=>({...g,demand:results.get((g.item.shop?.toLowerCase()||'')+'/'+g.item.id)}))
}
