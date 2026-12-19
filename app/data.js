import {validate} from './backup.js'
import {mergeRows} from './journal.js'
export const defaults={kg:20,kwh:0.20,watts:110,low:150,machine:null,since:"",lifetime:5000,maintenance:0.10,fee:10,fixed:0.30,pack:0.60,margin:30,labour:0,loss:0}
export const sources=['ChatGPT','Personnel','Externe']
export const states={todo:'À imprimer',printing:'En cours',success:'Réussi',failed:'Échoué',archived:'Archivé'}
export const categories=['Accessoires','Décoration','Figurines','Outillage','Véhicules','Autres']
export const id=()=>crypto.randomUUID()
export const fmt=(n,d=2)=>n==null||!Number.isFinite(n)?'—':n.toLocaleString('fr-FR',{maximumFractionDigits:d})
export const unit=(n,u,d=2)=>n==null?'—':fmt(n,d)+' '+u
export const money=n=>n==null||!Number.isFinite(n)?'—':n.toLocaleString('fr-FR',{style:'currency',currency:'EUR'})
export const weight=n=>n>=1000?unit(n/1000,'kg'):unit(n,'g')
export function duration(sec){
  if(sec==null)return '—'
  if(sec<60)return fmt(sec,0)+' s'
  const t=Math.round(sec/60)
  return t>=60?Math.floor(t/60)+' h '+String(t%60).padStart(2,'0'):t+' min'
}
export const shortDate=d=>new Date(d).toLocaleDateString('fr-FR',{day:'numeric',month:'short',year:'numeric'})
export const baseName=name=>name.replace(/(\.gcode)?\.[^.]+$/i,'').replace(/_/g,' ')
export const hash=async b=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await b.arrayBuffer())),n=>n.toString(16).padStart(2,'0')).join('')
export const fileUrl=d=>d.seed?'/seed/'+d.hash+(d.type==='image/webp'?'.webp':'.bin'):'/api/blob?hash='+d.hash
export async function read(d){
  const r=await fetch(fileUrl(d))
  if(!r.ok||r.headers.get('content-type')?.includes('text/html'))throw Error('Fichier indisponible · '+d.name)
  let blob=d.gzip?await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).blob():await r.blob()
  if(d.seed&&d.gzip&&blob.size===d.size+68){
    const {unpack}=await import('./geometry/delta.js')
    blob=await unpack(blob,async key=>{
      const response=await fetch('/seed/'+key+'.bin')
      if(!response.ok)throw Error('Base 3MF indisponible.')
      return new File([await response.blob()],'base.3mf')
    })
    if(await hash(blob)!==d.hash)throw Error('Empreinte STL incorrecte.')
  }
  if(blob.size!==d.size)throw Error('Taille de fichier incorrecte · '+d.name)
  return new File([blob],d.name,{type:d.type})
}
export function download(blob,name){
  const a=document.createElement('a')
  a.href=URL.createObjectURL(blob);a.download=name;document.body.append(a);a.click();a.remove()
  setTimeout(()=>URL.revokeObjectURL(a.href),60000)
}
export async function write(blob,d){
  const r=await fetch('/api/blob?hash='+d.hash,{method:'PUT',body:blob,headers:{'X-Strate':'1','Content-Type':d.type||'application/octet-stream'}})
  if(!r.ok)throw Error('Enregistrement impossible · '+d.name+' ('+r.status+')')
}
export async function storeFile(blob,name=blob.name,digest){
  if(!blob.size||blob.size>90*1024*1024)throw Error('Fichier vide ou supérieur à 90 Mio · '+name)
  const d={name,size:blob.size,type:blob.type||'application/octet-stream',hash:digest??await hash(blob)}
  await write(blob,d);return d
}
export function history(m,text){
  return {...m,history:[{date:new Date().toISOString(),text},...m.history]}
}
export async function loadDb(query=''){
  const r=await fetch('/api/vault'+query,{cache:'no-store'})
  if(r.status===204)return null
  if(!r.ok)throw Error('Impossible de lire la base privée ('+r.status+').')
  const result=await r.json()
  if(!result.rev){
    if(query)return null
    const seed=await fetch('/seed/index.json',{cache:'no-store'})
    if(!seed.ok||!seed.headers.get('content-type')?.includes('json'))throw Error('Catalogue initial indisponible.')
    result.db=await seed.json()
    if(result.initial?.journal && !result.db.journalInitialized){
      result.db={...mergeRows(result.db,result.initial.journal).db,journalInitialized:true}
    }
    delete result.initial
  }
  result.db.settings={...defaults,...result.db.settings}
  validate(result.db)
  return result
}
export async function persist(db,rev){
  validate(db)
  const r=await fetch('/api/vault',{method:'POST',headers:{'X-Strate':'1','Content-Type':'application/json'},body:JSON.stringify({db,rev})})
  const result=await r.json().catch(()=>({}))
  if(!r.ok)throw Error(result.error||'Échec de la sauvegarde ('+r.status+').')
  return result.rev
}
export function price(meta,cfg){
  const energy=meta.s==null?null:meta.s/3600*cfg.watts/1000
  const electricity=energy==null?null:energy*cfg.kwh
  const material=meta.g==null?null:meta.g/1000*cfg.kg
  return {energy,electricity,material,total:material==null||electricity==null?null:material+electricity}
}
