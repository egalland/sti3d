'use client'
import React,{useMemo,useState} from 'react'
import {ExternalLink,Upload,Store,Search} from 'lucide-react'
import {fmt} from './data.js'
import {matchCSV,parseTable} from './everbee.mjs'
import {shopsOf} from './marketView.js'
const dayText=d=>d?new Date(d+'T12:00:00Z').toLocaleDateString('fr-FR'):'—'
const today=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Paris'}).format(new Date())
const out={rel:'noreferrer noopener',target:'_blank'}
const shopUrl=name=>'https://www.etsy.com/fr/shop/'+encodeURIComponent(name)
const diff=n=>n==null?'—':(n>0?'+':'')+fmt(n)
export async function send(kind,date,entries){
  const res=await fetch('/api/market/sales',{method:'POST',headers:{'X-Strate':'1','Content-Type':'application/json'},body:JSON.stringify({kind,date,entries})})
  const data=await res.json().catch(()=>({}))
  if(!res.ok)throw Error(data.error||'Enregistrement impossible. Vérifie la connexion.')
  return data
}
export function ImportSales({groups,onDone}){
  const [table,setTable]=useState(null),[column,setColumn]=useState(-1),[sales,setSales]=useState(-1)
  const [date,setDate]=useState(today),[busy,setBusy]=useState(false),[message,status]=useState('')
  const preview=useMemo(()=>table&&column>=0&&sales>=0&&column!==sales?
    matchCSV(table,groups.map(g=>g.item),column,sales):null,[groups,table,column,sales])
  async function read(e){
    const file=e.target.files?.[0]
    if(!file)return
    e.target.value=''
    status('');setTable(null);setBusy(true)
    try{
      if(file.size>8*1024*1024)throw Error('Choisis un export de 8 Mo maximum.')
      const b=new Uint8Array(await file.arrayBuffer())
      const text=new TextDecoder(b[0]===255&&b[1]===254?'utf-16le':'utf-8').decode(b)
      const next=parseTable(text)
      setTable(next);setColumn(next.id);setSales(next.sales)
    }catch(err){status(err.message)}finally{setBusy(false)}
  }
  async function confirm(){
    if(!preview?.entries.length||!date||busy)return
    setBusy(true);status('')
    try{
      const data=await send('everbee',date,preview.entries)
      status(data.added+' estimation(s) ajoutée(s) · '+data.existing+' déjà présentes · '+data.conflicts+' en conflit, ignorées.')
      setTable(null);onDone()
    }catch(err){status(err.message)}finally{setBusy(false)}
  }
  const options=table?.names.map((n,i)=><option value={i} key={i}>{n||'Colonne '+(i+1)}</option>)
  return <details className="mv-import"><summary><Upload size={17}/>Importer un CSV EverBee</summary>
    <div><p>Choisis un export <a className="mk-link" href="https://help.everbee.io/en/article/3-product-analytics" {...out}>Product Analytics <ExternalLink size={14}/></a> avec le numéro ou le lien Etsy et les ventes mensuelles. Chaque estimation concerne l’annonce entière, toutes variantes confondues.</p>
    <p className="mk-small">Le fichier est lu sur ton appareil. Seuls les numéros suivis et leurs volumes datés sont enregistrés. Aucun crédit utilisé.</p>
    <input aria-label="Export EverBee" type="file" accept=".csv,.tsv,text/csv" onChange={read} disabled={busy}/>
    {table&&<>
      <div className="mv-fields"><label>Numéro ou lien Etsy<select value={column} onChange={e=>setColumn(+e.target.value)}><option value={-1}>Choisir une colonne</option>{options}</select></label>
      <label>Ventes mensuelles<select value={sales} onChange={e=>setSales(+e.target.value)}><option value={-1}>Choisir une colonne</option>{options}</select></label>
      <label>Date de l’export<input type="date" max={today()} value={date} onChange={e=>setDate(e.target.value)}/></label></div>
      {preview?<><p><strong>{preview.entries.length} correspondance(s)</strong> sur {table.rows.length} lignes · {preview.untracked} hors sélection · {preview.missing} incomplètes · {preview.duplicates} doublons · {preview.conflicts} conflits.</p>
        <p className="mk-small">La correspondance utilise les annonces de la période choisie, même avec un filtre. Vérifie que le chiffre correspond à un mois. Les totaux de boutique, avis et ventes cumulées ne conviennent pas.</p>
        {preview.entries.slice(0,3).map(r=><p key={r.id}>{groups.find(g=>g.item.id===r.id)?.item.title} · ≈ {fmt(r.total)} ventes/mois</p>)}
        <button className="btn black" disabled={!preview.entries.length||busy||!date||date>today()} onClick={confirm}>Enregistrer les estimations</button>
      </>:<p>Sélectionne deux colonnes distinctes. Si les ventes mensuelles sont absentes de l’export, aucun volume ne peut être importé.</p>}
    </>}
    {message&&<p role="status">{message}</p>}</div>
  </details>
}
export function ShopMini({item,shop}){
  if(!item.shop)return null
  const {latest,previous,undated,delta,span}=shop
  return <><hr/><div className="mk-between"><h3>Boutique entière</h3><a href={shopUrl(item.shop)} {...out} className="mk-link">{item.shop} <ExternalLink size={15}/></a></div>
    {latest?<><p><b>{fmt(latest.total)} ventes</b> au {dayText(latest.date)} · {latest.source}</p>
      <p>{previous?diff(delta)+' en '+span+' j depuis le '+dayText(previous.date):'Premier compteur daté. Un second relevé permettra la comparaison.'}</p></>:
      undated?<p>{fmt(undated.total)} ventes dans une copie plus ancienne. {undated.note}</p>:<p>Compteur à relever.</p>}
    <p className="mk-small">La variation inclut tous les articles et peut refléter des annulations. Strate la croise avec les avis pour estimer la part de cette fiche.</p></>
}
function ShopRow({row,onDone,open}){
  const [count,change]=useState(''),[busy,setBusy]=useState(false),[msg,status]=useState('')
  const item=row.items[0],last=row.latest,fallback=row.undated
  async function submit(e){
    e.preventDefault()
    if(busy||!/^\d{1,9}$/.test(count))return
    setBusy(true)
    try{
      const data=await send('shop',today(),[{shop:row.name,seen:item.date,id:item.id,total:Number(count)}])
      status(data.conflicts?'Une autre valeur est déjà enregistrée aujourd’hui.':data.existing?'Compteur déjà enregistré.':'Compteur enregistré.')
      change('');onDone()
    }catch(error){status(error.message)}finally{setBusy(false)}
  }
  return <details className="mv-row"><summary>
    <span><b>{row.name}</b><small>{row.items.length} fiche{row.items.length>1?'s':''} suivie{row.items.length>1?'s':''}{row.items.some(i=>i.badge)?' · Best-seller repéré':''}</small></span>
    <span><b>{fmt(last?.total??fallback?.total)}</b><small>{last?last.source+' · '+dayText(last.date):fallback?'Index non daté':'À relever'}</small></span>
    <span><b className={row.delta>0?'mk-good':row.delta<0?'mk-bad':''}>{diff(row.delta)}</b><small>{row.span?'sur '+row.span+' j'+(row.indirect?' · index':''):last?'Premier point':'Non calculé'}</small></span>
  </summary>
    <div className="mv-body">
      <a className="mk-link" href={shopUrl(row.name)} {...out}>Voir la boutique Etsy <ExternalLink size={15}/></a>
      {row.samples.length>0&&<div className="mk-table"><table><thead><tr><th>Date</th><th>Source</th><th>Compteur</th><th>Variation</th></tr></thead>
        <tbody>{row.samples.map((p,n)=><tr key={p.date}><td>{dayText(p.date)}</td><td>{p.link?<a href={p.link} {...out}>{p.source} <ExternalLink size={14}/></a>:p.source}</td><td>{fmt(p.total)}</td><td>{row.samples[n+1]?diff(p.total-row.samples[n+1].total):'—'}</td></tr>)}</tbody></table></div>}
      {fallback&&<p className="mk-small">Ancien compteur de {fmt(fallback.total)} ventes, hors calcul. {fallback.note} {fallback.source&&<a href={fallback.source} className="mk-link" {...out}>Source Etsy <ExternalLink size={14}/></a>}</p>}
      <form onSubmit={submit}><label>Compteur Etsy exact du {dayText(today())}<input type="text" inputMode="numeric" placeholder="Total des ventes" maxLength={9} value={count} onChange={e=>change(e.target.value)}/></label>
        <button className="btn black" disabled={busy||!/^\d{1,9}$/.test(count)}>Enregistrer</button></form>
      {msg&&<p role="status">{msg}</p>}
      <div className="mk-tags">{row.items.map(i=><button key={i.uid} className="btn" onClick={()=>open(i.uid)}>{i.title}</button>)}</div>
    </div>
  </details>
}
export function Shops({groups,onDone,open}){
  const [q,setQ]=useState(''),[type,setType]=useState('')
  const rows=shopsOf(groups)
  const selected=rows.filter(s=>[s.name,...s.items.map(r=>r.title)].join(' ').toLowerCase().includes(q.trim().toLowerCase())&&
    (!type||(type==='changes'?s.delta!=null:type==='dated'?s.latest:type==='badge'?s.items.some(i=>i.badge):type==='index'?s.undated&&!s.latest:!s.latest&&!s.undated)))
  return <>
    <div className="mk-kpis">{[['Boutiques',rows.length],['Compteurs datés',rows.filter(s=>s.latest).length],['Index sans date précise',rows.filter(s=>!s.latest&&s.undated).length],['Écarts mesurables',rows.filter(s=>s.delta!=null).length]].map(([l,n])=><div key={l}><div>{l}</div><b>{n}</b></div>)}</div>
    <div className="mk-filters mv-search"><label><Search size={17}/><input type="search" aria-label="Rechercher une boutique" value={q} placeholder="Boutique ou article…" onChange={e=>setQ(e.target.value)}/></label>
      <select aria-label="Filtrer les boutiques" value={type} onChange={e=>setType(e.target.value)}><option value="">Toutes les boutiques</option><option value="dated">Compteurs datés</option><option value="changes">Avec évolution</option><option value="badge">Avec badge repéré</option><option value="index">Index sans date</option><option value="unknown">À relever</option></select></div>
    <p className="mk-small">La variation mesure la différence entre les deux derniers compteurs datés pour toute la boutique. Etsy exclut les annulations. Un chiffre issu de l’index est daté de sa collecte par le moteur de recherche. Les copies sans date précise restent hors calcul. <a className="mk-link" href="https://help.etsy.com/hc/fr/articles/360024112734" {...out}>Méthode Etsy <ExternalLink size={14}/></a></p>
    <div className="mv-rows">
      <div className="mv-titles"><span><Store size={17}/> Boutique</span><span>Ventes cumulées</span><span>Variation</span></div>
      {selected.map(row=><ShopRow key={row.name} row={row} open={open} onDone={onDone}/>)}
      {!selected.length&&<p className="mk-start">Aucune boutique pour ces critères.</p>}
    </div></>
}
