'use client'
import React,{useState} from 'react'
import {ArrowUpRight,Boxes,Brush,Check,ChevronDown,CircleDot,ClipboardList,Download,Droplet,Factory,FileStack,
  Keyboard,KeyRound,Package,Palette,Pipette,Plus,Scissors,Search,ShoppingBasket,SlidersHorizontal,
  Tags,Wrench,X} from 'lucide-react'
import {fmt,money,shortDate,weight} from './data'
import Field,{AttachmentDose} from './SeriesField.jsx'
import BasketComparison from './BasketComparison.jsx'
import Inventory,{SupplyTabs} from './Inventory.jsx'
import {supplyPage} from './inventory.js'
import {batch,mixedBatch,maxUnits} from './seriesPlan.js'
import {tools,unitFor,paintDose,requirement} from './seriesKits.js'
import {supplies,categories,titles,hints,amount,packLabel,rateLabel,sizeLabel,terms,supplier,byShop,orderText} from './seriesSupplies.js'
import './supplies.css'

const icons={switch:Keyboard,ring:KeyRound,glue:Droplet,pads:CircleDot,sealed:Palette,paint:Palette,pots:Boxes,
  brush:Brush,card:FileStack,filler:Package,tape:Tags,box:Package,opener:Wrench,flat:Wrench,cutter:Scissors,pipettes:Pipette,
  gift:Package,compact:Package,outer:Boxes,ribbon:Tags}
const outside={target:'_blank',rel:'noreferrer noopener'}
const lots=n=>fmt(n,0)+(n>1?' lots':' lot')
const count=n=>fmt(n,0)+(n>1?' articles':' article')
const date=d=>shortDate(d+'T12:00:00Z')
const shopLink=(o,text)=><a className="sr-link" {...outside} href={o.url}>{text||supplier(o.url)}<ArrowUpRight size={14}/></a>

function Offer({x,o,setPack}){
  const k=x.key,selected=x.offer===o&&x.price===o.price&&!o.market?.out
  const estimate=requirement({...o,stock:x.stock,rate:o.price/o.count},x.required)
  return <div className="sr-offer">
    <div>{shopLink(o,o.name)}
      <small>{supplier(o.url)} · {money(o.price)} pour {packLabel(k,o.count)} · {rateLabel(k,o.price/o.count)}</small>
      {!!estimate.packs&&<small>Pour couvrir le besoin, {lots(estimate.packs)} à {money(estimate.buy)} au total</small>}
      {o.note&&<small className="sr-warning">{o.note}</small>}
    </div>
    <button disabled={o.market?.out||!!o.brushes} aria-pressed={selected} onClick={()=>setPack(k,{count:o.count,price:o.price,ref:o.ref})}>
      {o.market?.out?'En rupture':o.brushes?'Panier combiné':selected?'Retenu':'Choisir'}</button>
  </div>
}

