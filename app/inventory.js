import {supplier,packLabel,rateLabel,offerFor} from './seriesSupplies.js'

// Afficher le prix normalisé, tout en conservant la taille et la valeur du lot.
// Les paliers d'un vendeur sont distincts des lots concurrents plus grands.
export const iconsGrid=['switch','ring','glue','pads','paint','pots','brush','sealed',
  'card','tape','filler','box','opener','flat','cutter','pipettes']
export function tile(catalog,key){
  const grid=iconsGrid.includes(key)?iconsGrid:['gift','ribbon',null,'outer']
  const i=grid.indexOf(key==='compact'?'gift':key),n=Math.sqrt(grid.length)
  const file=catalog.inventory?.[n===4?'atlas':'extra']
  if(i<0||!file)return null
  return {backgroundImage:'url("/api/series?asset='+file+'")',
    backgroundSize:n*100+'% '+n*100+'%',backgroundPosition:100*(i%n)/(n-1)+'% '+100*Math.floor(i/n)/(n-1)+'%'}
}
const precise=n=>n.toLocaleString('fr-FR',{minimumFractionDigits:2,maximumFractionDigits:n<.01?5:n<1?4:2})+' €'
export function costLabel(key,rate){
  const base=rateLabel(key,rate).split(' / ')
  const factor=key==='paint'?1000/6:key==='filler'?1000:['tape','ribbon'].includes(key)?100:1
  return [precise(rate*factor),base[1]]
}
export const shop=o=>o.storeName||supplier(o.url)
export const confirmedOn=(o,day)=>!!day&&o?.market?.status==='ok'&&!o.market.out&&o.market.checked===day&&o.market.day===day
export function compareOffers(catalog,line,day=catalog.monitor?.today){
  const k=line.key
  const rows=line.offers.map(o=>({...o,rate:o.price/o.count,lot:packLabel(k,o.count),
    storeName:catalog.baskets?.stores[o.store]?.name,imported:!!catalog.baskets?.stores[o.store]?.import}))
    .sort((a,b)=>Number(!!a.market?.out)-Number(!!b.market?.out)||a.rate-b.rate||a.price-b.price)
  const available=rows.filter(o=>!o.market?.out)
  const best=available[0]
  const confirmed=available.find(o=>confirmedOn(o,day))
  const tiers=k==='sealed'&&best?catalog.easter.tiers.filter(t=>!t.market?.out&&t.min>1&&t.price<best.rate)
    .map(t=>({min:t.min,rate:t.price,lot:packLabel(k,t.min),price:t.price*t.min,shop:shop(best),real:true,market:t.market})):[]
  const volume=available.filter(o=>available.some(q=>o.count>q.count&&o.rate<q.rate))
    .map(o=>({...o,real:available.some(q=>o.url===q.url&&o.count>q.count&&o.rate<q.rate),shop:shop(o)}))
  const discounts=[...tiers,...volume].sort((a,b)=>Number(b.real)-Number(a.real)||a.rate-b.rate||a.price-b.price)
  const selected=offerFor(available.filter(o=>o.price===line.price),line)
  return {rows,best,confirmed,discounts,selected}
}
export function supplyPage(search){
  const p=new URLSearchParams(search)
  return p.get('vue')==='plan'?'plan':['atelier','serie'].includes(p.get('panier'))?'basket':'stock'
}
