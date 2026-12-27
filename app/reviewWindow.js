// Only dates and counts, never reviewer identities or review texts.
// A date is the publication date of the review, not the purchase date.
const day=86400000
function histogram(dates){
  const map=new Map()
  for(const d of dates)map.set(d,(map.get(d)||0)+1)
  return map
}
export function normalizeDates(row,source,seller,checked,isDay){
  const path=source?.match(/^https:\/\/www\.etsy\.com\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?listing\/(\d+)(?:\/[^/]+)?\/?$/i)
  const {asOf=null,status,dates,total=null,ratio=null}=row
  if(!path||path[1]!==row.id||!['partial','complete','missing'].includes(status))
    throw Error('Vérifie la source et la couverture des avis de la fiche.')
  if((asOf!=null&&(!isDay(asOf)||asOf>checked))||!Array.isArray(dates)||dates.length>5000||
     dates.some(d=>!isDay(d)||d>(asOf||checked))||total!=null&&(!Number.isSafeInteger(total)||total<dates.length||total>1e8))
    throw Error('Dates ou nombre d’avis incohérents.')
  if(status==='complete'&&(asOf!==checked||total!==dates.length)||status==='missing'&&dates.length)
    throw Error('Un historique complet exige toutes les dates et un total vérifié le jour du relevé.')
  let shopDates=[]
  if(row.shopDates!=null){
    if(!Array.isArray(row.shopDates)||row.shopDates.length>5000||row.shopDates.some(d=>!isDay(d)||d>checked)||status==='complete')
      throw Error('Vérifie les avis rattachés par le lien de la boutique.')
    shopDates=[...row.shopDates].sort().reverse()
  }
  let calibration=null
  if(ratio!=null){
    const {sales,ratings,rounded}=ratio
    if(!asOf||!Number.isSafeInteger(sales)||sales<1||sales>1e8||!Number.isSafeInteger(ratings)||
       ratings<1||ratings>sales||ratings<(total||0)||typeof rounded!=='boolean'||(rounded&&sales%100!==0))
      throw Error('Les ventes et évaluations du vendeur doivent provenir de la même fiche datée.')
    calibration={sales,ratings,rounded}
  }
  return {shop:seller,asOf,status,source,dates:[...dates].sort().reverse(),shopDates,total,ratio:calibration}
}
export function reviewWindow(item,signals,rows,end){
  const seller=item.shop?.toLowerCase()
  const snapshots=[]
  for(const s of signals){
    const entry=s.reviewDates?.[item.id]
    if(entry&&entry.shop===seller&&s.date<=end)snapshots.push({...entry,checked:s.date})
  }
  if(!snapshots.length)return null
  snapshots.sort((a,b)=>b.checked.localeCompare(a.checked))
  const from=new Date(Date.parse(end)-29*day).toISOString().slice(0,10)
  const counts=new Map()
  // Competing excerpts may contain the same review. Keep the highest number
  // independently seen for each calendar day. A full snapshot supersedes older ones.
  for(const s of snapshots){
    for(const [dates,source] of [[s.dates,s.source],[s.shopDates||[],'https://www.etsy.com/shop/'+item.shop]]){
      for(const [d,n] of histogram(dates)){
        if(n>(counts.get(d)?.n||0))counts.set(d,{date:d,n,source})
      }
    }
    if(s.status==='complete')break
  }
  const days=[...counts.values()].sort((a,b)=>b.date.localeCompare(a.date))
  const recent=days.filter(p=>p.date>=from&&p.date<=end)
  const count=recent.reduce((n,p)=>n+p.n,0)
  const dated=days.reduce((n,p)=>n+p.n,0)
  const last=snapshots[0]
  const complete=last.status==='complete'&&last.asOf===end
  const exact=rows.find(p=>p.date>=from&&p.date<=end&&p.sales>=p.store&&p.store>0)
  // Rounded figures are used solely as approximate ratios, never as new
  // counter readings or to compute changes in sales.
  const ref=snapshots.find(s=>s.ratio&&s.asOf>=from&&s.asOf<=end)
  const ratio=exact?{sales:exact.sales,ratings:exact.store,rounded:false,asOf:exact.date,source:exact.salesLink||exact.storeLink}:
    ref?{...ref.ratio,asOf:ref.asOf,source:ref.source}:null
  const conflict=last.asOf===end&&last.total!=null&&dated>last.total
  const scenario=count&&ratio&&!conflict?{...ratio,units:count*ratio.sales/ratio.ratings}:null
  return {from,to:end,days,count,dated,complete,scenario,checked:last.checked,asOf:last.asOf,total:last.total,source:last.source}
}
