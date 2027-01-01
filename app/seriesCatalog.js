import {validDay} from './market.js'
import {parts,maxUnits,pricedKeys} from './seriesPlan.js'
import {attachments,isTool,unitFor} from './seriesKits.js'
import {basketKeys} from './seriesBaskets.js'
import {priceTargets,validRef} from './seriesPrices.js'

const check=(condition,error='Données de série invalides.')=>{if(!condition)throw Error(error)}
const object=o=>!!o&&typeof o==='object'&&!Array.isArray(o)
const integer=(n,max=10000,min=0)=>Number.isSafeInteger(n)&&n>=min&&n<=max
const money=(n,max=10000)=>Number.isFinite(n)&&n>=0&&n<=max
const key=name=>typeof name==='string'&&/^[a-z][a-z0-9-]{0,40}$/.test(name)&&!Object.hasOwn(Object.prototype,name)
const text=(s,n=180)=>typeof s==='string'&&s.trim().length>0&&s.length<=n&&!/[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/.test(s)
const link=url=>text(url,350)&&/^https:\/\/[a-z0-9.-]+\.[a-z]{2,}\//i.test(url)
const list=(v,max,min=1)=>Array.isArray(v)&&v.length>=min&&v.length<=max
const measure=(k,n,max=100000)=>unitFor(k)?money(n,max):integer(n,max)
const picks=(o,test)=>{check(object(o)&&Object.keys(o).every(k=>Object.hasOwn(test,k)&&test[k](o[k])))}
export const validAsset=name=>typeof name==='string'&&/^[a-f0-9]{64}\.(?:3mf|webp|stl|pdf)$/.test(name)
export const seriesRoot='series-v1/'

export function checkBaskets(data){
  const price=n=>money(n,1000)&&Math.abs(n*100-Math.round(n*100))<1e-8
  const cleanURL=url=>link(url)&&!/[?#\\\s]/.test(url)
  check(object(data)&&validDay(data.checked)&&list(data.stores,3)&&list(data.offers,60))
  const doses={glue:20,pads:20,paint:6,tape:2000,filler:500}
  check(object(data.basis)&&Object.keys(data.basis).length===Object.keys(doses).length&&
    Object.entries(doses).every(([k,max])=>money(data.basis[k],max)&&data.basis[k]>0))
  check(new Set(data.stores.map(s=>s?.domain)).size===data.stores.length&&data.stores.filter(s=>s?.import).length<=1)
  for(const s of data.stores){
    check(object(s)&&text(s.name,40)&&text(s.terms,260)&&text(s.domain,100)&&/^[a-z0-9.-]+\.[a-z]{2,}$/.test(s.domain)&&
      price(s.shipping)&&price(s.freeFrom)&&(s.freeFrom||!s.shipping)&&
      (s.import==null||typeof s.import==='boolean')&&(s.url==null||cleanURL(s.url)))
  }
  const choices=new Map()
  for(const o of data.offers){
    check(object(o)&&basketKeys.includes(o.key)&&integer(o.store,data.stores.length-1)&&
      integer(o.count,100000,1)&&price(o.price)&&o.price>0&&text(o.name,150)&&text(o.seller,90)&&
      cleanURL(o.url)&&o.url.startsWith('https://'+data.stores[o.store].domain+'/')&&
      (o.note==null||text(o.note,220))&&(o.brushes==null||o.key==='pots'&&integer(o.brushes,1000,1))&&
      (o.short==null||o.key==='brush'&&typeof o.short==='boolean')&&
      (o.key==='card'?['white','kraft'].includes(o.paper):o.paper==null))
    choices.set(o.key,(choices.get(o.key)||0)+1)
  }
  check(basketKeys.every(k=>choices.has(k)||k==='brush'&&data.offers.some(o=>o.brushes)))
  check([...choices.values()].reduce((v,n)=>v*n,1)<=1000000)
}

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
  const season=catalog.easter
  if(catalog.boxFreight){
    for(const k of ['gift','compact']){
      const q=catalog.boxFreight[k]
      check(object(q)&&money(q.fee)&&integer(q.count,10000,1)&&link(q.url))
    }
  }
  if(catalog.inventory){
    record(catalog.inventory.atlas,'fournitures','webp')
    record(catalog.inventory.extra,'emballages','webp')
  }
  if(season){
    check(text(season.label,48)&&validDay(season.event)&&validDay(season.cutoff)&&season.cutoff<=season.event)
    record(season.pattern,'panier-de-paques-a4','pdf')
    record(season.img,'panier-de-paques','webp')
    check(list(season.tiers,15,0)&&season.tiers.every(t=>integer(t.min,10000,1)&&money(t.price)&&t.price>0))
    check(list(season.post,12)&&season.post.every((d,i)=>integer(d.max,30000,1)&&money(d.home)&&money(d.relay)&&
      (!i||season.post[i-1].max<d.max)))
    check(list(season.forms,12)&&season.forms.every(x=>key(x.key)&&text(x.name,48)))
    for(const x of season.forms)record(x.file,x.key,'stl')
    check(list(season.benchmarks,16,0)&&season.benchmarks.every(x=>text(x.label,110)&&money(x.price)&&/^[1-9]\d{0,19}$/.test(x.id)))
    check(catalog.products.some(p=>p.kit))
  }
  for(const p of catalog.products){
    check(key(p.key)&&!ids.has(p.key)&&text(p.name,64)&&text(p.unit,32)&&text(p.dims)&&text(p.how,600)&&text(p.note,400))
    check(typeof p.seasonal==='boolean'&&integer(p.qty,maxUnits,2)&&integer(p.pc,100,1)&&
      parts.every(k=>integer(p[k],100))&&['consumables','inbound','design','ship','price','manual'].every(k=>money(p[k]))&&p.price>0)
    if(p.attachment!=null){
      const {key:k,dose}=p.attachment
      check(attachments.includes(k)&&Object.hasOwn(catalog.offers,k)&&measure(k,dose,10000))
    }
    check(list(p.refs,25,0)&&new Set(p.refs.map(r=>r.id)).size===p.refs.length)
    for(const r of p.refs)check(typeof r.id==='string'&&/^[1-9]\d{0,19}$/.test(r.id)&&text(r.label)&&typeof r.indirect==='boolean')
    if(p.paintCard!==undefined)check(p.kit==='gift')
    if(p.kit!=null){
      check(season&&['duo','basket','gift'].includes(p.kit)&&p.seasonal&&integer(p.parcel,season.post.at(-1).max,1))
      check(!p.switch&&!p.ring)
      if(p.kit==='gift'){
        check(['easter','valentine'].includes(p.occasion)&&list(p.forms,8)&&p.pc===p.forms.length&&
          ['gift','ribbon','outer'].every(k=>Object.hasOwn(catalog.offers,k)))
        check(new Set(p.forms.map(x=>x.key)).size===p.pc)
        for(const x of p.forms){
          check(key(x.key)&&text(x.name,48)&&list(x.mm,3,3)&&x.mm.every(n=>money(n,250)&&n>0))
          record(x.file,x.key,'stl')
        }
        for(const ref of [p.sampleRibbon,p.spareRibbon])if(ref!==undefined)check(validRef(ref)&&catalog.offers.ribbon.some(o=>o.ref===ref))
        if(p.fitting!==undefined){
          check(object(p.fitting)&&Object.keys(p.fitting).length>0)
          for(const [format,guide] of Object.entries(p.fitting)){
            check(['gift','compact'].includes(format)&&catalog.offers[format]&&object(guide)&&
              money(guide.height,250)&&guide.height>0)
            const shape=format==='compact'?'rectangle':'carre'
            record(guide.file,p.key+'-calage-'+shape+'-a4','pdf')
            if(guide.sealed!==undefined){
              check(text(guide.packedNote,220)&&text(guide.fillNote,220))
              record(guide.sealed,p.key+'-'+shape+'-palette','webp')
            }
          }
        }
        if(p.paintCard!==undefined){
          const card=p.paintCard
          check(object(card)&&text(card.tip,140)&&list(card.mixes,2,2))
          for(const mix of card.mixes)check(object(mix)&&text(mix.name,36)&&text(mix.recipe,85)&&
            typeof mix.color==='string'&&/^#[0-9A-F]{6}$/.test(mix.color))
          record(card.preview,p.key+'-peint','webp')
          record(card.file,p.key+'-cartes-peinture-a4','pdf')
        }
        record(p.packed,p.key+'-coffret','webp')
        if(catalog.offers.compact)record(p.compact,p.key+'-rectangle','webp')
      }else check(p.pc<=season.forms.length)
      if(p.cardSheet)record(p.cardSheet,p.key+'-cartes-a4','pdf')
    }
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
    check((m.easter===undefined||typeof m.easter==='boolean')&&Object.keys(m.items)
      .every(k=>!!catalog.products.find(x=>x.key===k).kit===!!m.easter))
    tray(m,m.key)
    if(m.img)record(m.img,m.key,'webp')
    ids.add(m.key)
  }
  if(catalog.giftTrial!==undefined){
    const t=catalog.giftTrial
    check(object(t)&&list(t.products,8,2)&&new Set(t.products).size===t.products.length)
    const boxes=t.products.map(id=>catalog.products.find(p=>p.kit==='gift'&&p.key===id))
    check(boxes.every(Boolean)&&boxes.reduce((n,p)=>n+p.pc,0)<=64&&!files.has(t.file))
    tray(t,'essai-coffrets')
  }
  if(catalog.gauge)record(catalog.gauge,'calibre-switch','stl')
  for(const k of pricedKeys(catalog)){
    const offers=catalog.offers[k]
    check(list(offers,12)&&offers.every(o=>text(o.name,100)&&money(o.price)&&integer(o.count,10000,1)&&link(o.url)&&
      (o.note==null||text(o.note,180))))
  }
  for(const s of catalog.instagram)check(text(s.label,100)&&text(s.note,240)&&link(s.url)&&
    (s.from==null||['likes','saved','both'].includes(s.from))&&
    /^https:\/\/www\.instagram\.com\/(p|reel|explore\/tags)\/[a-zA-Z0-9_%-]+\/$/.test(s.url))
  if(catalog.delivery!=null){
    check(list(catalog.delivery,10))
    for(const d of catalog.delivery)check(text(d.name,90)&&text(d.condition,140)&&money(d.price)&&link(d.url))
  }
  if(catalog.baskets!=null)checkBaskets(catalog.baskets)
  priceTargets(catalog)
  return files
}

const amount=n=>money(n),percent=n=>money(n,100)
export function validatePrefs(prefs,catalog){
  check(object(prefs)&&Object.keys(prefs).every(k=>['settings','products','packing'].includes(k)||k==='kit'&&!!catalog.easter))
  if(prefs.kit!==undefined)picks(prefs.kit,{
    mode:v=>['sealed','bulk'].includes(v),dose:n=>money(n,3)&&n>=.1,extra:n=>money(n,100),
    minutes:n=>money(n,180),grass:n=>money(n,250),protection:amount,
    crinkle:n=>money(n,250),ribbon:n=>money(n,1000),
    boxMode:v=>['gift','compact'].includes(v)&&Object.hasOwn(catalog.offers,v)
  })
  picks(prefs.settings||{},{
    easterCutoff:d=>!!catalog.easter&&validDay(d)&&d<=catalog.easter.event&&Date.parse(catalog.easter.event)-Date.parse(d)<=365*86400000,
    share:percent,coverage:percent,fee:n=>money(n,99),fixed:amount,pack:amount,labour:amount,loss:n=>money(n,95),
    margin:n=>money(n,99),cutoff:d=>validDay(d)&&d<=catalog.event&&Date.parse(catalog.event)-Date.parse(d)<=365*86400000
  })
  const inventory=prefs.packing||{}
  const keys=pricedKeys(catalog)
  check(object(inventory)&&Object.keys(inventory).every(k=>keys.includes(k)))
  for(const [k,entry] of Object.entries(inventory))picks(entry,{
    ref:id=>validRef(id)&&[...catalog.offers[k],...(catalog.baskets?.offers||[]).filter(o=>o.key===k)]
      .some(o=>o.ref===id&&!o.brushes&&entry.count===o.count&&amount(entry.price)),
    count:n=>integer(n,10000,1),price:amount,stock:n=>measure(k,n),target:n=>isTool(k)&&integer(n,10000)
  })
  const products=prefs.products||{}
  check(object(products))
  for(const [id,p] of Object.entries(products)){
    const product=catalog.products.find(x=>x.key===id)
    check(product,'Ce modèle ne fait plus partie du catalogue.')
    picks(p,{stock:n=>integer(n,100000),validated:v=>typeof v==='boolean',target:v=>v===null||integer(v,100000),
      postMode:v=>!!product.kit&&['home','relay','custom'].includes(v),
      parcel:n=>!!product.kit&&integer(n,catalog.easter.post.at(-1).max,1),
      price:n=>amount(n)&&n>0,ship:amount,manual:amount,consumables:n=>amount(n)||!!product.attachment&&n===null,
      dose:n=>!!product.attachment&&measure(product.attachment.key,n,10000),inbound:amount,design:amount,
      quantity:n=>n===null||integer(n,maxUnits)})
  }
  return prefs
}

// A signed upload can create content-addressed objects only. Published catalogues
// are replaced atomically once all of their referenced objects exist.
export async function uploadAsset(bucket,{name,content}){
  check(validAsset(name)&&typeof content==='string'&&content.length<=(name.endsWith('.3mf')?4300000:1250000))
  const data=Uint8Array.from(atob(content),ch=>ch.charCodeAt(0))
  const starts=(pos,s)=>[...s].every((c,i)=>data[pos+i]===c.charCodeAt(0))
  check(name.endsWith('.pdf')?starts(0,'%PDF-'):name.endsWith('.3mf')?starts(0,'PK\u0003\u0004'):name.endsWith('.webp')?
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