function EditSupply({x,plan,catalog,setKit,setPack,change}){
  const k=x.key,t=plan.kit,linked=plan.products.filter(p=>p.attachment?.key===k)
  return <div className="fu-edit">
    <div>
      <h4>Prix et quantité</h4>
      <div className="sr-fields sr-pair">
        <Field label="Prix du lot" value={x.price} unit="€" onChange={price=>setPack(k,{price})}/>
        <Field label={sizeLabel(k)} value={x.count} min={1} integer onChange={count=>setPack(k,{count})}/>
        {x.tool&&<Field label="Quantité souhaitée" value={x.target||0} integer onChange={target=>setPack(k,{target})}/>}
        {linked.map(p=><AttachmentDose key={p.key} product={p} includeName change={v=>change(p.key,v)}/>)}
        {k==='paint'&&<>
          <Field label="Volume par pot" value={t.dose} unit="ml" min={.1} max={3} onChange={dose=>setKit({dose})}/>
          <Field label="Surplus à prévoir" value={t.extra} unit="%" max={100} onChange={extra=>setKit({extra})}/>
        </>}
        {k==='filler'&&<Field label="Par panier" value={t.grass} unit="g" max={250} onChange={grass=>setKit({grass})}/>}
        {k==='filler'&&catalog.offers.gift&&<Field label="Par coffret" value={t.crinkle} unit="g" max={250} onChange={crinkle=>setKit({crinkle})}/>}
        {k==='ribbon'&&<Field label="Par coffret" value={t.ribbon} unit="cm" max={1000} onChange={ribbon=>setKit({ribbon})}/>}
      </div>
      {linked.length>0&&<small>Quantité estimée par article vendu, à ajuster après essai. Un zéro exclut cette fourniture du modèle.</small>}
      <p>{hints[k]}</p>
      {x.tool&&<p>Le budget ne comprend que la quantité souhaitée qui te manque. Cet achat reste séparé des coûts de fabrication.</p>}
      {x.required>0&&<div className="fu-equation">
        <span>Besoin <b>{amount(k,x.required)}</b></span>
        <span>Manque <b>{amount(k,x.missing)}</b></span>
        <span>{x.tool?'Après achat':'Reste après production'} <b>{amount(k,x.tool?x.left+x.required:x.left)}</b></span>
      </div>}
    </div>
    <div>
      <h4>{x.offers.length===1?'Lien fournisseur':'Comparer les fournisseurs'}</h4>
      {x.offers.map(o=><Offer key={o.ref||o.url+o.count} {...{o,x,setPack}}/>)}
      {k==='sealed'&&<>
        <small>Prix par palette selon le nombre acheté. Choisis le palier correspondant à ta commande.</small>
        <div className="sr-chips">{catalog.easter.tiers.map(tier=><button key={tier.min} aria-pressed={x.tier?.min===tier.min}
          onClick={()=>setPack(k,{price:tier.price,count:1})}>{tier.min} et + · {money(tier.price)}</button>)}</div>
      </>}
    </div>
  </div>
}

function Line({x,expanded,onExpand,...props}){
  const k=x.key,Icon=icons[k],title=titles[k]
  const set=v=>props.setPack(k,v)
  const unit=unitFor(k),toggle=()=>set({target:x.target?0:tools[k]})
  return <article className={'fu-line'+(expanded?' fu-active':'')} aria-label={title} data-supply={k}>
    <div className="fu-grid">
      <div className="fu-product">
        <i><Icon size={21}/></i>
        <div><button className="fu-name" onClick={onExpand} aria-expanded={expanded}>{title}</button>
          <small>{x.offer?.name||'Tarif personnel'}</small>
          {x.offer?shopLink(x.offer):<button className="sr-link" onClick={onExpand}>Voir les références</button>}
        </div>
      </div>
      <div className="fu-price"><small className="fu-mobile">Lot</small><b>{money(x.price)}</b><small>{packLabel(k,x.count)}</small></div>
      <div className="fu-unit"><small className="fu-mobile">Prix unitaire</small><b>{rateLabel(k,x.rate)}</b>
        {k==='paint'&&<small>{money(x.rate*paintDose(props.plan.kit))} / kit</small>}
        {k==='pots'&&<small>{money(x.rate*6)} / kit</small>}
        {k==='pipettes'&&<small>Pour 6 couleurs</small>}
      </div>
      <div className="fu-stock"><Field label={k==='paint'?'Réserve / teinte':'En réserve'} integer={!unit} value={x.stock} unit={unit} max={100000} onChange={stock=>set({stock})}/></div>
      <div className="fu-want">
        <small className="fu-mobile">{x.tool?'À prévoir':'Besoin'}</small>
        {x.tool?<button className="fu-add" aria-pressed={!!x.target} aria-label={'Prévoir '+title} onClick={toggle}>
          {x.target?<><Check size={14}/>{x.target} prévue{x.target>1?'s':''}</>:<><Plus size={14}/>Prévoir</>}
        </button>:x.required?<><b>{amount(k,x.required)}</b><small>{money(x.cost)} utilisés</small></>:<small>—</small>}
      </div>
      <div className="fu-buy">
        <small className="fu-mobile">À acheter</small>
        {x.packs?<><b>{money(x.buy)}</b><small>{lots(x.packs)}</small></>:x.required?<span className="sr-tag sr-good"><Check size={14}/>En stock</span>:<small>—</small>}
      </div>
      <div className="fu-controls">
        <button className="fu-more" aria-label={(expanded?'Fermer':'Modifier')+' · '+title} aria-expanded={expanded}
          onClick={onExpand}><SlidersHorizontal size={15}/>{expanded?'Fermer':x.offers.length>1?x.offers.length+' offres':'Modifier'}<ChevronDown size={14}/></button>
        {x.cheaper&&!expanded&&<button className="fu-less" onClick={onExpand} title="Comparer le prix des lots hors port">
          Dès {money(x.cheaper.buy)}
        </button>}
      </div>
    </div>
    {x.warn&&<small className="sr-warning fu-warn">{x.warn}</small>}
    {!!x.packs&&x.offer?.note&&!expanded&&<small className="fu-warn">{x.offer.note}</small>}
    {expanded&&<EditSupply {...{x,...props}}/>}
  </article>
}

