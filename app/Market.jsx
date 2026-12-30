'use client'
import React,{useEffect,useMemo,useState} from 'react'
import {BadgeCheck,CalendarDays,ChartLine,ChevronLeft,CircleAlert,ExternalLink,FlaskConical,ImageOff,Package,RefreshCw,Search,Store,Wallet} from 'lucide-react'
import {duration,fmt,money,unit} from './data.js'
import {listingLink,scenarios} from './etsy.js'
import {follow,ordered,summary} from './marketView.js'
import {ImportSales,Shops,ShopMini} from './MarketVolumes.jsx'
import {DemandLine,DemandDetail,DemandView,Method} from './MarketDemand.jsx'
import {assess,fold,occasions,shortlist} from './marketSelection.js'
import {EventFilters,Decision,PickMark,PickSummary,SelectionGuide} from './MarketSelection.jsx'
import './market.css'
import './marketVolumes.css'

const out={target:'_blank',rel:'noreferrer noopener'}
const date=(day,year=false)=>new Date(day+'T12:00:00Z').toLocaleDateString('fr-FR',{day:'numeric',month:'short',...(year?{year:'numeric'}:{})})
const signed=n=>n==null?'—':(n>0?'+':'')+money(n)
const trend=n=>n==null?'':n>0?'mk-good':n<0?'mk-bad':''
const status={ok:'Stock suffisant',unknown:'Stock à vérifier',missing:'Stock insuffisant'}
const badgeAge=i=>i.age==null?'Date inconnue':i.age?'Indice d’il y a ≈ '+i.age+' mois':'Relevé du jour'
const demand=i=>i.monthlySales==null?'Volume mensuel inconnu':(i.salesType==='estimate'?'≈ ':'')+fmt(i.monthlySales,0)+' ventes/mois'
const metric=(row,key,mode)=>key==='price'?row.price:key==='reviews'?row.reviews:key==='sales'?row.monthlySales:row.options?.[mode]?.calc?.net
function Photo({item}){
  const [failed,set]=useState(false)
  return item.image&&!failed?<img loading="lazy" src={item.image} referrerPolicy="no-referrer" alt={item.title} onError={()=>set(true)}/>:<span className="mk-missing"><ImageOff/>Photo indisponible</span>
}
function Card({group,open,trial=false}){
  const {item:i,calc,delta,samples,latest}=group
  const s=i.options[i.mode].status
  return <article className="mk-card">
    <button className="mk-open" onClick={open} aria-label={(group.trial.selected?'À tester · ':'')+'Détail et évolution · '+i.title}>
      <div className="mk-image"><Photo key={i.image} item={i}/>{group.trial.selected&&<PickMark/>}
        {(group.demand.badge?.badge??i.badge)&&<span className="mk-badge"><BadgeCheck size={16}/>Best-seller {group.demand.badge?date(group.demand.badge.date,true):i.age?'il y a ≈ '+i.age+' mois':i.age===0?'Etsy':'repéré'}</span>}</div>
      <div className="mk-copy">
        <div className="mk-between mk-small"><span>{[...group.events.map(e=>e.name),group.family].join(' · ')}</span>
          {!latest?<span>Dernier relevé le {date(i.date)}</span>:!i.everbee&&i.monthlySales!=null?<span>Fiche · {demand(i)}</span>:null}</div>
        <h2>{i.title}</h2>
        <div className="mk-small mv-seller">{i.shop}{!trial&&group.shop.delta!=null?' · Compteur boutique '+(group.shop.delta===0?'stable':(group.shop.delta>0?'+':'')+fmt(group.shop.delta))+' sur '+group.shop.span+' j':''}</div>
        {trial?<PickSummary group={group}/>:<>
        {i.everbee&&<div className="mk-small">EverBee · {date(i.salesDate,true)} · {demand(i)}</div>}
        <DemandLine group={group}/>
        <div className="mk-between mk-numbers"><div><small>Prix Etsy</small><b>{money(i.price)}</b></div>
          <div><small>Marge estimée</small><b className={trend(calc?.net)}>{calc?signed(calc.net):'À chiffrer'}</b></div>
          <div><small>Par heure</small><b>{money(calc?.perHour)}</b></div></div>
        <div className="mk-tags"><span className={s==='ok'?'mk-stock':''}>{s==='ok'?scenarios[i.mode]+' en stock':status[s]}</span>
          <span>{i.spec.x2d===true?'Profil X2D':i.spec.x2d===false?'Profil incompatible':'X2D à confirmer'}</span></div>
        <div className="mk-small">{i.spec.grams?unit(i.spec.grams,'g'):'Poids inconnu'} · {i.spec.seconds?duration(i.spec.seconds):'Durée inconnue'} · {i.spec.source}</div>
        </>}
      </div>
    </button>
    <div className="mk-bottom mk-between"><button onClick={open}><ChartLine size={17}/>{samples.length===1?'Premier relevé':delta==null?samples.length+' relevés':delta===0?'Prix stable':'Prix '+signed(delta)}</button>
      <a href={listingLink(i.id)} {...out}>Etsy <ExternalLink size={15}/></a></div>
  </article>
}
function Timeline({samples,mode}){
  const [key,set]=useState('price')
  const rows=samples.slice().reverse()
  const values=rows.map(r=>metric(r,key,mode))
  const numbers=values.filter(Number.isFinite)
  const min=Math.min(...numbers),max=Math.max(...numbers),span=max-min||1
  const from=Date.parse(rows[0].date),to=Date.parse(rows.at(-1).date)
  const points=rows.map((r,n)=>({x:from===to?240:14+452*(Date.parse(r.date)-from)/(to-from),y:max===min?72:120-96*(values[n]-min)/span,date:r.date,v:values[n]}))
  const label=v=>['price','net'].includes(key)?money(v):fmt(v,0)
  return <section className="mk-panel">
    <div className="mk-between"><h2>Évolution</h2><select aria-label="Indicateur du graphique" value={key} onChange={e=>set(e.target.value)}>
      <option value="price">Prix Etsy</option><option value="net">Marge estimée</option><option value="sales">Ventes par mois</option><option value="reviews">Avis de l’article</option>
    </select></div>
    {numbers.length>1?<><div className="mk-between mk-lims"><span>Min. {label(min)}</span><span>Max. {label(max)}</span></div>
      <svg className="mk-trend" role="img" aria-label="Historique chronologique, valeurs dans le tableau" viewBox="0 0 480 143">
        {[24,72,120].map(y=><path key={y} d={'M10 '+y+'H470'} stroke="var(--line)" strokeDasharray="4 4"/>)}
        {points.map(({x,y,date:d,v},n)=>v!=null&&<g key={d}>{points[n-1]?.v!=null&&<path d={'M'+points[n-1].x+' '+points[n-1].y+' L'+x+' '+y} stroke="var(--accent)" strokeWidth="3" fill="none"/>}
          <circle cx={x} cy={y} r={points.length>40?2.5:5} fill="var(--accent)"><title>{date(d,true)+' · '+label(v)}</title></circle></g>)}
      </svg><div className="mk-between mk-small"><span>{date(rows[0].date,true)}</span><span>{date(rows.at(-1).date,true)}</span></div></>:
      <p className="mk-start">{numbers.length?'Premier point à '+label(numbers[0])+'. La courbe apparaîtra au deuxième relevé chiffré.':'Aucune donnée disponible pour cet indicateur.'}</p>}
    <div className="mk-table"><table><thead><tr><th>Date</th><th>Prix</th><th>Marge</th><th>Ventes/mois</th><th>Avis</th></tr></thead>
      <tbody>{samples.map(r=><tr key={r.date}><td>{date(r.date,true)}</td><td>{money(r.price)}</td><td>{money(metric(r,'net',mode))}</td>
        <td>{r.salesType==='estimate'?'≈ ':''}{fmt(r.monthlySales)}</td><td>{fmt(r.reviews)}</td></tr>)}</tbody></table></div>
    <p className="mk-small">Les valeurs manquantes restent vides. Les ventes précédées de ≈ sont estimées. Les marges utilisent les tarifs de chaque relevé et le même choix de couleur.</p>
  </section>
}
function Detail({group,back,db,openModel,onDone,view}){
  const {item:i,samples}=group
  const [mode,pick]=useState(i.mode)
  const option=i.options[mode],c=option.calc
  const {manual,labourRate,extra,settings:s}=i.assumptions
  return <>
    <div className="mk-between"><button className="btn" onClick={back}><ChevronLeft size={17}/>{view==='tests'?'Retour à la sélection':view==='estimates'?'Toutes les estimations':view==='shops'?'Toutes les boutiques':'Toutes les annonces'}</button><span className="mk-small">Dernier relevé le {date(i.date,true)}</span></div>
    <div className="mk-detail">
      <section className="mk-panel">
        <div className="mk-image"><Photo item={i}/></div>
        <div className="mk-between mk-small"><span>{[...group.events.map(e=>e.name),group.family,i.shop].join(' · ')}</span><span>{i.id}</span></div>
        <h2>{i.title}</h2>
        <p>{i.variant}</p>
        <div className="mk-between"><b className="mk-price">{money(i.price)} {i.regularPrice>i.price&&<del>{money(i.regularPrice)}</del>}</b><span>Port France {money(i.shippingFrance)}</span></div>
        <div className="mk-tags"><a className="btn black" href={listingLink(i.id)} {...out}>Fiche Etsy <ExternalLink size={16}/></a>
          {i.makerworld&&<a className="btn" href={i.makerworld} {...out}>MakerWorld <ExternalLink size={16}/></a>}
          {i.reference&&<a className="btn" href={i.reference} {...out}>Source du profil <ExternalLink size={16}/></a>}
          {i.modelId&&db.models.some(m=>m.id===i.modelId)&&<button className="btn" onClick={()=>openModel(i.modelId)}>Ma collection</button>}</div>
        <hr/><h3>{i.monthlySales!=null?'Fiche · '+demand(i):'Indices sur la fiche'}</h3><p>{i.signal}</p><p className="mk-small">{badgeAge(i)}{i.salesSource?' · '+i.salesSource:''}</p>
        {i.salesDate&&<p className="mk-small">Volume de l’annonce entière relevé le {date(i.salesDate,true)}. Toutes les variantes sont réunies.</p>}
        <ShopMini item={i} shop={group.shop}/>
        <hr/><h3>Fabrication sur la X2D</h3><p>{i.material} · {i.spec.x2d===true?'Profil compatible':i.spec.x2d===false?'Profil incompatible':'Compatibilité à tester'}</p>
        <p>{i.modelName||''} {i.match}</p>
        <h3>Droits et mise en vente</h3><p>{i.rights}</p>
        <a className="mk-link" href="https://www.etsy.com/legal/creativity/" {...out}>Règles de créativité Etsy <ExternalLink size={15}/></a>
      </section>
      <div className="mk-stack"><Decision group={group}/><DemandDetail group={group} onDone={onDone}/><section className="mk-panel">
        <div className="mk-between"><h2>Marge au prix Etsy hors port</h2><a href="#profit" className="mk-link">Mes coûts</a></div>
        <p>{i.spec.source} · {i.spec.material||'Matière à préciser'} · {unit(i.spec.grams,'g')} · {duration(i.spec.seconds)}{i.spec.plates?' · '+i.spec.plates+' plateau(x)':''} · {i.batch} unité(s) de vente</p>
        <div className="mk-modes">{Object.entries(scenarios).map(([m,title])=><button key={m} aria-pressed={mode===m} onClick={()=>pick(m)}>{title}<b>{money(i.options[m].calc?.net)}</b><small>{status[i.options[m].status]}</small></button>)}</div>
        <p className="mk-small">{option.reason} {i.held>0&&unit(i.held,'g')+' déjà prévus pour les impressions en cours.'}</p>
        {c?<><div className="mk-totals"><div><small>Résultat par vente</small><b className={trend(c.net)}>{signed(c.net)}</b><span>{unit(c.margin,'%',1)} de marge</span></div>
          <div><small>Seuil de rentabilité</small><b>{money(c.breakEven)}</b><span>{money(c.suggested)} pour {unit(s.margin,'%')}</span></div>
          <div><small>Heure machine</small><b>{money(c.perHour)}</b><span>{money(c.cost)} de coût total par vente</span></div></div>
          <details className="mk-costs"><summary>Voir les coûts et les hypothèses</summary>
          {[['Filament',c.filament],['Électricité',c.electricity],['X2D, AMS et entretien',c.equipment],['Travail manuel',s.labour],['Emballage et suppléments',s.pack+extra],['Port net à ta charge',s.shipping],['Frais de vente',c.fees]].map(([label,v])=><div key={label} className="mk-between"><span>{label}</span><b>{money(v)}</b></div>)}
          <p>Les tarifs de l’atelier sont conservés au minimum. Temps prévu de {manual} min à {money(labourRate)}/h. Pertes de {unit(s.loss,'%')}. Frais estimés de {unit(s.fee,'%')} + {money(s.fixed)} par vente. Le port du concurrent est exclu. Hors fiscalité et coûts de conception ou licence non renseignés.</p>
          </details>{s.machine==null&&<p className="mk-bad">Prix machine manquant dans les coûts. Amortissement incomplet.</p>}</>:
          <p className="mk-start">Il manque le prix, le poids ou la durée pour estimer la marge. Cette annonce reste suivie.</p>}
      </section>
      <Timeline samples={group.history||samples} mode={mode}/></div>
    </div>
  </>
}
export default function Market({db,openModel}){
  const [days,setDays]=useState(null),[error,setError]=useState(''),[tick,reload]=useState(0),[busy,setBusy]=useState(false)
  const [period,range]=useState(30),[q,search]=useState(''),[filter,show]=useState(''),[sort,order]=useState('recent'),[id,pick]=useState(null)
  const [older,setOlder]=useState(false)
  const [signals,setSignals]=useState([]),[category,setCategory]=useState('')
  const [view,setView]=useState(()=>{
    const v=typeof window!=='undefined'&&new URLSearchParams(window.location.search).get('veille')
    return ['tests','shops','estimates'].includes(v)?v:'items'
  })
  const [event,setEvent]=useState(()=>{
    const e=typeof window!=='undefined'&&new URLSearchParams(window.location.search).get('evenement')
    return occasions.some(o=>o.id===e)?e:''
  })
  function navigate(v,e=event){
    setView(v);setEvent(e)
    if(e!==event){setCategory('');show('');search('')}
    const url=new URL(location.href)
    if(v==='items')url.searchParams.delete('veille')
    else url.searchParams.set('veille',v)
    if(e)url.searchParams.set('evenement',e)
    else url.searchParams.delete('evenement')
    window.history.replaceState(window.history.state,'',url)
  }
  const criteria=JSON.stringify([sort,filter,category,q,period,event,view])
  const [pagination,changePage]=useState({criteria,limit:24})
  if(pagination.criteria!==criteria)changePage({criteria,limit:24})
  const limit=pagination.limit
  const extend=next=>changePage(previous=>({criteria,limit:next(previous.limit)}))
  const loaded=()=>reload(n=>n+1)
  useEffect(()=>{
    const controller=new AbortController()
    async function read(){
      setBusy(true);setError('')
      try{
        let more='',rows=[],signals=[]
        do{
          const r=await fetch('/api/market'+(more?'?before='+more:''),{signal:controller.signal,cache:'no-store'})
          if(!r.ok)throw Error()
          const page=await r.json()
          if(!more)signals=page.signals||[]
          rows=rows.concat(page.days)
          more=page.more
        }while(more&&(!period||Date.parse(rows[0].date)-Date.parse(more)<(period-1)*86400000))
        if(!controller.signal.aborted){setDays(rows);setOlder(!!more);setSignals(signals)}
      }catch{if(!controller.signal.aborted)setError('Lecture de la veille impossible. Réessaie dans un instant.')}
      finally{if(!controller.signal.aborted)setBusy(false)}
    }
    read()
    const focus=()=>{if(!document.hidden)reload(n=>n+1)}
    window.addEventListener('focus',focus)
    const timer=setInterval(focus,300000)
    return ()=>{clearInterval(timer);window.removeEventListener('focus',focus);controller.abort()}
  },[tick,period])
  const all=useMemo(()=>{
    const end=[days?.[0]?.date,signals[0]?.date].filter(Boolean).sort().at(-1)
    return follow(days||[],period,signals).map(g=>assess(g,end))
  },[days,period,signals])
  // Filtering comes after calculating the complete shop's denominator.
  const scope=event?all.filter(g=>g.events.some(e=>e.id===event)):all
  const picks=shortlist(scope)
  const categories=[...new Set(scope.map(g=>g.family))].sort((a,b)=>a.localeCompare(b,'fr'))
  const query=fold(q)
  const groups=ordered(scope.filter(g=>{
    const i=g.item
    return (!category||g.family===category)&&(!query||fold([i.title,i.category,g.family,...g.events.map(e=>e.name),i.shop,i.id,i.material,i.match].join(' ')).includes(query))&&
      (!filter||({badge:g.demand.badge?.badge??i.badge,profit:g.calc?.net>0,stock:g.available,available:g.available&&g.calc?.net>0,unknown:!g.calc,latest:g.latest,bee:i.everbee,matched:!!i.modelId,vol:i.monthlySales!=null,growing:g.shop.delta>0})[filter])
  }),sort)
  const stat=summary(groups),selected=all.find(g=>g.item.uid===id)
  const pending=groups.filter(g=>g.trial.pending&&g.item.spec.x2d!==false).length
  const listings=new Set(scope.map(g=>g.item.id)).size
  function select(key){pick(key);window.scrollTo(0,0)}
  if(selected)return <div className="mk"><Detail key={id} group={selected} db={db} openModel={openModel} view={view} onDone={loaded} back={()=>select(null)}/></div>
  return <div className="mk">
    <div className="mk-head mk-between"><div><CalendarDays size={18}/>{days?.length?'Dernier relevé le '+date(days[0].date,true):'Suivi quotidien'} · Veille prévue à 9 h (Paris)</div>
      <div><a className="btn" href="#series">À produire en série</a><select aria-label="Période des relevés" value={period} onChange={e=>range(+e.target.value)}><option value={7}>7 jours</option><option value={30}>30 jours</option><option value={90}>90 jours</option><option value={0}>Tout l’historique</option></select>
        <button className="btn" aria-label="Relire les relevés" onClick={()=>reload(tick+1)} disabled={busy}><RefreshCw size={17} className={busy?'spin':''}/></button></div>
    </div>
    {error&&<div role="alert" className="warning"><CircleAlert size={18}/>{error}</div>}
    {!days?.length?!error&&<div className="mk-start">{busy||!days?'Chargement des relevés…':'Aucun relevé enregistré pour le moment.'}</div>:<>
      <div className="mv-tools">
        <div className="mv-views ms-tabs" role="group" aria-label="Vues de la veille">
        <button aria-pressed={view==='items'} onClick={()=>navigate('items')}>Articles · {listings}</button>
        <button className="ms-picks" aria-pressed={view==='tests'} onClick={()=>navigate('tests')}><FlaskConical size={17} aria-hidden="true"/>À tester · {picks.length}</button>
        <button aria-pressed={view==='shops'} onClick={()=>navigate('shops')}>Boutiques · {new Set(scope.map(g=>g.item.shop?.toLowerCase()).filter(Boolean)).size}</button>
        <button aria-pressed={view==='estimates'} onClick={()=>navigate('estimates')}>Estimations</button></div>
        <ImportSales groups={all} onDone={loaded}/>
      </div>
      <EventFilters all={all} event={event} choose={e=>navigate(view,e)}/>
      {!scope.length&&event?<div className="mk-start">Aucun relevé pour cet événement sur la période choisie.
        {!!period&&<button className="mk-link" onClick={()=>range(0)}>Voir tout l’historique</button>}
        <button className="mk-link" onClick={()=>navigate(view,'')}>Tous les événements</button></div>:
      view==='estimates'?<DemandView key={event} groups={scope} open={select}/>:view==='shops'?<Shops key={event} groups={scope} open={select} onDone={loaded}/>:
      view==='tests'?<>
        <SelectionGuide count={picks.length} goal={picks[0]?.trial.test.goal}/>
        {picks.length?<div className="mk-grid">{picks.slice(0,limit).map(g=><Card trial key={g.item.uid} group={g} open={()=>select(g.item.uid)}/>)}</div>:
          <div className="mk-start">Aucune fiche ne remplit tous les critères pour le moment. Les autres idées restent consultables.
          <button className="mk-link" onClick={()=>{search('');show('');setCategory('');navigate('items')}}>Voir les articles et leurs limites</button></div>}
        {picks.length>limit&&<button className="btn mv-more" onClick={()=>extend(n=>n+24)}>Afficher la suite · {limit} sur {picks.length}</button>}
        <Method/>
      </>:<>
      <div className="mk-kpis">
        {[[Store,'Variantes suivies',stat.count,stat.badges+' avec badge relevé'],[ChartLine,'Prix médian',money(stat.median),'Hors livraison'],[Wallet,'Marge positive',stat.costed?stat.positive+' / '+stat.costed:'—',stat.costed?'Sur les variantes chiffrées':'Coûts à compléter'],[Package,'Filament disponible',!stat.stock&&pending?'À vérifier':stat.stock+' / '+stat.count,pending?'Impression en cours à répartir':'Couleur d’origine, noir ou blanc']].map(([Icon,label,value,note])=>
          <div key={label}><div><Icon size={18}/>{label}</div><b>{value}</b><small>{note}</small></div>)}
      </div>
      <div className="mk-filters mv-categories">
        <label><Search size={18}/><input aria-label="Rechercher une annonce" type="search" value={q} placeholder="Produit, catégorie, matière…" onChange={e=>search(e.target.value)}/></label>
        <select aria-label="Catégorie de produit" value={category} onChange={e=>setCategory(e.target.value)}><option value="">Toutes les catégories</option>{categories.map(c=><option key={c}>{c}</option>)}</select>
        <select aria-label="Filtrer les annonces" value={filter} onChange={e=>show(e.target.value)}>
          <option value="">Toutes les annonces</option><option value="latest">Dernier relevé</option><option value="badge">Badge Best-seller</option><option value="profit">Marge positive</option>
          <option value="matched">Dans ma collection</option><option value="bee">Estimations EverBee</option><option value="vol">Volume renseigné</option><option value="growing">Boutiques en progression</option>
          <option value="stock">Filament disponible</option><option value="available">Stock et marge positive</option><option value="unknown">À chiffrer</option>
        </select>
        <select aria-label="Trier les annonces" value={sort} onChange={e=>order(e.target.value)}>
          <option value="recent">Relevés récents</option><option value="profit">Meilleure marge en €</option><option value="hour">Gain par heure</option><option value="volume">Ventes par mois</option><option value="shop">Écart de la boutique</option><option value="price">Prix décroissant</option>
        </select>
      </div>
      <div className="ms-help mk-between"><p className="mk-small" aria-live="polite">Prix Etsy hors port · La variation de la boutique couvre tous ses articles.</p><Method/></div>
      <div className="mk-grid">{groups.slice(0,limit).map(g=><Card key={g.item.uid} group={g} open={()=>select(g.item.uid)}/>)}</div>
      {groups.length>limit&&<button className="btn mv-more" onClick={()=>extend(n=>n+24)}>Afficher la suite · {limit} sur {groups.length}</button>}
      {!groups.length&&<div className="mk-start">Aucune annonce pour ces critères. <button className="mk-link" onClick={()=>{search('');show('');setCategory('');navigate(view,'')}}>Effacer les filtres</button></div>}
      <p className="mk-small">Le nombre d’articles compte chaque fiche Etsy une fois. Le détail conserve chaque variante et son dernier relevé sur la période. Consulte la fiche pour la compatibilité, les hypothèses et les droits de vente. {older&&'Choisis « Tout l’historique » pour remonter plus loin.'}</p>
    </>}</>}
  </div>
}
