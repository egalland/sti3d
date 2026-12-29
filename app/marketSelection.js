// Read-time classification. An event and a product family are independent.
// Old records used e.g. "Saint-Valentin · Lithophanies" as one category.
export const occasions = [
  {id:'saint-valentin', name:'Saint-Valentin', match:/\b(?:saint ?valentin|st valentin|valentine ?s?(?: day)?)\b/, season:[1101,214]},
  {id:'noel', name:'Noël', match:/\b(?:noel|christmas|xmas|avent|reveillon de noel)\b/, season:[901,1225]},
  {id:'halloween', name:'Halloween', match:/\bhalloween\b/, season:[801,1031]},
  {id:'paques', name:'Pâques', match:/\b(?:paques|easter)\b/, season:[101,430]},
  {id:'meres', name:'Fête des Mères', match:/\b(?:fete des meres|mother s day)\b/, season:[301,607]},
  {id:'peres', name:'Fête des Pères', match:/\b(?:fete des peres|father s day)\b/, season:[401,621]},
  {id:'nouvel-an', name:'Nouvel An', match:/\b(?:nouvel an|new year|saint sylvestre)\b/, season:[1001,101]},
  {id:'rentree', name:'Rentrée', match:/\b(?:rentree|back to school)\b/, season:[601,930]},
  {id:'mariage', name:'Mariage', match:/\b(?:mariages?|wedding)\b/},
  {id:'anniversaire', name:'Anniversaire', match:/\b(?:anniversaires?|birthday)\b/}
]
export const fold=s=>String(s??'').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim()
export function productTags(item){
  const parts=(item.category||'').split(/\s*[·›>]\s*/).filter(Boolean)
  const category=fold(parts[0]),full=fold(item.category),title=fold(item.title)
  const events=occasions.filter(e=>item.events?.includes(e.id)||e.match.test(full)||e.match.test(title))
  const pure=events.some(e=>category===fold(e.name)||category===fold(e.id))
  let family=(pure?parts.slice(1).join(' · '):item.category)||'Autres'
  if(events.some(e=>e.id==='saint-valentin')&&/^(double lecture|doubles? prenoms?)$/.test(fold(family)))family='Doubles prénoms'
  if(fold(family)==='decorations')family='Décoration'
  return {events,family}
}
function inSeason(events,end){
  const today=Number(end.slice(5).replace('-',''))
  return !events.length||events.some(({season})=>{
    if(!season)return true
    const [start,stop]=season
    return start<=stop?today>=start&&today<=stop:today>=start||today<=stop
  })
}

// Public Colissimo domicile rates in mainland France. Use a packaging allowance;
// accessories and actual parcel weight must be checked before listing.
// https://www.laposte.fr/tarif-colissimo
export function postage(item){
  if(!(item.spec?.grams>0))return null
  const grams=item.spec.grams/(item.batch||1)+100
  const rate=[[250,5.49,5.79],[500,7.59,7.99],[750,9.29,9.79],[1000,9.59,10.09],[2000,11.19,11.79]]
    .find(([limit])=>grams<=limit)
  if(!rate)return null
  // At year-end allow for the next season's prices.
  const year=item.date>='2026-12-01'?2027:2026
  return {grams,year,price:rate[year===2027?2:1]}
}

// All-in test price. Remove the residual shipping from the snapshot before
// counting full postage. Percentage fees are recalculated on the delivered sale.
export function deliveredTest(item,mode=item.mode,edit={}){
  const calc=item.options?.[mode]?.calc, settings=item.assumptions?.settings, parcel=postage(item)
  if(!calc||!settings||!(item.price>0)||!(item.spec?.seconds>0))return null
  const {fee,shipping,margin,loss}=settings
  if(![calc.cost,fee,shipping,margin,loss].every(Number.isFinite)||fee+margin>=100||loss>=100)return null
  const list=item.shippingFrance
  const compare=Number.isFinite(list)?item.price+list:null
  const test=parcel&&compare!=null?item.price+Math.min(list,parcel.price):null
  const price=edit.price??test,port=edit.port??(parcel?Math.max(shipping,parcel.price):null)
  const extra=edit.extra??0
  if(![price,port,extra].every(v=>Number.isFinite(v)&&v>=0&&v<=1e6)||!price)return null
  const fixed=calc.cost-shipping-item.price*fee/100+port+extra
  const cost=fixed+price*fee/100,net=price-cost
  const hours=item.spec.seconds/3600/(item.batch||1)/(1-loss/100)
  const ceil=x=>Math.ceil(x*100-1e-8)/100
  return {compare,price,cost,net,port,extra,parcel,hour:net/hours,rate:net/price*100,
    target:ceil(fixed/(1-(fee+margin)/100)),breakEven:ceil(fixed/(1-fee/100)),goal:margin}
}

