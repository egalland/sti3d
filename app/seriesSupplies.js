import {isTool,requirement,supplyNames,unitFor} from './seriesKits.js'

export const categories=[
  {id:'click',label:'Porte-clés et montage',keys:['switch','ring','glue','pads']},
  {id:'paint',label:'Peinture',keys:['paint','pots','brush','sealed']},
  {id:'pack',label:'Emballage',keys:['compact','gift','ribbon','filler','outer','box','card','tape']},
  {id:'tools',label:'Outillage',keys:['opener','flat','cutter','pipettes']}
]

export const titles={...supplyNames,switch:'Switchs de clavier MX',ring:'Anneaux de porte-clés',glue:'Colle instantanée',
  sealed:'Palettes prêtes à offrir',paint:'Peinture acrylique',pots:'Pots vides de 3 ml',brush:'Pinceaux pour les kits',
  card:'Papier cartonné A4',pads:'Pastilles de fixation',ribbon:'Ruban satin de 10 mm'}
export const hints={
  switch:'Un ou deux switchs selon le modèle. Vérifie la croix, le retour de la touche et la tenue dans le boîtier sur un exemplaire.',
  ring:'Anneau avec chaînette. Vérifie le passage dans le trou imprimé et la résistance à la traction.',
  glue:'Pour les parties fixes uniquement. Mets la dose à zéro si le montage tient sans colle. Les doses initiales reprennent le forfait de départ et restent à mesurer.',
  pads:'Pour les plaques murales. Vérifie la tenue sur le support choisi.',
  paint:'Le lot contient six couleurs. Saisis les ml par flacon et le volume restant de la couleur la moins fournie.',
  pots:'Six pots par kit à remplir, en plus de la peinture. Aucune dépense de pots avec une palette prête.',
  sealed:'Six mini-pots déjà remplis. Cette option remplace les bidons et les pots vides.',
  brush:'Un pinceau fourni par kit. Vérifie sa longueur avant de choisir la boîte.',
  card:'Une feuille par panier à découper avec le patron A4.',
  filler:'Calage des coffrets et des paniers. Ajuste le poids de papier après un essai d’expédition.',
  compact:'Boîte à fenêtre de 20,3 × 15,2 × 5 cm. Les deux collections utilisent le même format. Vérifie les cotes intérieures.',
  gift:'Boîte blanche de présentation à fenêtre, 20 × 20 × 5 cm. Vérifie les cotes intérieures avant de commander.',
  ribbon:'Ruban pour le tour et le nœud du coffret. Saisis la réserve en centimètres.',
  outer:'Caisse extérieure de 25 × 25 × 10 cm pour expédier le coffret à fenêtre. Prévois du calage dans le colis.',
  tape:'Pour les languettes et la poignée du panier. Mesure la longueur après le premier montage.',
  box:'Une boîte par kit. Le calcul du coût complet la compte dans l’emballage, une seule fois.',
  opener:'Le bec écarte les spires de l’anneau pour y enfiler la chaînette. À tester sur tes anneaux.',
  flat:'Pour tenir la chaînette ou fermer les maillons ouverts.',
  cutter:'Pour ébavurer les petites pièces en plastique. Réserve-la au plastique.',
  pipettes:'Pour doser la peinture à l’atelier. Prévois une pipette par couleur si tu les gardes séparées.'
}

const fmt=(n,d=4)=>n.toLocaleString('fr-FR',{maximumFractionDigits:d})
const euro=n=>n.toLocaleString('fr-FR',{style:'currency',currency:'EUR'})
export const amount=(k,n)=>fmt(n)+unitFor(k)+(k==='paint'?' / teinte':'')
const singular={switch:'switch',ring:'anneau',sealed:'palette',pots:'pot',brush:'pinceau',card:'feuille',box:'boîte',
  pads:'pastille',pipettes:'pipette',flat:'pince',cutter:'pince',opener:'pince',gift:'coffret',compact:'coffret',outer:'carton'}
export function packLabel(k,n){
  if(k==='paint')return '6 × '+fmt(n)+' ml'
  if(['tape','ribbon'].includes(k)&&n>=100)return fmt(n/100)+' m'
  if(k==='filler'&&n>=1000)return fmt(n/1000)+' kg'
  if(unitFor(k))return amount(k,n)
  return fmt(n)+' '+(singular[k]||'unité')+(n<=1?'':['brush','ring'].includes(k)?'x':'s')
}
export function rateLabel(k,r){
  if(k==='paint')return euro(r*1000/6)+' / L'
  if(k==='filler')return euro(r*1000)+' / kg'
  if(['tape','ribbon'].includes(k))return euro(r*100)+' / m'
  return (r>0&&r<.01?fmt(r,5)+' €':euro(r))+' / '+(k==='glue'?'g':singular[k]||'unité')
}
export const sizeLabel=k=>k==='paint'?'ml par couleur':['tape','ribbon'].includes(k)?'cm par rouleau':unitFor(k)===' g'?'g par lot':'Unités par lot'
export const supplier=url=>new URL(url).hostname.replace(/^www\./,'')
export const terms=s=>s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,' ').trim()

