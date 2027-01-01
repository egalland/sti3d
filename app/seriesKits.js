// Conserver la peinture en ml PAR couleur. Un assortiment est épuisé dès
// qu’une teinte vient à manquer, même si d’autres flacons sont pleins.
export const kitParts=['sealed','paint','pots','brush','card','filler','box']
export const attachments=['glue','pads','tape']
export const tools={opener:1,flat:1,cutter:1,pipettes:6}
export const giftParts=['gift','compact','ribbon','outer']
export const optionalParts=[...attachments,...Object.keys(tools),...giftParts]
export const isEaster=p=>!!p.kit&&p.occasion!=='valentine'
export const isTool=key=>Object.hasOwn(tools,key)
// Une page par modèle de coffret. La carte est déjà comprise dans la provision de protection.
export function paintSheets(n){
  if(!Number.isSafeInteger(n)||n<0)throw RangeError('Nombre de coffrets invalide.')
  const sheets=Math.ceil(n/4)
  return {sheets,extra:sheets*4-n}
}
export const supplyNames={switch:'Switchs',ring:'Anneaux',sealed:'Palettes prêtes',paint:'Peinture par teinte',
  pots:'Godets vides',brush:'Pinceaux',card:'Kraft A4',filler:'Frisure de papier',box:'Boîtes postales',
  glue:'Colle instantanée',pads:'Pastilles adhésives',tape:'Ruban double face',opener:'Pince à anneaux brisés',
  flat:'Pince plate',cutter:'Pince coupante à ras',pipettes:'Pipettes de dosage',
  gift:'Coffret carré',compact:'Coffret rectangulaire',ribbon:'Ruban satin',outer:'Carton d’expédition'}
export const kitDefaults={mode:'sealed',dose:2.5,extra:10,minutes:3,grass:8,protection:.35}
export const unitFor=key=>key==='paint'?' ml':['glue','filler'].includes(key)?' g':['tape','ribbon'].includes(key)?' cm':''
export const kitOptions=(catalog,prefs)=>catalog.easter?{...kitDefaults,...(catalog.offers.gift?{crinkle:15,ribbon:140,boxMode:catalog.offers.compact?'compact':'gift'}:{}),...prefs.kit}:null
const round=n=>Math.round(n*1e6)/1e6
export const paintDose=k=>round(k.dose*(1+k.extra/100))
export const supplyKeys=packing=>['switch','ring',...kitParts,...attachments,...giftParts].filter(k=>Object.hasOwn(packing,k))

export function supplyPreset(catalog,index){
  return Object.fromEntries(kitParts.flatMap(key=>{
    const ref=catalog.offers[key]
    if(ref.length<2||!ref[index]||ref[index].market?.out)return []
    const {count,price}=ref[index]
    return [[key,{count,price}]]
  }))
}

export function freight(catalog,kit){
  const key=kit?.boxMode
  const offer=catalog.boxFreight?.[key]
  return offer?{...offer,each:offer.fee/offer.count}:null
}

export function kitNeed(k,p){
  if(!p.kit)return {}
  const bulk=k.mode==='bulk'
  if(p.kit==='gift')return {sealed:bulk?0:1,paint:bulk?paintDose(k):0,pots:bulk?6:0,brush:1,
    [k.boxMode||'gift']:1,outer:1,ribbon:k.ribbon??140,filler:k.crinkle??15}
  return {sealed:bulk?0:1,paint:bulk?paintDose(k):0,pots:bulk?6:0,brush:1,
    card:p.kit==='basket'?1:0,filler:p.kit==='basket'?k.grass:0,box:1}
}

export function requirement(offer,needed){
  const required=round(needed)
  const missing=Math.max(0,round(required-offer.stock))
  const packs=Math.ceil(missing/offer.count-1e-10)||0
  return {...offer,required,missing,packs,buy:packs*offer.price,left:round(offer.stock+packs*offer.count-required),
    cost:offer.rate*required}
}

export function paintOptions(plan,n,tiers=[]){
  const {kit:k,packing:a,settings:s}=plan
  const dose=paintDose(k)
  const perSet=Math.floor(a.paint.count/dose+1e-9)
  const paint=requirement(a.paint,dose*n),pots=requirement(a.pots,n*6)
  const ready=requirement(a.sealed,n)
  const labour=k.minutes*s.labour/60
  const bulkUnit=paint.rate*dose+pots.rate*6
  // Le point de comparaison démarre sans réserve. Il tient compte des
  // conditionnements entiers, des tarifs par palier et du temps de dosage.
  const ladder=tiers.filter(t=>!t.market?.out&&t.min>1&&t.price>0)
  const priceFor=count=>Math.min(a.sealed.rate,...ladder.filter(t=>count>=t.min).map(t=>t.price))
  const effort=count=>Math.ceil(count*dose/a.paint.count-1e-10)*a.paint.price+
    Math.ceil(count*6/a.pots.count)*a.pots.price+count*labour
  let first=null,lastUneconomic=0
  for(let size=1;size<=999;size++){
    const packed=Math.ceil(size/a.sealed.count)*a.sealed.count
    if(effort(size)<packed*priceFor(packed)-1e-8){first??=size}
    else lastUneconomic=size
  }
  const steady=lastUneconomic===999?null:lastUneconomic+1
  return {dose,perSet,paint,pots,ready,labour,bulkUnit,readyUnit:ready.rate,
    costBulk:bulkUnit+labour,delta:ready.rate-bulkUnit-labour,buyBulk:paint.buy+pots.buy,
    buyReady:ready.buy,first,steady,firstPrice:first?priceFor(Math.ceil(first/a.sealed.count)*a.sealed.count):null}
}

export function parcelOptions(catalog,p){
  if(!p.kit)return catalog.delivery||[]
  const weight=p.parcel??catalog.easter.post[0].max
  const band=catalog.easter.post.find(x=>weight<=x.max)
  if(!band)return []
  return ['home','relay'].map(k=>({name:'Colissimo '+(k==='home'?'à domicile':'en point de retrait')+' · '+band.max+' g',
    price:band[k],condition:'France métropolitaine · '+catalog.easter.event.slice(0,4)+' · colis pesé jusqu’à '+band.max+' g',
    url:'https://www.laposte.fr/tarif-colissimo'}))
}