export const minima={net:5,hour:3}
const fresh=(date,end)=>!!date&&date<=end&&Date.parse(end)-Date.parse(date)<30*86400000
function evidence({item:i,demand:d},end){
  // Never reuse the seller's delta, a badge or a lifetime simulation as an
  // article-level sale. Do not rank a volume inflated by a large seller ratio.
  const monthly=fresh(i.salesDate,end)&&Number.isFinite(i.monthlySales)?i.monthlySales:null
  if(monthly===0)return {level:0,label:'Volume mensuel nul sur la fiche'}
  if(monthly>0)return {level:i.salesType==='observed'?5:4,label:(i.salesType==='observed'?'':'≈ ')+monthly+' vente'+(monthly>1?'s':'')+'/mois sur la fiche'}
  const p=d.period
  if(p?.units>0&&fresh(p.from,end)&&fresh(p.to,end))
    return {level:3,label:(p.units<1?'Moins de 1 vente':('≈ '+Math.round(p.units)+' vente'+(Math.round(p.units)>1?'s':'')))+' en '+p.days+' j · estimation '+p.confidence.toLowerCase()}
  const days=d.window?.days?.filter(day=>fresh(day.date,end))||[]
  if(days.length){
    const count=days.reduce((sum,d)=>sum+d.n,0)
    return {level:days.length>1?2:1,label:count+' avis en 30 j · '+(days.length>1?days.length+' dates':'signal faible')}
  }
  const change=d.comparison
  if(change?.article>0&&change.store>=change.article&&fresh(change.from,end)&&fresh(change.to,end))
    return {level:1,label:'Hausse des avis de la fiche en 30 j'}
  return {level:0,label:'Pas encore de signal récent sur la fiche'}
}
function restriction(item){
  const text=fold(item.rights)
  return /\b(nc|non commercial\w*|usage (?:strictement )?(?:prive|personnel)|vente (?:de ses impressions est exclue|non autorisee|interdite)|aucune vente|interdit\w* (?:a la vente|de vendre)|univers protege|personnage protege)\b/.test(text)
}
export function assess(group,end){
  const {item:i,latest}=group, tags=productTags(i),signal=evidence(group,end)
  const test=deliveredTest(i),option=i.options?.[i.mode],stock=option?.status
  // v22 stored this specific case as a message. Other unknown stock states
  // (unweighed spool, unknown material) are not eligible for the shortlist.
  const pending=stock==='unknown'&&i.unsure&&(option.pending??(option.reason==='Une impression en cours n’est pas ventilée par bobine.'))
  const target=i.assumptions?.settings?.margin
  const blocked=restriction(i)
  const reasons=[]
  if(!latest||!fresh(i.date,end))reasons.push('Prix à actualiser')
  if(!inSeason(tags.events,end))reasons.push('Hors saison')
  if(!signal.level)reasons.push(signal.label)
  if(i.spec?.x2d!==true)reasons.push(i.spec?.x2d===false?'Profil incompatible avec la X2D':'Profil X2D à valider')
  if(stock!=='ok'&&!pending)reasons.push(stock==='missing'?'Filament insuffisant':'Disponibilité du filament inconnue')
  if(blocked)reasons.push('Restriction de vente signalée')
  if(i.assumptions?.settings?.machine==null)reasons.push('Amortissement à compléter')
  if(!test)reasons.push(i.shippingFrance==null?'Livraison en France à chiffrer':'Coût livré à compléter')
  else {
    if(test.rate<target)reasons.push('Marge sous l’objectif de '+target+' %')
    if(test.net<minima.net)reasons.push('Moins de '+minima.net+' € par vente')
    if(test.hour<minima.hour)reasons.push('Moins de '+minima.hour+' € par heure machine')
  }
  return {...group,...tags,trial:{test,signal,blocked,reasons,stock,pending,selected:!reasons.length}}
}
export function shortlist(groups){
  // One spot per listing. Different colour/lot prices do not multiply demand.
  const sorted=groups.filter(g=>g.trial.selected).sort((a,b)=>{
    const x=a.trial,y=b.trial
    return y.signal.level-x.signal.level||Number(y.stock==='ok')-Number(x.stock==='ok')||
      y.test.hour-x.test.hour||y.test.net-x.test.net||a.item.uid.localeCompare(b.item.uid)
  })
  const seen=new Set()
  return sorted.filter(({item})=>!seen.has(item.id)&&seen.add(item.id))
}