// Comparer uniquement le montant des lots entiers. La fiche et les conditions
// restent visibles avant de choisir une autre référence ou un palier.
function cheaperPack(offers,tiers,line){
  if(!line.packs)return null
  const choices=[...offers.filter(o=>!o.market?.out&&!o.brushes),...tiers.filter(t=>!t.market?.out&&t.min<=line.missing).map(t=>({...t,count:1}))]
  let best=null
  for(const item of choices){
    const r=requirement({...item,stock:line.stock,rate:item.price/item.count},line.required)
    if(r.buy+1e-8<(best?.buy??line.buy))best=r
  }
  return best
}

// Le tarif saisi reste celui du plan. Deux variantes de même prix peuvent avoir des liens différents.
export function offerFor(offers,line){
  if(line.ref)return offers.find(o=>!o.brushes&&o.ref===line.ref&&o.count===line.count)
  const matches=offers.filter(o=>!o.brushes&&o.count===line.count&&o.price===line.price)
  return matches.find(o=>!o.market?.out)||matches[0]
}

// Le besoin est déjà regroupé par référence dans le plan des séries.
// Les outils sont ajoutés à la liste d’achat, jamais à la marge par article.
export function supplies(catalog,plan,need){
  const wanted=new Map(need.map(line=>[line.key,line.required]))
  const lines=categories.flatMap(({id,label,keys})=>keys.filter(key=>Object.hasOwn(plan.packing,key)).map(key=>{
    const v=plan.packing[key],tool=isTool(key)
    const result=requirement(v,tool?v.target||0:wanted.get(key)||0)
    const offers=[...catalog.offers[key],...(catalog.baskets?.offers||[]).filter(o=>o.key===key)]
    const tier=!v.ref&&key==='sealed'&&v.count===1?catalog.easter.tiers.find(t=>t.price===v.price):null
    const offer=offerFor(offers,v)||(tier?offers[0]:null)
    const search=terms([label,titles[key],supplyNames[key],hints[key],...offers.map(o=>o.name+' '+supplier(o.url))].join(' '))
    const warn=offer?.market?.out?'Cette référence est en rupture. Choisis une offre disponible.':
      v.ref&&offer?.price!==v.price?'Le tarif enregistré diffère du dernier relevé. Vérifie le prix avant de commander.':
      tier&&result.packs>0&&tier.min>result.packs?'Prix à partir de '+tier.min+' palettes. Vérifie le palier avant de commander.':''
    const cheaper=cheaperPack(offers,key==='sealed'?catalog.easter.tiers:[],result)
    return {key,group:id,tool,...result,offers,offer,tier,warn,search,cheaper}
  }))
  const orders=lines.filter(x=>x.packs)
  const sum=f=>lines.reduce((acc,x)=>acc+f(x),0)
  return {lines,orders,used:sum(x=>x.tool?0:x.cost),hardware:sum(x=>x.tool?x.buy:0),consumables:sum(x=>x.tool?0:x.buy),total:sum(x=>x.buy)}
}

export function byShop(rows){
  const groups=new Map()
  for(const x of rows){
    const shop=x.offer?supplier(x.offer.url):'Tarif personnel'
    if(!groups.has(shop))groups.set(shop,{shop,items:[],total:0,notes:new Set()})
    const group=groups.get(shop)
    group.items.push(x)
    group.total+=x.buy
    for(const note of [x.warn,x.offer?.note])if(note)group.notes.add(note)
  }
  return [...groups.values()]
}

export function orderText(report,title,asOf){
  const out=['Strate 3D · Fournitures',title,'Tarifs de référence du '+asOf,'']
  for(const {shop,items,total,notes} of byShop(report.orders)){
    out.push(shop+' · '+euro(total))
    for(const x of items){
      out.push('• '+titles[x.key]+' — '+x.packs+' × '+packLabel(x.key,x.count)+' à '+euro(x.price)+' = '+euro(x.buy),
        '  Besoin '+amount(x.key,x.required)+' · réserve '+amount(x.key,x.stock)+
        (x.tool?' · après achat '+amount(x.key,x.left+x.required):' · reste prévu '+amount(x.key,x.left)))
      if(x.offer)out.push('  '+x.offer.name,'  '+x.offer.url)
    }
    out.push(...notes,'')
  }
  out.push('Lots de consommables · '+euro(report.consumables),'Outillage choisi · '+euro(report.hardware),
    'Total estimé hors livraison et minimums de commande · '+euro(report.total),
    'Hors filament et forfaits. Aucune commande passée.')
  return out.join('\n')
}
