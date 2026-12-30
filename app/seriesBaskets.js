import {tools,isTool} from './seriesKits.js'
import {packLabel,titles} from './seriesSupplies.js'

const cents=n=>Math.round(n*100)
const euros=n=>(n/100).toLocaleString('fr-FR',{style:'currency',currency:'EUR'})
const count=n=>Math.floor(n+1e-8)
export const basketKeys=['switch','ring','glue','pads','paint','pots','brush','card','tape','filler','box',...Object.keys(tools)]
export const basketDefaults={units:1,paper:'white',volume:0,brush:'any'}
export const basketLabel=o=>o.key==='card'&&o.paper==='white'?'Papier cartonné blanc A4':titles[o.key]

// Les contenants sont achetés vides. Un assortiment fournit six teintes de même volume.
// La dose de peinture est en ml par couleur et comprend déjà le surplus de remplissage.
export function basketNeeds(basis,units){
  const each={switch:1,ring:1,pots:6,brush:1,box:1,card:1,...basis}
  return {...Object.fromEntries(Object.entries(each).map(([k,v])=>[k,v*units])),...tools}
}

// Un seul lot par type. Un ensemble pots + pinceaux ne doit jamais être facturé
// deux fois. Les pinceaux séparés ne servent que si le lot n'en contient pas assez.
function choices(data,options){
  const {units,paper,volume,brush}=options
  const need=basketNeeds(data.basis,units)
  const rows=(key,n=need[key])=>data.offers.filter(o=>!o.market?.out&&o.key===key&&o.count+1e-8>=n&&
    (key!=='paint'||o.count>=volume)&&(key!=='card'||o.paper===paper)&&
    (key!=='brush'||brush!=='short'||o.short))
  return basketKeys.filter(k=>k!=='brush').map(k=>rows(k).flatMap(o=>{
    if(k!=='pots')return [[o]]
    const missing=need.brush-(o.brushes||0)
    if(missing<=0)return [[o]]
    if(brush==='bundle')return []
    return rows('brush',missing).map(item=>[o,item])
  }))
}

function describe(data,state){
  const groups=data.stores.flatMap((s,id)=>{
    const items=state.items.filter(o=>o.store===id)
    const subtotal=state.costs[id]
    if(!items.length)return []
    const shipping=subtotal>=cents(s.freeFrom)?0:cents(s.shipping)
    return [{...s,id,items,subtotal,shipping,total:subtotal+shipping}]
  })
  const shipping=groups.reduce((sum,g)=>sum+g.shipping,0)
  const hardware=state.items.reduce((sum,o)=>sum+(isTool(o.key)?cents(o.price):0),0)
  const qty={},price={}
  for(const item of state.items){
    qty[item.key]=(qty[item.key]||0)+item.count
    price[item.key]=item.price/item.count
    if(item.brushes){
      qty.brush=(qty.brush||0)+item.brushes
      // Les pinceaux sont déjà comptés dans le prix du lot de godets.
      price.brush??=0
    }
  }
  const b=data.basis,available=basketNeeds(b,1)
  const capacity=keys=>Math.min(...keys.map(k=>count(qty[k]/available[k])))
  const kits=capacity(['paint','pots','brush','card','tape','filler','box'])
  const clickers=capacity(['switch','ring','glue'])
  const full=(keys)=>keys.reduce((a,k)=>a+price[k]*available[k],0)
  const kitCost=full(['paint','pots','brush','card','tape','filler','box'])
  const clickCost=full(['switch','ring','glue'])
  return {groups,items:state.items,id:groups.map(g=>g.id).join('-'),name:groups.map(g=>g.name).join(' + '),
    imported:groups.find(g=>g.import),subtotal:state.subtotal,shipping,total:state.subtotal+shipping,
    hardware,kits,clickers,kitCost,clickCost,paintSets:capacity(['paint']),paintCost:price.paint*b.paint,
    paintML:qty.paint,plates:capacity(['pads'])}
}

