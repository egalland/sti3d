// Only accept product pages. Query strings, user identifiers and arbitrary asset hosts stay out of the catalogue.
const clean = (s,max=160) => typeof s === 'string' ? s.replace(/[\x00-\x1f\u202a-\u202e\u2066-\u2069]/g,' ').replace(/\s+/g,' ').trim().slice(0,max) : ''
const amount = (n,max=1000000) => Number.isFinite(n) && n>0 && n<=max ? Math.round(n*1e6)/1e6 || null : null
function safeUrl(s) {
  if(typeof s!=='string'||s.length>1500||!/^https:\/\//i.test(s))return
  try {
    const u=new URL(s)
    if(!u.username&&!u.password&&!u.port)return u
  } catch {}
}
export function makerLink(value) {
  const u=safeUrl(value)
  if(!u||! /^(www\.)?makerworld\.com$/.test(u.hostname))return null
  const id=u.pathname.match(/^\/(?:[a-z]{2}(?:-[a-z]{2,4})?\/)?models\/([1-9]\d{0,17})(?:-[^/]+)?\/?$/i)?.[1]
  if(!id)return null
  const profileId=u.hash.match(/^#profileId-([1-9]\d{0,17})$/i)?.[1]||u.searchParams.get('profileId')?.match(/^[1-9]\d{0,17}$/)?.[0]
  return {id,url:'https://makerworld.com'+u.pathname.replace(/\/$/,'')+(profileId?'#profileId-'+profileId:''),...(profileId?{profileId}:{})}
}
// The relay only needs the public IDs requested by the extension. Never
// forward query parameters, catalogue attributes or a locally named profile.
export function makerTargets(db,items) {
  if(!Array.isArray(items)||items.length>60)throw Error('Liste MakerWorld invalide.')
  for(const id of items)if(typeof id!=='string'||! /^(?:[1-9]\d{0,17})$/.test(id))throw Error('Identifiant MakerWorld invalide.')
  const ids=new Set(items), profiles=new Map()
  for(const model of db.models){
    const ref=makerLink(model.makerworld)
    if(!ref||!ids.has(ref.id))continue
    const profileId=model.makerworld.match(/^[^#]*#profileId-([1-9]\d{0,17})$/)?.[1]
    if(profileId && profileId===ref.profileId){
      profiles.set(ref.id,profiles.has(ref.id)&&profiles.get(ref.id)!==profileId ? null : profileId)
    }
  }
  return items.map(id=>profiles.get(id)?{id,profileId:profiles.get(id)}:{id})
}
export function makerImage(value){
  const u=safeUrl(value)
  if(u && ['makerworld.bblmw.com','makerworld.bambulab.com','makerworld.com'].includes(u.hostname) &&
      /^\/(?:makerworld|model|images|design|covers)\//i.test(u.pathname) && !/\.svg$/i.test(u.pathname))return u.origin+u.pathname
}
const colorOf = s => /^#[0-9a-f]{6}$/i.test(s||'')?s.toUpperCase():''
function partsOf(rows,total,material){
  if(!Array.isArray(rows)||!rows.length||rows.length>128||!total)return []
  const parts=rows.map(p=>({material:clean(p?.material,50)||material,color:colorOf(p?.color),grams:amount(p?.grams??p?.g)}))
  if(parts.some(p=>!p.grams||!p.material)||Math.abs(parts.reduce((a,p)=>a+p.grams,0)-total)>0.0000005)return []
  return parts
}
export function readMaker(item){
  const link=makerLink(item?.url)
  if(!link)throw Error('Chaque ligne doit contenir un lien vers un modèle MakerWorld.')
  const title=clean(item.title,180), profile=clean(item.profile), license=clean(item.license,220)
  const image=makerImage(item.image), grams=amount(item.grams), seconds=amount(item.seconds,31536000)
  const material=clean(item.material,50)
  const parts=partsOf(item.parts,grams,material)
  const plates=Number.isInteger(item.plates)&&item.plates>0&&item.plates<1000?item.plates:null
  return {...link,...(item.batch===true?{batch:true}:{}),...(title?{title}:{}),...(image?{image}:{}),...(profile?{profile}:{}),...(license?{license}:{}),
    ...(plates?{plates}:{}),...(typeof item.x2d==='boolean'?{x2d:item.x2d}:{}),
    ...(grams?{grams}:{}),...(seconds?{seconds}:{}),...(material?{material}:{}),...(parts.length?{parts}:{})}
}
function combine(old,next){
  if(!old||old.id!==next.id)return next
  const detail=next.profile||next.grams||next.parts||next.seconds||next.material
  // A collection card is less precise than a selected print profile.
  if(!detail) {
    if(old.profileId||old.profile||old.grams||old.seconds){
      const out={...old}
      for(const field of ['title','image','license'])if(!out[field]&&next[field])out[field]=next[field]
      return out
    }
    return {...old,...next}
  }
  const changed=old.profileId&&next.profileId ? old.profileId!==next.profileId :
    old.profile&&next.profile&&old.profile!==next.profile
  const base=changed?{title:old.title,image:old.image,license:old.license}:old
  const out={...base,...next}
  if(!changed&&!next.profileId&&old.profileId)out.url=old.url
  if(!next.parts&&((next.grams&&next.grams!==old.grams)||(next.material&&next.material!==old.material)))delete out.parts
  return out
}
function mirrored(mw) {
  const colors=[...new Set((mw.parts||[]).map(p=>p.color).filter(Boolean))]
  return {g:mw.grams??null,s:mw.seconds??null,plates:mw.plates??null,material:mw.material||[...new Set((mw.parts||[]).map(p=>p.material))].join(' + ')||null,colors}
}
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
function localContent(model,prior){
  return model.plan || model.versions.some(v=>v.plan || v.files?.length || v.meta?.plateDetails?.length ||
    Object.keys(prior).some(k=>{
      const value=v.meta?.[k]
      return value!=null && (!Array.isArray(value)||value.length) && (!v.mwImported||!equal(value,prior[k]))
    }))
}
// A batch is an enrichment, never a request to change profile. Do not mix
// an unidentified card with an explicit selection or an adjusted version.
function complete(old,next,protectedVersion=false){
  if(!old)return next
  const out={...old}
  function fill(keys){
    for(const key of keys)if(out[key]==null&&next[key]!=null)out[key]=next[key]
  }
  fill(['title','image','license'])
  const matches=old.profileId ? old.profileId===next.profileId :
    old.profile ? old.profile===next.profile : !protectedVersion &&
      !['grams','seconds','material','plates'].some(key=>old[key]!=null&&next[key]!=null&&old[key]!==next[key])
  if(!matches)return out
  if(!old.profileId&&next.profileId)out.url=next.url
  fill(['profileId','profile','grams','seconds','material','plates','x2d'])
  if(!out.parts?.length&&next.parts&&next.grams===out.grams&&
    (!old.material||!next.material||old.material===next.material))out.parts=next.parts
  return out
}
export function mergeMaker(db,items) {
  if(!Array.isArray(items)||!items.length||items.length>60)throw Error('Choisis de 1 à 60 modèles par envoi.')
  const incoming=new Map()
  for(const item of items){
    const {batch,...row}=readMaker(item)
    const group=incoming.get(row.id)||{cards:[]}
    if(batch)group.cards.push(row)
    else group.selected=combine(group.selected,row)
    incoming.set(row.id,group)
  }
  const now=new Date().toISOString()
  let updated=0
  const models=db.models.map(model=>{
    const ref=makerLink(model.makerworld), group=incoming.get(ref?.id)
    if(!group)return model
    incoming.delete(ref.id)
    const old=model.mw||ref
    const prior=mirrored(old)
    let mw=group.selected?combine(old,group.selected):old
    const protectedVersion=group.cards.length&&localContent(model,prior)
    for(const card of group.cards){
      if(!group.selected&&ref.profileId&&ref.profileId!==mw.profileId){
        if(mw.profileId||card.profileId!==ref.profileId)continue
        mw={...mw,url:ref.url,profileId:ref.profileId}
      }
      mw=complete(mw,card,protectedVersion)
    }
    if(equal(mw,old)&&(!group.selected||model.mw))return model
    updated++
    const versions=model.versions.map(v=>{
      if(!v.mwImported||v.files?.length)return v
      const meta={...v.meta}
      for(const [key,value] of Object.entries(mirrored(mw))){
        if(equal(prior[key],meta[key])||(meta[key]===undefined&&prior[key]==null))meta[key]=value
      }
      return equal(meta,v.meta)?v:{...v,meta}
    })
    const makerworld=group.selected||(!ref.profileId&&mw.profileId)?mw.url:model.makerworld
    return {...model,versions,mw,makerworld}
  })
  const fresh=[...incoming.values()].map(group=>{
    const mw=group.cards.reduce((prev,card)=>complete(prev,card),group.selected)
    const vid=crypto.randomUUID()
    return {id:crypto.randomUUID(),name:mw.title||'MakerWorld · '+mw.id,created:now,category:'Autres',source:'Externe',tags:['MakerWorld'],
      status:'todo',history:[{date:now,text:'Import MakerWorld'}],favorite:false,makerworld:mw.url,mw,
      versions:[{id:vid,label:'MakerWorld',mwImported:true,files:[],meta:mirrored(mw)}],main:vid,photos:[],color:'#7792ab'}
  })
  return {db:fresh.length||updated?{...db,models:[...fresh,...models]}:db,added:fresh.length,updated}
}
export function modelSpec(model,version){
  const plan=version?.plan||model.plan, meta=version?.meta||{}, mw=model.mw||{}
  if(plan&&(!plan.versionId||plan.versionId===version?.id))return {...plan,source:'Ajustement manuel'}
  if(version?.files?.length||(!version?.mwImported&&(meta.g>0||meta.s>0||meta.material))){
    const grams=amount(meta.g),seconds=amount(meta.s,31536000), material=clean(meta.material,120)||null
    const rows=(meta.plateDetails||[]).flatMap(p=>p.filaments||[]).filter(f=>f.g!==0)
    const parts=partsOf(rows,grams,material)
    if(!rows.length&&meta.colors?.length===1&&colorOf(meta.colors[0])&&grams&&material)
      parts.push({material,color:colorOf(meta.colors[0]),grams})
    return {grams,seconds,material,parts,plates:meta.plates,source:'Version · '+version.label}
  }
  const grams=amount(meta.g??mw.grams), seconds=amount(meta.s??mw.seconds,31536000)
  const material=clean(meta.material||mw.material,120)||null
  return {grams,seconds,material,parts:partsOf(mw.parts,grams,material),plates:mw.plates,x2d:mw.x2d,source:mw.id?'Profil MakerWorld':'Données à compléter'}
}
