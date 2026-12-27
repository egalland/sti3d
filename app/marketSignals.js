import {validDay,parisDay} from './market.js'
import {normalizeDates} from './reviewWindow.js'

const prefix='market-volumes-v1/'
export async function readSignals(bucket){
  const archive=[]
  let cursor
  do{
    const page=await bucket.list({prefix,cursor,limit:1000})
    for(const obj of page.objects){
      const file=await bucket.get(obj.key)
      if(!file)continue
      const data=await file.json()
      for(const date of Object.keys(data))archive.push({date,...data[date]})
    }
    cursor=page.truncated?page.cursor:null
  }while(cursor)
  return archive.sort((a,b)=>b.date.localeCompare(a.date))
}
const isKey=v=>typeof v==='string'&&/^[1-9]\d{0,19}$/.test(v)
const count=n=>Number.isSafeInteger(n)&&n>=0&&n<=1e8
function evidence(updates,row,source,shop){
  const path=source?.match(/^https:\/\/www\.etsy\.com\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?(?:listing\/(\d+)(?:\/[^/]+)?|shop\/([a-z0-9_]+))\/?$/i)
  if(!path||(path[1]?path[1]!==row.id:path[2].toLowerCase()!==shop)||
     (!path[1]&&(row.reviews!=null||row.badge!=null))||typeof row.indexed!=='boolean')
    throw Error('Vérifie la page Etsy de la fiche ou du vendeur et la provenance du relevé.')
  if(row.reviews==null&&row.shopReviews==null&&row.badge==null)throw Error('Aucun avis ou badge renseigné.')
  if(row.reviews!=null&&row.shopReviews!=null&&row.reviews>row.shopReviews)throw Error('Les avis de la fiche dépassent ceux du vendeur.')
  for(const [key,value] of [['i-'+row.id,row.reviews],['b-'+row.id,row.badge],['s-'+shop,row.shopReviews]]){
    if(value==null)continue
    if(key.startsWith('b-')?typeof value!=='boolean':!count(value))throw Error('Avis ou badge invalide.')
    const tag=(row.indexed?'index-':'')+key
    const old=updates.get(tag)
    if(old&&old.value!==value)throw Error('Deux relevés contradictoires pour cette date.')
    if(!old)updates.set(tag,{value,shop,source,indexed:row.indexed})
  }
}
export async function saveSignals(bucket,input,now=new Date()){
  const {kind,date,entries}=input||{}
  if(!['everbee','shop','index','evidence','reviewDates'].includes(kind)||!validDay(date)||date>parisDay(now)||
     !Array.isArray(entries)||!entries.length||entries.length>1500)throw Error('Vérifie la source, la date et les lignes du relevé.')
  if(!entries.every(r=>isKey(r?.id)&&validDay(r.seen)&&(kind==='evidence'||kind==='reviewDates'||count(r.total))))
    throw Error('Seuls les nombres entiers exacts et les annonces suivies sont acceptés.')
  const byDay=new Map(),updates=new Map()
  for(const r of entries){
    if(!byDay.has(r.seen)){
      if(byDay.size>=40)throw Error('Répartis les annonces sur plusieurs imports.')
      const file=await bucket.get('market-v1/'+r.seen+'.json')
      if(!file)throw Error('Relevé de référence introuvable.')
      byDay.set(r.seen,new Map((await file.json()).items.map(i=>[i.id,i.shop])))
    }
    const lookup=byDay.get(r.seen)
    if(!lookup.has(r.id))throw Error('Annonce absente de la veille.')
    const shop=lookup.get(r.id)
    if(kind!=='everbee'&&(typeof shop!=='string'||!/^[a-z0-9_]{2,40}$/i.test(shop)||typeof r.shop!=='string'||shop.toLowerCase()!==r.shop.toLowerCase()))throw Error('Boutique non reconnue.')
    const key=kind==='everbee'||kind==='reviewDates'?r.id:'s-'+shop.toLowerCase()
    const asOf=validDay(r.asOf)&&r.asOf<=date?r.asOf:null
    const url=typeof r.source==='string'?r.source.split(/[?#]/)[0]:''
    const source=/^https:\/\/www\.etsy\.com\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?(?:listing\/[0-9]+(?:\/[^/]+)?|shop\/[a-z0-9_]+)\/?$/i.test(url)&&url.length<500?url:null
    if(kind==='index'&&r.source!=null){
      const path=source?.match(/^https:\/\/www\.etsy\.com\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?(?:listing\/(\d+)(?:\/[^/]+)?|shop\/([a-z0-9_]+))\/?$/i)
      if(!path||(path[1]?path[1]!==r.id:path[2].toLowerCase()!==shop.toLowerCase()))throw Error('Source du compteur non reconnue.')
    }
    if(kind==='evidence'){
      if((r.indexed||r.asOf!=null)&&r.asOf!==date)throw Error('Utilise le jour exact de l’observation pour les avis et les badges.')
      evidence(updates,r,source,shop.toLowerCase())
      continue
    }
    const value=kind==='reviewDates'?normalizeDates(r,source,shop.toLowerCase(),date,validDay):
      kind==='index'?{total:r.total,asOf,source,note:String(r.note||'Date d’indexation inconnue').trim().slice(0,200)}:r.total
    if(updates.has(key)&&JSON.stringify(updates.get(key))!==JSON.stringify(value))throw Error('Plusieurs valeurs différentes pour une même référence.')
    updates.set(key,value)
  }
  const key=prefix+date.slice(0,7)+'.json'
  for(let n=0;n<3;n++){
    const old=await bucket.get(key),month=old?await old.json():{}
    const record=(month[date]??={}),values=(record[kind]??={})
    let added=0,existing=0,conflicts=0
    for(const [id,value] of updates){
      if(Object.hasOwn(values,id)){
        if(kind==='evidence'?values[id].value===value.value&&values[id].shop===value.shop:JSON.stringify(values[id])===JSON.stringify(value))existing++
        else conflicts++
      }else{values[id]=value;added++}
    }
    if(!added||await bucket.put(key,JSON.stringify(month),{onlyIf:old?{etagMatches:old.etag}:{etagDoesNotMatch:'*'}}))
      return {added,existing,conflicts,date,kind}
  }
  throw Error('Mise à jour concurrente, réessaie.')
}