// Pour une même combinaison de sites, deux sous-paniers ne diffèrent pour les
// ports futurs que par les seuils restant à atteindre. Au-delà, garder le moins
// cher est exact. Un site absent et un site à port nul restent distincts.
export function basketRoutes(data,custom={}){
  const options={...basketDefaults,...custom}
  const limits=data.stores.map(s=>cents(s.freeFrom))
  let states=[{costs:limits.map(()=>0),items:[],subtotal:0}]
  for(const group of choices(data,options)){
    if(!group.length)return []
    const next=new Map()
    for(const state of states)for(const items of group){
      const costs=state.costs.slice()
      let subtotal=state.subtotal
      for(const item of items){
        const price=cents(item.price)
        costs[item.store]+=price
        subtotal+=price
      }
      const key=costs.map((v,i)=>v?Math.min(limits[i],v):-1).join('/')
      const old=next.get(key)
      if(!old||subtotal<old.subtotal)next.set(key,{costs,subtotal,items:state.items.concat(items)})
    }
    states=next.values()
  }
  const best=new Map()
  for(const state of states){
    const value=describe(data,state)
    const old=best.get(value.id)
    if(!old||value.total<old.total)best.set(value.id,value)
  }
  return [...best.values()].sort((a,b)=>a.groups.length-b.groups.length||a.total-b.total)
}

// La saisie concerne le montant final pour la partie importée de CE panier,
// transport déjà compris. Laisser vide ne signifie jamais zéro droit.
export function compareBaskets(routes,quotes={},maxSites=2){
  const visible=routes.filter(r=>r.groups.length<=maxSites)
  const priced=visible.map(r=>{
    const value=quotes[r.id]
    const entered=typeof value==='string'&&/^\d{1,5}([.,]\d{1,2})?$/.test(value.trim())?cents(Number(value.trim().replace(',','.'))):0
    const quote=r.imported&&entered>0?entered:null
    const final=r.imported?(quote==null?null:r.total-r.imported.total+quote):r.total
    return {...r,quote,final}
  })
  const rank=(a,b)=>a.final-b.final||a.groups.length-b.groups.length
  const ranked=priced.filter(r=>r.final!=null).sort(rank)
  const choice=ranked[0]
  const rows=priced.map(r=>{
    const alternative=ranked.find(x=>x.id!==r.id)
    const threshold=r.imported&&alternative?alternative.final-r.total+r.imported.total:null
    return {...r,threshold}
  })
  return {rows,choice:rows.find(r=>r.id===choice?.id)}
}

export function basketText(data,r,options){
  const out=['Strate 3D · Panier atelier',r.name+' · relevé du '+data.checked,
    (options.units===10?'Série de 10':'Un lot de chaque type')+' · France métropolitaine · livraison standard',
    r.final==null?'Estimation avant frais d’importation · '+euros(r.total):'Total livré estimé · '+euros(r.final),'']
  for(const group of r.groups){
    out.push(group.name+' · '+euros(group.import&&r.quote?r.quote:group.total)+
      (group.import&&!r.quote?' avant frais d’importation':''),group.terms)
    for(const o of group.items){
      out.push('• '+basketLabel(o)+' · '+packLabel(o.key,o.count)+' · '+euros(cents(o.price)),
        '  '+o.name+' · '+o.seller,'  '+o.url)
      if(o.note)out.push('  '+o.note)
    }
    out.push('Articles '+euros(group.subtotal)+' · Livraison '+euros(group.shipping))
    if(group.import&&r.quote)out.push('Total de ce site saisi, tous frais compris · '+euros(r.quote))
    if(group.url)out.push(group.url)
    out.push('')
  }
  if(r.threshold>0)out.push('Pour battre la meilleure autre option chiffrée, rester sous '+euros(r.threshold)+' sur '+r.imported.name+', tout compris.')
  out.push('Outils inclus · '+euros(r.hardware)+' hors port et importation',
    'Capacité indicative · '+r.kits+' paniers à peindre, '+r.clickers+' porte-clés à un switch, '+r.plates+' plaques légères.',
    'Fournitures consommées par kit · '+euros(cents(r.kitCost))+' dont '+euros(cents(r.paintCost))+' de peinture.',
    'Fournitures consommées par porte-clés · '+euros(cents(r.clickCost))+'.',
    'Coûts unitaires hors transport, importation, outils, filament et main-d’œuvre. Vérifier les variantes et la livraison avant achat.')
  return out.join('\n')
}