function ShoppingList({report,title,catalog}){
  function download(){
    const a=document.createElement('a')
    a.href=URL.createObjectURL(new Blob([orderText(report,title,date(catalog.asOf))],{type:'text/plain;charset=utf-8'}))
    a.download='Strate-3D-fournitures.txt'
    a.click()
    setTimeout(()=>URL.revokeObjectURL(a.href),1000)
  }
  return <section className="fu-list sr-panel" aria-label="Liste par fournisseur">
    <div className="sr-between"><h3>Liste par fournisseur</h3>
      <button className="btn" disabled={!report.orders.length} onClick={download}><Download size={15}/>Télécharger la liste</button>
    </div>
    {!report.orders.length&&<p>Aucun lot à acheter avec cette sélection. Ajoute des articles à ton plan ou essaie un modèle.</p>}
    {!!report.orders.length&&<>
      <p>{title}. Prix hors livraison, minimums de commande, filament et forfaits. Les stocks ne sont pas débités.</p>
      <div className="fu-shops">{byShop(report.orders).map(g=><div key={g.shop}>
        <div className="sr-between"><b>{g.shop}</b><b>{money(g.total)}</b></div>
        {g.items.map(x=><div key={x.key} className="fu-item">
          <div>{x.offer?shopLink(x.offer,titles[x.key]):titles[x.key]}<small>{x.packs} × {packLabel(x.key,x.count)} à {money(x.price)}</small></div>
          <b>{money(x.buy)}</b>
        </div>)}
        {[...g.notes].map(text=><small className="sr-warning" key={text}>{text}</small>)}
      </div>)}</div>
    </>}
  </section>
}

function Sample({scenario,pickScenario,quantity,setQuantity,plan,catalog,totals,busy}){
  const one=plan.products.find(p=>scenario==='p-'+p.key)
  return <div className="fu-select">
    <label><span>Calculer pour</span>
      <span className="fu-menu"><select value={scenario} onChange={e=>pickScenario(e.target.value)}>
        <option value="plan">Mon plan · {busy?'…':count(totals.n)}</option>
        <optgroup label="Simuler un modèle">{plan.products.map(p=><option key={p.key} value={'p-'+p.key}>{p.name}</option>)}</optgroup>
        {catalog.mixes.length>0&&<optgroup label="Simuler un plateau mixte">{catalog.mixes.map(m=><option key={m.key} value={'m-'+m.key}>{m.name}</option>)}</optgroup>}
      </select><ChevronDown size={16}/></span>
    </label>
    {one&&<div className="fu-quantity">
      <Field label="Quantité" min={1} max={maxUnits} integer value={quantity} onChange={setQuantity}/>
      <button className="sr-link" onClick={()=>setQuantity(one.qty)}>1 plateau · {one.qty}</button>
    </div>}
  </div>
}

function PaintMode({plan,setKit}){
  const t=plan.kit,a=plan.packing,bulk=t.mode==='bulk'
  const used=paintDose(t)*a.paint.rate+6*a.pots.rate,ready=a.sealed.rate
  return <div className="fu-mode">
    <div><b>Peinture par kit</b><small>Six couleurs, hors pinceau et temps de préparation.</small></div>
    <div className="sr-chips" aria-label="Peinture des kits">
      <button aria-pressed={!bulk} onClick={()=>setKit({mode:'sealed'})}>Palette prête · {money(ready)}</button>
      <button aria-pressed={bulk} onClick={()=>setKit({mode:'bulk'})}>Bidons et 6 pots · {money(used)}</button>
    </div>
    <small>{bulk?'Prévoir '+fmt(paintDose(t),4)+' ml par teinte, surplus compris. Le plan ajoute '+money(t.minutes*plan.settings.labour/60)+' de remplissage par kit.':'Les pots sont déjà inclus dans la palette.'} Le choix s’applique aux deux kits.</small>
  </div>
}

