import {makerLink} from './maker.js'

export const kinds={prepare:'Préparation X2D',check:'Contrôle avant impression', quality:'Qualité et durée', assembly:'Montage', finish:'Finitions', ask:'Question libre'}
export const states={todo:'À préparer',ready:'Prêt',printing:'En impression',verify:'À vérifier',done:'Terminé',archived:'Archivé'}
export const limits={name:110,part:96,filament:100,slot:32,note:1300,settings:500,file:140,model:80,spool:80}
const clean=(s,n)=>String(s??'').replace(/[\x00-\x1F\u202A-\u202E\u2066-\u2069]/g,' ').replace(/\s+/g,' ').trim().slice(0,n)
export function number(v,max=1000000){
 if(v==null||v==='')return null
 const a=Number(String(v).replace(',','.'))
 if(!Number.isFinite(a)||a<0||a>max)throw Error('Quantité invalide.')
 return Math.round(a*1000)/1000
}
export function normalize(raw){
 const p=Object.fromEntries(Object.entries(limits).map(([k,n])=>[k,clean(raw[k],n)]))
 if(!p.name)throw Error('Donne un nom au projet.')
 if(!p.part)p.part='Plateau 1'
 if(raw.url&&!makerLink(raw.url))throw Error('Indique le lien HTTPS d’un modèle MakerWorld.')
 p.url=makerLink(raw.url)?.url||''
 p.grams=number(raw.grams)||null
 p.seconds=Math.round(number(raw.seconds,31536000)||0)||null
 p.stage=Object.hasOwn(states,raw.stage)?raw.stage:'todo'
 p.color=/^#[0-9a-f]{6}$/i.test(raw.color)?raw.color:'#818995'
 p.file=p.file.split(/[/\\]/).pop()
 if(raw.day&&(!/^\d{4}-\d\d-\d\d$/.test(raw.day)||!Number.isFinite(Date.parse(raw.day))||new Date(raw.day).toISOString().slice(0,10)!==raw.day))throw Error('Date incorrecte.')
 p.day=raw.day||''
 return p
}
export function context(raw){
 const stock=(Array.isArray(raw?.stock)?raw.stock:[]).slice(0,12).map(s=>({slot:clean(s.slot,20),brand:clean(s.brand,40),material:clean(s.material,40),shade:clean(s.shade,60),hex:/^#[0-9A-Fa-f]{6}$/.test(s.hex)?s.hex.toUpperCase():'',selected:s.selected===true,remaining:number(s.remaining),estimate:!!s.estimate}))
 return {stock,question:clean(raw?.question,700),observation:clean(raw?.observation,370)}
}
export function duration(s){
 if(!s)return 'Durée inconnue'
 const m=Math.max(1,Math.round(s/60))
 return m>=60?Math.floor(m/60)+' h'+(m%60?' '+String(m%60).padStart(2,'0'):''):m+' min'
}
export function statsFor(row,runs){
 return runs.filter(r=>r.item===row.id)
}
