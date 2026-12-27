// Exports are parsed locally. Only the Etsy ID and the monthly count leave the browser.
const header=text=>text.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'')
const ids=new Set(['listingid','etsylistingid','id','listingurl','listinglink','etsylink','etsyurl','url','link','producturl','productlink','productid','listing','lien','lienetsy','idannonce','iddelannonce','urlannonce','urldelannonce','lienannonce','liendelannonce','numerodannonce'])
const counts=new Set(['mosales','monthlysales','estmosales','estmonthlysales','estimatedmonthlysales','monthlyestimatedsales','salespermonth','salesmonth','salesmo','ventesmois','ventesparmois','ventesmensuelles','ventesmensuellesestimees','estimationdesventesmensuelles'])
export function parseTable(raw){
  if(typeof raw!=='string'||raw.length>8*1024*1024)throw Error('Export vide ou supérieur à 8 Mo.')
  let text=raw.replace(/^\uFEFF/,'').trim()
  const separator=text.match(/^sep=([,;\t])\r?\n/i)
  if(separator)text=text.slice(separator[0].length)
  const first=text.split(/\r?\n/,1)[0].replace(/"([^"]|"")*"/g,'')
  const sep=separator?.[1]||[',',';','\t'].sort((a,b)=>first.split(b).length-first.split(a).length)[0]
  let rows=[],row=[],cell='',quoted=false
  for(let n=0;n<=text.length;n++){
    const c=text[n]??'\n'
    if(c==='"'&&(quoted||!cell)){
      if(quoted&&text[n+1]==='"'){cell+='"';n++}else quoted=!quoted
    }else if(!quoted&&(c===sep||c==='\r'||c==='\n')){
      row.push(cell.trim());cell=''
      if(row.length>300)throw Error('Trop de colonnes.')
      if(c!==sep){
        if(row.some(Boolean))rows.push(row)
        row=[]
        if(c==='\r'&&text[n+1]==='\n')n++
      }
    }else cell+=c
  }
  if(quoted||rows.length<2||rows.length>30001)throw Error('Export incomplet ou illisible. Utilise le CSV Product Analytics.')
  const names=rows.shift(),keys=names.map(header)
  return {names,rows,id:keys.findIndex(k=>ids.has(k)),sales:keys.findIndex(k=>counts.has(k))}
}
function extractId(raw){
  if(/^[1-9]\d{0,19}$/.test(raw))return raw
  return raw.match(/^https:\/\/(?:www\.)?etsy\.com\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?listing\/([1-9]\d{0,19})(?:[/?#]|$)/i)?.[1]||null
}
function volume(s){
  if(/^[1-9]\d{0,2}([ ,\u00a0\u202f]\d{3})+$/.test(s))s=s.replace(/[ ,\u00a0\u202f]/g,'')
  if(!/^\d+(?:[.,]0{1,2})?$/.test(s))return null
  const n=Number(s.replace(',','.'))
  return Number.isSafeInteger(n)&&n<=100000000?n:null
}
export function matchCSV(table,targets,idColumn=table.id,volumeColumn=table.sales){
  if(idColumn<0||volumeColumn<0||idColumn===volumeColumn)throw Error('Sélectionne le numéro ou le lien Etsy et les ventes mensuelles.')
  const selected=new Map(targets.map(({id,date})=>[id,date]))
  const matches=new Map(),conflicts=new Set()
  let missing=0,untracked=0,duplicates=0
  for(const row of table.rows){
    if(row.length!==table.names.length){missing++;continue}
    const id=extractId(row[idColumn]||''),n=volume(row[volumeColumn]||'')
    if(!id||n==null){missing++;continue}
    if(!selected.has(id)){untracked++;continue}
    if(matches.has(id)){
      if(matches.get(id).total!==n)conflicts.add(id)
      else duplicates++
    }else matches.set(id,{id,seen:selected.get(id),total:n})
  }
  return {entries:[...matches.values()].filter(r=>!conflicts.has(r.id)),conflicts:conflicts.size,duplicates,missing,untracked}
}
