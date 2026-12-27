import {checkEntry,entry,key,mergeRows,parseCSV} from './journal.js'
import {validate} from './backup.js'

// Private, bounded correction of the first CSV import. Match by its immutable
// import signature. Never recreate a deleted CSV row or overwrite a user edit.
export function reconcile(db, original, snapshot) {
  if (!snapshot || db.studioRevision >= snapshot.version) return db
  if (snapshot.version !== 1 || !Array.isArray(snapshot.records) || !Array.isArray(snapshot.spools)) throw Error('Relevé Studio invalide.')
  const base = original ? parseCSV(original) : []
  const byTime = new Map(base.map(row=>[row.date+'T'+row.time, row]))
  const journal = [...(db.journal || [])], extra = []
  for (const [start,plate,status,parts,hash,size,title,display,estimatedS] of snapshot.records) {
    const [date,time]=start.split('T')
    const old = byTime.get(start)
    if (old && old.plate!==plate) continue
    const index = old ? journal.findIndex(r=>r.importKey===old.importKey) : -1
    if (old && index<0) continue
    let row = journal[index]
    if (!row) {
      if (!title || [...journal,...(db.prints||[])].some(r=>r.date===date && r.time===time && (!r.plate||r.plate===plate))) continue
      row=entry({title, date,time,plate,status,display,estimatedS,origin:'studio',machine:'A'})
      row.importKey=key(row)
      row.id='studio:'+row.importKey
    }
    const preview={hash,size,seed:true,type:'image/webp',name:'plateau-'+plate.split(' ')[0]+'.webp'}
    const same = !row.edited && !row.jobId && row.g==null &&
      (!old || (row.status===old.status && row.estimatedG===old.estimatedG && key(row)===old.importKey))
    let next={...row,preview:row.preview || preview}
    if (same) {
      const centigrams=parts.reduce((sum,p)=>sum+Math.round(p[1]*100),0)
      next={...next,status,studioParts:parts,estimatedG:centigrams/100,
        material:[...new Set(parts.map(p=>p[0]))].join(' + '),
        forecastOnly:status!=='success',confidence:status==='success'?'high':null,
        note:row.note==='Estimation de tranchage à confirmer'?'':row.note,
        ...(display && status!=='printing'?{display}:{}),
        ...(estimatedS?{estimatedS}:{})}
    }
    checkEntry(next)
    if (index<0) extra.push(next)
    else journal[index]=next
  }
  const next=mergeRows({...db,journal},extra).db
  // Slots are observations, never a proof of remaining mass or purchase date.
  if (!db.spools.length) {
    next.spools=snapshot.spools.map(([slot,brand,material,colorName,color])=>({
      id:'studio:'+snapshot.version+':'+slot,slot,brand:brand||'Non renseignée',material,colorName,color,
      observedAt:snapshot.at,unweighed:true,total:null,remaining:null,price:null,date:'',archived:false,history:[]
    }))
  }
  next.studioRevision=snapshot.version
  validate(next)
  return next
}

export async function studioUpdate(db,csv,encoded) {
  if (!encoded || !csv || db.studioRevision>=1) return db
  const buffer=Uint8Array.from(atob(encoded),c=>c.charCodeAt(0))
  const stream=new Blob([buffer]).stream().pipeThrough(new DecompressionStream('gzip'))
  const snapshot=await new Response(stream).json()
  return reconcile(db,csv,snapshot)
}