export default function Supplies({plan,catalog,active,totals,busy,failure,setPack,setKit,change}){
  const [page,go]=useState(()=>supplyPage(location.search))
  const [usedBasket,openBasket]=useState(page==='basket')
  const [filter,choose]=useState('all'),[query,search]=useState(''),[expanded,expand]=useState(null),[editing,focus]=useState(null)
  const [scenario,pickScenario]=useState('plan'),[quantity,setQuantity]=useState(1),[list,show]=useState(false)
  const one=plan.products.find(p=>scenario==='p-'+p.key)
  const mix=catalog.mixes.find(m=>scenario==='m-'+m.key)
  const preview=one?batch(plan,one,quantity):mix?mixedBatch(plan,mix):null
  const calc=preview||totals
  const summary=one?[{p:one,n:quantity}]:mix?Object.entries(mix.items).map(([id,n])=>({p:plan.products.find(p=>p.key===id),n})):
    active.map(({p,chosen})=>({p,n:chosen.n}))
  const title=summary.map(({p,n})=>p.name+' × '+n).join(' · ')||'Aucune fabrication prévue'
  const report=supplies(catalog,plan,calc.supply)
  const loading=!preview&&busy
  const categoriesHere=categories.filter(g=>report.lines.some(x=>x.group===g.id))
  const filters=[['all','Tout'],...categoriesHere.map(g=>[g.id,g.label]),['needed','À acheter · '+report.orders.length]]
  const visible=report.lines.filter(x=>(filter==='all'||filter===x.group||filter==='needed'&&(x.packs||editing===x.key))
    &&terms(query).split(' ').every(s=>x.search.includes(s)))
  const breakdown=preview?preview.rolls:totals.stock?.rolls
  const manual=summary.filter(({p})=>p.attachment?.manual)
  const notice=report.orders.some(x=>x.offer?.note||x.warn)
  function visit(next){
    const url=new URL(location.href)
    if(next==='basket'){
      openBasket(true)
      url.searchParams.set('panier','atelier')
    }else url.searchParams.delete('panier')
    if(next==='plan')url.searchParams.set('vue','plan')
    else url.searchParams.delete('vue')
    history.replaceState(history.state,'',url)
    go(next)
  }
  function advanced(id){
    choose('all');search('');expand(id);visit('plan')
    requestAnimationFrame(()=>document.querySelector('.fu [data-supply="'+id+'"]')?.scrollIntoView({block:'center'}))
  }
  return <div className="fu" onFocus={e=>focus(e.target.closest('[data-supply]')?.dataset.supply||null)}
    onBlur={e=>{if(!e.relatedTarget?.closest('[data-supply]'))focus(null)}}>
    <SupplyTabs page={page} visit={visit} hasBasket={!!catalog.baskets}/>
    {catalog.baskets&&usedBasket&&<div hidden={page!=='basket'}>
      <BasketComparison data={catalog.baskets}/>
      {catalog.offers.gift&&<p>Le panier atelier couvre les fournitures courantes. Pour le coffret à fenêtre, le ruban et le carton extérieur, sélectionne un coffret dans « Besoins du plan ».</p>}
    </div>}
    {page==='stock'&&<Inventory catalog={catalog} lines={supplies(catalog,plan,totals.supply).lines} {...{setPack,visit,advanced}}/>}
    {page==='plan'&&<>
    <div className="fu-head">
      <div className="sr-chips" aria-label="Familles de fournitures">{filters.map(([id,label])=>
        <button key={id} aria-pressed={filter===id} onClick={()=>{choose(id);search('')}}>{label}</button>)}</div>
      <label className="fu-search"><Search size={16}/><input aria-label="Rechercher une fourniture" type="search" placeholder="Nom, marque, fournisseur…" value={query} onChange={e=>search(e.target.value)}/></label>
    </div>
    <section className="fu-summary" aria-label="Budget des fournitures">
      <div className="fu-report">
        <Sample {...{scenario,pickScenario,quantity,setQuantity,plan,catalog,totals,busy}}/>
        <div><small>Part utilisée</small><strong>{loading?'…':money(report.used)}</strong></div>
        <div><small>Lots à acheter</small><strong>{loading?'…':money(report.consumables)}</strong></div>
        <div><small>Outillage choisi</small><strong>{money(report.hardware)}</strong></div>
        <div className="fu-total"><small>Budget hors port</small><strong>{loading?'…':money(report.total)}</strong></div>
        <button className="btn primary" aria-expanded={list} disabled={loading} onClick={()=>show(!list)}>{list?<X size={16}/>:<ClipboardList size={16}/>}{list?'Fermer':'Liste d’achats'}</button>
      </div>
      <div className="fu-usage">
        <div>{summary.length>0&&<div className="fu-faces">{summary.slice(0,4).map(({p})=><img alt="" key={p.key} src={'/api/series?asset='+p.img}/>)}</div>}
          <span>{loading?'Calcul des besoins…':title}</span>
          {preview&&<button className="sr-link" onClick={()=>pickScenario('plan')}>Revenir au plan</button>}
        </div>
        <a className="sr-link" href="#series"><Factory size={16}/>À produire en série <ArrowUpRight size={14}/></a>
      </div>
      {preview&&<small>Simulation hors plan. La quantité est temporaire. Les tarifs, les réserves et le mode de peinture restent communs à l’atelier.</small>}
      {failure&&!preview&&<small role="alert" className="sr-warning">Les quantités automatiques sont indisponibles. Seules les quantités manuelles sont prises en compte.</small>}
      {manual.length>0&&<small className="sr-warning">Forfait personnalisé gardé pour {manual.map(({p})=>p.name).join(', ')}. Le besoin en colle ou adhésif correspondant est exclu des lots.</small>}
      {notice&&<small className="sr-warning">Certaines offres ont des conditions à vérifier dans la liste d’achats.</small>}
    </section>
    {list&&!loading&&<ShoppingList {...{report,title,catalog}}/>}
    <div className="fu-info">
      <span>{report.lines.length} références · catalogue du {date(catalog.asOf)}. Dates des tarifs dans le stock virtuel. Réserves à renseigner, zéro par défaut. Hors filament, forfaits et minimums de commande.</span>
      <a className="sr-link" href="#stock">Filaments <ArrowUpRight size={14}/></a>
    </div>
    {!visible.length&&<div className="sr-panel">
      <p>{!query&&filter==='needed'?'Aucun achat nécessaire pour cette sélection.':'Aucune fourniture ne correspond à la recherche.'}</p>
      <button className="sr-link" onClick={()=>{search('');choose('all')}}>Tout afficher</button>
    </div>}
    {categoriesHere.map(g=>{
      const group=visible.filter(x=>x.group===g.id)
      if(!group.length)return null
      return <section className="fu-group" key={g.id} aria-label={g.label}>
        <div className="fu-grid fu-labels">
          <h3>{g.label}</h3>
          <span>Prix du lot</span><span>Prix unitaire</span><span>En réserve</span><span>{g.id==='tools'?'À prévoir':'Besoin'}</span><span>À acheter</span><span>Réglages</span>
        </div>
        {g.id==='paint'&&plan.kit&&<PaintMode {...{plan,setKit}}/>}
        {g.id==='tools'&&<p className="fu-rule">Coche « Prévoir » pour ajouter un outil au budget. Indique les quantités que tu possèdes déjà. Les outils ne sont jamais facturés à chaque pièce.</p>}
        {group.map(x=><Line key={x.key} {...{x,plan,catalog,setKit,setPack,change}} expanded={expanded===x.key} onExpand={()=>expand(expanded===x.key?null:x.key)}/>)}
      </section>
    })}
    <div className="fu-end">
      <ShoppingBasket size={20}/><div>
        <b>Les prix sont partagés avec les séries.</b>
        <p>Les besoins sont regroupés avant de calculer les lots, réserve déduite. La part utilisée inclut les boîtes des kits. Le budget ne comprend que les lots manquants et l’outillage choisi, sans commande ni retrait de stock.</p>
        {!!breakdown?.length&&<p>PLA du calcul · {breakdown.map(r=>weight(r.grams)+' de '+r.name+' à '+money(r.kg)+'/kg'+(r.indicative?' (indicatif)':'')).join(' · ')}.</p>}
      </div>
      <button className="sr-link" onClick={()=>window.scrollTo(0,0)}>Retour en haut ↑</button>
    </div>
    </>}
  </div>
}
