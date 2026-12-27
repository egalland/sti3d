import {analyze,unzip} from './geometry/parser.js'
import {modelSpec,makerLink} from './maker.js'
import {normalizeSlot} from './live-x2d.js'

const fmtColor=c=>/^#[\da-f]{6}/i.test(c||'')?c.slice(0,7):'#818995'
function rows(meta={},names=[],defaults={}){
 const n=Math.max(1,Number(meta.plates)||0,names.length,meta.plateDetails?.length||0)
 if(n>60)throw Error('Plus de 60 plateaux. Ajoute les plateaux souhaités séparément.')
 const settings=[meta.printer,meta.nozzle&&'Buse '+meta.nozzle+' mm',meta.layer&&'Couches '+meta.layer+' mm',meta.infill!=null&&'Remplissage '+meta.infill+' %',typeof meta.support==='boolean'&&(meta.support?'Supports activés':'Sans supports')].filter(Boolean).join(' · ')
 return Array.from({length:n},(_,i)=>{
   const p=meta.plateDetails?.find(a=>a.index===i+1)||(n===1?meta:{})
   return {part:names[i]?'P'+(i+1)+' · '+names[i]:'Plateau '+(i+1),grams:p.grams??'',seconds:p.seconds??'',filament:p.material||meta.material||'',slot:'',stage:'todo',color:fmtColor(p.colors?.[0]||(meta.colors?.length===1&&meta.colors[0])),settings,...defaults}
 })
}
export function fromCollection({m,v}){
 const spec=modelSpec(m,v)
 return rows({...v?.meta,...spec},[],{name:m.name,model:m.id,file:v?.files?.[0]?.name||'',url:makerLink(m.makerworld||m.mw?.url)?.url||''})
}
export async function fromFile(file){
 if(!file||!/\.(3mf|gco|gcode)$/i.test(file.name))throw Error('Choisis un fichier 3MF ou G-code.')
 const meta=await analyze(file)
 const names=[],colors=[]
 if(/\.3mf$/i.test(file.name)){
  const zip=await unzip(file),bytes=await zip.read('Metadata/model_settings.config',8*1024*1024)
  if(bytes){
   const xml=new TextDecoder().decode(bytes)
   if(!/<!DOCTYPE|<!ENTITY/i.test(xml)){
    // Read only Bambu metadata. No document, entity or remote resource is loaded.
    const values=body=>Array.from(body.matchAll(/<metadata\b[^>]*>/gi),([tag])=>Object.fromEntries(
      Array.from(tag.matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g),([,k,a,b])=>[k,a??b])))
    const decode=v=>(v||'').replace(/&(amp|quot|apos|lt|gt);/g,(_,n)=>({amp:'&',lt:'<',gt:'>',apos:"'",quot:'"'}[n]))
    const objects=new Map()
    for(const [,id,body] of xml.matchAll(/<object\b[^>]*\bid=["'](\d+)["'][^>]*>([\s\S]*?)<\/object>/gi)){
     objects.set(id,values(body).filter(v=>v.key==='extruder').map(v=>Number(v.value)))
    }
    let cfg={}
    try{cfg=JSON.parse(new TextDecoder().decode(await zip.read('Metadata/project_settings.config',8*1024*1024)))}catch{}
    for(const [,body] of xml.matchAll(/<plate\b[^>]*>([\s\S]*?)<\/plate>/gi)){
     const tags=values(body)
     names.push(decode(tags.find(v=>v.key==='plater_name')?.value))
     const ids=[...new Set(tags.filter(v=>v.key==='object_id').flatMap(v=>objects.get(v.value)||[]))]
     colors.push(ids.length===1?cfg?.filament_colour?.[ids[0]-1]:null)
     if(names.length>60)break
    }
   }
  }
 }
 return rows(meta,names,{file:file.name,name:file.name.replace(/(\.gcode)?\.\w+$/i,'')})
  .map((r,i)=>({...r,color:colors[i]&&!meta.plateDetails?.length?fmtColor(colors[i]):r.color}))
}
export const spoolName=s=>[s.slot==='Ext'?'Externe':s.slot,s.brand,s.material,s.colorName||s.color].filter(Boolean).join(' · ')
export const activeSpools=db=>db.spools.filter(s=>!s.archived&&!s.incoming)
export const material=s=>(String(s||'').toUpperCase().match(/PETG|PVA|HIPS|PLA|TPU|ABS|ASA|PET|PA6|PA12|PC\b/)||[])[0]
export function checkStock(p,db,inventory){
 const spools=activeSpools(db)
 const assigned=spools.find(s=>s.id===p.spool)
 const stock=[...new Set([assigned,...spools.filter(s=>s.slot),...spools.filter(s=>material(s.material)&&material(s.material)===material(p.filament))].filter(Boolean))].slice(0,12)
 .map(s=>({slot:s.slot||'Réserve',brand:s.brand,material:s.material,shade:s.colorName||s.color,hex:s.color,selected:s===assigned,remaining:s.remaining??null,estimate:s.estimatedStock||s.unweighed||false}))
 const slot=p.slot, current=spools.find(s=>s.slot===slot&&slot)
 const seen=slot&&inventory?.trays?.find(s=>normalizeSlot(s.slot)===slot&&Math.abs(Date.now()-Date.parse(s.at||inventory.at))<300000)
 const incompatible=s=>material(p.filament)&&material(s?.material)&&material(s.material)!==material(p.filament)
 let warning=''
 if(p.spool&&!assigned)warning='La bobine choisie n’est plus disponible.'
 else if(incompatible(assigned)||incompatible(current))warning='Matière différente dans le stock. Vérifie la bobine et son emplacement.'
 else if(assigned&&slot&&assigned.slot!==slot)warning='Déplace la bobine vers '+slot+' et actualise son emplacement dans Filaments.'
 else if(p.grams&&(assigned||current)?.remaining!=null&&(assigned||current).remaining<p.grams)warning='Le stock indiqué ne suffira pas pour ce plateau.'
 else if(incompatible(seen))warning='Le dernier relevé de la machine indique une autre matière.'
 const observation=[warning,current?'Stock déclaré en '+slot+' · '+spoolName(current):slot?'Aucune bobine déclarée en '+slot:'Emplacement à choisir',seen?[inventory.at,seen.material,seen.color].filter(Boolean).join(' · '):''].filter(Boolean).join('. ')
 return {stock,warning,observation,current,seen}
}
