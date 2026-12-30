import {validDay} from './market.js'
import {parts,maxUnits} from './seriesPlan.js'

const check=(condition,error='Données de série invalides.')=>{if(!condition)throw Error(error)}
const object=o=>!!o&&typeof o==='object'&&!Array.isArray(o)
const integer=(n,max=10000,min=0)=>Number.isSafeInteger(n)&&n>=min&&n<=max
const money=(n,max=10000)=>Number.isFinite(n)&&n>=0&&n<=max
const key=name=>typeof name==='string'&&/^[a-z][a-z0-9-]{0,40}$/.test(name)&&!Object.hasOwn(Object.prototype,name)
const text=(s,n=180)=>typeof s==='string'&&s.trim().length>0&&s.length<=n&&!/[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/.test(s)
const link=url=>text(url,350)&&/^https:\/\/[a-z0-9.-]+\.[a-z]{2,}\//i.test(url)
const list=(v,max,min=1)=>Array.isArray(v)&&v.length>=min&&v.length<=max
const picks=(o,test)=>{check(object(o)&&Object.keys(o).every(k=>Object.hasOwn(test,k)&&test[k](o[k])))}
export const validAsset=name=>typeof name==='string'&&/^[a-f0-9]{64}\.(?:3mf|webp|stl)$/.test(name)
export const seriesRoot='series-v1/'

export function catalogAssets(catalog){
  const files=new Map()
  function record(name,title,ext){
    check(validAsset(name)&&name.endsWith('.'+ext),'Fichier de série invalide.')
    files.set(name,title+'.'+ext)
  }
  function tray(m,title){
    check(object(m)&&list(m.parts,8)&&integer(m.seconds,864000,1))
    let grams=0
    for(const p of m.parts){
      check(text(p.name,50)&&/^#[0-9A-F]{6}$/.test(p.color)&&money(p.grams,20000)&&p.grams>0&&money(p.kg))
      grams+=p.grams
    }
    check(grams>0&&grams<=20000&&Math.abs(grams-m.grams)<1e-6&&money(m.grams,20000),'Somme des masses incohérente.')
    record(m.file,title,'3mf')
  }
  check(catalog?.version===1&&validDay(catalog.asOf)&&validDay(catalog.cutoff)&&
    validDay(catalog.event)&&catalog.cutoff<=catalog.event&&text(catalog.label,48))
  check(list(catalog.products,50)&&list(catalog.mixes,20,0)&&list(catalog.instagram,20,0))
  const ids=new Set()
  for(const p of catalog.products){
    check(key(p.key)&&!ids.has(p.key)&&text(p.name,64)&&text(p.unit,32)&&text(p.dims)&&text(p.how,600)&&text(p.note,400))
    check(typeof p.seasonal==='boolean'&&integer(p.qty,maxUnits,2)&&integer(p.pc,100,1)&&
      parts.every(k=>integer(p[k],100))&&['consumables','inbound','design','ship','price','manual'].every(k=>money(p[k]))&&p.price>0)
    check(list(p.refs,25,0)&&new Set(p.refs.map(r=>r.id)).size===p.refs.length)
    for(const r of p.refs)check(typeof r.id==='string'&&/^[1-9]\d{0,19}$/.test(r.id)&&text(r.label)&&typeof r.indirect==='boolean')
    record(p.img,p.key,'webp')
    tray(p.one,p.key+'-x1')
    tray(p.lot,p.key+'-x'+p.qty)
    if(p.partial!=null){
      check(object(p.partial))
      for(const [count,m] of Object.entries(p.partial)){
        check(String(+count)===count&&integer(+count,p.qty-1,2))
        tray(m,p.key+'-x'+count)
      }
    }
    ids.add(p.key)
  }
  for(const m of catalog.mixes){
    check(key(m.key)&&!ids.has(m.key)&&text(m.name,100)&&object(m.items)&&
      Object.keys(m.items).length>0&&Object.entries(m.items).every(([k,n])=>catalog.products.some(p=>p.key===k)&&integer(n,maxUnits,1)))
    tray(m,m.key)
    if(m.img)record(m.img,m.key,'webp')
    ids.add(m.key)
  }
  if(catalog.gauge)record(catalog.gauge,'calibre-switch','stl')
  for(const k of parts){
    const offers=catalog.offers[k]
    check(list(offers,12)&&offers.every(o=>text(o.name,100)&&money(o.price)&&integer(o.count,10000,1)&&link(o.url)))
  }
  for(const s of catalog.instagram)check(text(s.label,100)&&text(s.note,240)&&link(s.url)&&
    /^https:\/\/www\.instagram\.com\/(p|reel|explore\/tags)\/[a-zA-Z0-9_%-]+\/$/.test(s.url))
  if(catalog.delivery!=null){
    check(list(catalog.delivery,10))
    for(const d of catalog.delivery)check(text(d.name,90)&&text(d.condition,140)&&money(d.price)&&link(d.url))
  }
  return files
}

const amount=n=>money(n),percent=n=>money(n,100)
export function validatePrefs(prefs,catalog){
  check(object(prefs)&&Object.keys(prefs).every(k=>['settings','products','packing'].includes(k)))
  picks(prefs.settings||{},{
    share:percent,coverage:percent,fee:n=>money(n,99),fixed:amount,pack:amount,labour:amount,loss:n=>money(n,95),
    margin:n=>money(n,99),cutoff:d=>validDay(d)&&d<=catalog.event&&Date.parse(catalog.event)-Date.parse(d)<=365*86400000
  })
  const inventory=prefs.packing||{}
  check(object(inventory)&&Object.keys(inventory).every(k=>parts.includes(k)))
  for(const entry of Object.values(inventory))picks(entry,{count:n=>integer(n,10000,1),price:amount,stock:n=>integer(n,100000)})
  const products=prefs.products||{}
  check(object(products))
  for(const [id,p] of Object.entries(products)){
    check(catalog.products.some(x=>x.key===id),'Ce modèle ne fait plus partie du catalogue.')
    picks(p,{stock:n=>integer(n,100000),validated:v=>typeof v==='boolean',target:v=>v===null||integer(v,100000),
      price:n=>amount(n)&&n>0,ship:amount,manual:amount,consumables:amount,inbound:amount,design:amount,
      quantity:n=>n===null||integer(n,maxUnits)})
  }
  return prefs
}

// A signed upload can create content-addressed objects only. Published catalogues
// are replaced atomically once all of their referenced objects exist.
export async function uploadAsset(bucket,{name,content}){
  check(validAsset(name)&&typeof content==='string'&&content.length<=1250000)
  const data=Uint8Array.from(atob(content),ch=>ch.charCodeAt(0))
  const starts=(pos,s)=>[...s].every((c,i)=>data[pos+i]===c.charCodeAt(0))
  check(name.endsWith('.3mf')?starts(0,'PK\u0003\u0004'):name.endsWith('.webp')?
    starts(0,'RIFF')&&starts(8,'WEBP'):data.length>=134&&data.length===84+50*new DataView(data.buffer).getUint32(80,true))
  const bytes=new Uint8Array(await crypto.subtle.digest('SHA-256',data))
  check(name.split('.')[0]===Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join(''),'Contenu incomplet.')
  await bucket.put(seriesRoot+'files/'+name,data,{onlyIf:{etagDoesNotMatch:'*'}})
  return {name,size:data.length}
}
export async function storeCatalog(bucket,catalog){
  const files=[...catalogAssets(catalog).keys()]
  const prefix=seriesRoot+'files/'
  const missing=new Set(files)
  let cursor
  do{
    const data=await bucket.list({prefix,cursor,limit:1000})
    for(const obj of data.objects)missing.delete(obj.key.slice(prefix.length))
    cursor=data.truncated?data.cursor:null
  }while(cursor&&missing.size)
  if(missing.size)throw Error('Fichiers manquants dans le catalogue.')
  const before=await bucket.get(seriesRoot+'catalog.json')
  if(before&&(await before.json()).asOf>catalog.asOf)throw Error('Un catalogue plus récent existe.')
  const saved=await bucket.put(seriesRoot+'catalog.json',JSON.stringify(catalog),{onlyIf:before?{etagMatches:before.etag}:{etagDoesNotMatch:'*'}})
  check(saved,'Le catalogue vient de changer.')
  return {products:catalog.products.length,files:files.length,asOf:catalog.asOf}
}
