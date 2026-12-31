"use client";
import React, { useEffect, useMemo, useState } from "react";
import {readArchiveRows} from "./gallery.js";
import { Box, ChartNoAxesColumn, Check, ChevronDown, ChevronUp, ChevronsUpDown, CirclePlay, Download, Ellipsis, Filter, Image as ImageIcon, Import, Package, Pencil, Plus, Printer, RefreshCw, Search, Settings2, Trash2, X } from "lucide-react";
import { unit, fileUrl, storeFile, baseName } from "./data.js";
import { parisDate } from "./metrics.js";
import { debits, amendJobStock } from "./journalStock.js";
import { priceJournalRows } from "./stockPrices.js";
import { columns, initialSort, nextSort, sortJournal } from "./journalSort.js";
import { makeBook, printKey, tags } from "./pieceBook.js";
import { PieceActions, TagFilter } from "./PieceTools.jsx";
import { attempts, clock, csvHeader, figure, isDone, journalEditEntry, journalSlots, labels, mergeRows, origins, parseCSV, plannedGrams, platePNG, summary } from "./journal.js";
import "./journal.css";
import {reconcile} from "./reconcile.js";

const price = n => n == null ? "—" : n.toLocaleString("fr-FR", {
  style: "currency", currency: "EUR", maximumFractionDigits: n > 0 && n < 0.01 ? 5 : 2
});
const date = d => d.split("-").reverse().join("/");
const normalize = s => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const quantity = (n,label) => n + " " + label + (n === 1 ? "" : "s");
const count = n => quantity(n,"tâche");
const durationNames = { measured:"Mesurée", displayed:"Affichée", observed:"Observée par l’agent" };
const fields = { query: "", status: "", from: "", to: "", machine: "", origin: "", movies:false };
const clipLength=t=>t.durationMs?(t.durationMs<1000?" · < 1 s":" · "+Math.round(t.durationMs/1000)+" s"):"";

function Tile({ name, value, children }) {
  return <section><span>{name}</span><strong>{value}</strong><small>{children}</small></section>;
}

function Totals({ rows, settings }) {
  const t = summary(rows, settings);
  const successes = summary(t.jobs.filter(r => r.status === "success"), settings);
  const cancelled = summary(t.jobs.filter(r => r.status === "cancelled"), settings);
  const total = t.jobs.length;
  const partial = t.complete.count !== total || !total;
  const planned = t.jobs.filter(j=>!j.projectedMaterial && j.g==null && j.estimatedG!=null).length;
  const missing = total-t.grams.count-t.estimates.count-planned;
  const durations = [[t.measured.count, "mesurée"], [t.rounded.count, "affichée"], [t.observed.count, "observée"]];
  const retained = durations.filter(([n]) => n);
  return <>
    <div className="jr-kpis" aria-live="polite">
      <Tile name="Tâches terminées" value={total}>{quantity(t.success,"réussite")} · {quantity(t.cancelled,"annulation")} · {quantity(t.failed,"échec")}</Tile>
      <Tile name={retained.length === 1 ? "Durées " + retained[0][1] + "s" : "Durées retenues"} value={clock(t.elapsed.total)}>
        {[...retained, [total - t.elapsed.count, "inconnue"]].map(([n,label]) => quantity(n,label)).join(" · ")}
      </Tile>
      <Tile name={t.estimates.count && !t.grams.count ? "Filament estimé" : "Filament renseigné"}
        value={unit(t.estimates.count ? t.estimates.total + (t.grams.total ?? 0) : t.grams.total, "g")}>
        {[t.grams.count && quantity(t.grams.count,"mesure"), t.estimates.count && quantity(t.estimates.count,"estimation"), planned && (planned+" hors cumul"), missing && (missing+" sans poids")].filter(Boolean).join(" · ") || "Aucun poids retenu"}
      </Tile>
      <Tile name={partial ? "Sous-total partiel" : "Coût calculé ou estimé"} value={price(t.subtotal.total)}>
        {t.complete.count} sur {count(total)} avec matière et électricité
      </Tile>
    </div>
    <div className="jr-ledger">
      <span>Réussites <b>{clock(successes.elapsed.total)}</b></span>
      <span>Annulations <b>{clock(cancelled.elapsed.total)}</b></span>
      <span>Électricité <b>{price(t.electricity.total)}</b></span>
      <span>Énergie estimée <b>{unit(t.projected.total, "kWh", 4)}</b></span>
      <span>Énergie mesurée <b>{unit(t.energy.total, "kWh", 4)}</b></span>
      <span>Matière <b>{price(t.material.total)}</b></span>
    </div>
    {(t.strong.count > 0 || t.uncertain.count > 0) && <div className="jr-breakdown">
      {t.strong.count>0 && <span>Confiance forte · <b>{unit(t.strong.total,"g")}</b> sur {count(t.strong.count)}</span>}
      {t.uncertain.count>0 && <span className="jr-warn">À confirmer · <b>{unit(t.uncertain.total,"g")}</b> sur {count(t.uncertain.count)}</span>}
    </div>}
    <p className="jr-note">Tâches terminées, annulations comprises · Durées affichées arrondies · Prix des bobines ou {price(settings.kg)}/kg par défaut · {price(settings.kwh)}/kWh · {settings.watts} W · <a href="#profit">Coûts avec amortissement</a></p>
    {planned>0 && <p className="jr-note">Les poids prévus pour les plateaux annulés ou incomplets restent visibles. Seule une consommation mesurée peut être comptée pour ces arrêts.</p>}
    {(t.observed.count > 0 || t.partialCount > 0) && <p className="jr-note">
      {t.observed.count > 0 && <>L’agent a observé {clock(t.observed.total)} sur {count(t.observed.count)}, pauses comprises. </>}
      {t.partialCount > 0 && <>Durée inconnue pour {count(t.partialCount)} suivie{t.partialCount > 1 ? "s" : ""} en partie. Ces intervalles sont exclus du calcul électrique.</>}
    </p>}
  </>;
}

const slot = s => s?.toLowerCase()==="ext" ? "Externe" : s;
function Parts({row}) {
  if(!row.studioParts?.length)return null;
  return <div className="jr-parts">{row.studioParts.map(([material,g,s],i)=>
    <span key={i}>{slot(s)} · {material} · {unit(g,"g")}</span>)}</div>;
}

export function PlatePreview({row,image,video=false}){
  const [movie,showMovie]=useState(!!row.timelapse&&(video||!image));
  const [error,setError]=useState(false);
  const clip=row.timelapse;
  return <div className="jr-dialog">
    <h2>{row.title}</h2>
    <p className="jr-note">{date(row.date)} · {row.time} · Plateau {row.plate || "—"} · {labels[row.status]}</p>
    {clip&&<div className="jr-media">
      {image&&<button className="btn" aria-pressed={!movie} onClick={()=>showMovie(false)}><ImageIcon size={16}/>Aperçu</button>}
      <button className="btn" aria-pressed={movie} onClick={()=>showMovie(true)}><CirclePlay size={16}/>Timelapse{clipLength(clip)}</button>
      <a className="jr-link" href={fileUrl(clip)} download={"timelapse-"+row.date+"-"+(row.time||"").replace(":","")+".mp4"}><Download size={16}/>MP4</a>
    </div>}
    {movie?<><video className="jr-video" controls playsInline muted preload="none" aria-label={"Timelapse de "+row.title}
      poster={image?fileUrl(image):undefined} src={fileUrl(clip)} onError={()=>setError(true)}/>
      {error&&<p role="alert">Lecture indisponible. Tu peux télécharger le MP4.</p>}</>:
      <div className="jr-zoom"><img src={fileUrl(image)} alt={"Aperçu de "+row.title}/></div>}
    {row.estimatedG!=null && <b>Plateau complet · {unit(row.estimatedG,"g")} prévus</b>}
    <Parts row={row}/>
    {row.status!=="success" && row.estimatedG!=null && <p className="jr-note">La prévision du plateau complet reste hors du bilan de consommation.</p>}
  </div>
}

function Attempt({ row, db, editJournal, record, openModel, previewPlate, showQty, book, save, notify }) {
  const r = figure(row, db.settings);
  const model = db.models.find(m => m.id === r.modelId);
  const version = model?.versions.find(v=>v.id===(r.versionId||model.main));
  const image = r.preview || version?.cover || model?.cover || model?.photos?.[0];
  const done = isDone(r);
  const items = done && r.status === "success" ? book.forPrint(printKey(row)) : [];
  const status = r.pending ? "À vérifier" : labels[r.status];
  const edit = () => r.origin === "catalog" ? record(r.modelId, r.versionId, r.id) : editJournal(row);
  return <div role="row" className="jr-row">
    <div role="cell" className="jr-date"><b>{r.undated?"Date inconnue":date(r.date)}</b><small>{r.undated?"Saisi le "+date(r.date):r.time || "Heure inconnue"}</small></div>
    <div role="cell" className="jr-object">
      {image && <button className="jr-thumb" aria-label={"Agrandir l’aperçu de "+r.title} onClick={()=>previewPlate(r,image)}>
        <img src={fileUrl(image)} loading="lazy" alt="" width="76" height="76"/></button>}
      <div className="jr-caption">
      <button onClick={edit}>{r.title}</button>
      {items.length > 0 && <PieceActions db={db} save={save} notify={notify} book={book} items={items}/>}
      {r.timelapse&&<button className="jr-link jr-watch" aria-label={"Voir le timelapse de "+r.title} onClick={()=>previewPlate(r,image,true)}>
        <CirclePlay size={16} aria-hidden="true"/>Timelapse{clipLength(r.timelapse)}</button>}
      <small>{r.id.startsWith("bambu:")||r.bambuHistory?"Historique Bambu":origins[r.origin]} · {r.machine ? "Repère " + r.machine : "Machine non précisée"} · Plateau {r.plate || "—"}</small>
      {model && <button className="jr-link" onClick={() => openModel(model.id,"Historique")}>{model.name}</button>}
      {r.makerworld && <a className="jr-link" href={r.makerworld} rel="noreferrer" target="_blank">Voir sur MakerWorld</a>}
      {r.studioParts?.length ? <Parts row={r}/> : r.material && <small>{r.material}</small>}
      {r.note && !(r.confidence === "medium" && r.note === "Estimation de tranchage à confirmer") && <small>{r.note}</small>}
    </div></div>
    <div role="cell" className="jr-status"><b data-state={r.pending ? "unknown" : r.status}>{status}</b>
      {r.pending && <small>{labels[r.status]} au relevé</small>}
      {r.stockStatus==="debited" && <small>Stock déduit</small>}
      {r.stockStatus==="review" && r.status==="success" && <button className="jr-link jr-warn" onClick={edit}>Stock à vérifier</button>}
      {r.suggested && <small>Relevé · {labels[r.suggested]} à confirmer</small>}
      {!r.suggested && !r.pending && r.status === "printing" && <small>Au dernier relevé</small>}
      {r.qty != null && <small className="jr-inline-qty">{r.qty} pièce{r.qty > 1 ? "s" : ""}</small>}
    </div>
    {showQty && <div role="cell" className="jr-qty"><b>{r.qty ?? "—"}</b></div>}
    <div role="cell" className="jr-duration"><b>{clock(done ? r.elapsed : r.estimatedS ?? r.plannedS)}</b>
      <small>{durationNames[r.durationKind] || (!done && (r.estimatedS != null || r.plannedS != null) ? "Prévue" : "Durée inconnue")}</small>
      {r.display && <small>Source · {r.display}</small>}
      {r.plannedDisplay && <small>Prévision affichée · {r.plannedDisplay}</small>}
      {done && r.estimatedS != null && <small>Prévue · {clock(r.estimatedS)}</small>}
      {r.autoSeq != null && r.observedS>0 && r.durationKind !== "observed" && <small>{r.partial ? "Relevé partiel" : "Observation"} · {clock(r.observedS)} · hors cumul</small>}
      {r.observed!=null && <small>{unit(r.observed, "min")} observées{r.partial ? " en partie" : ""}</small>}
    </div>
    <div role="cell" className="jr-grams"><b>{unit(r.g ?? r.estimatedG,"g")}</b>
      <small>{r.g != null ? "Mesuré" : r.estimatedG == null ? "Poids inconnu" : r.forecastOnly || !r.projectedMaterial ? "Prévu · hors bilan" : "Estimé"}</small>
      {r.projectedMaterial && r.confidence && <small className={r.confidence==="medium"?"jr-warn":""}>{r.confidence==="medium"?"À confirmer":r.studioParts && r.origin==="studio"?"Bambu Studio":"Confiance forte"}</small>}
      {r.g != null && r.estimatedG != null && <small>Estimé · {unit(r.estimatedG,"g")}</small>}
    </div>
    <div role="cell" className="jr-cost"><b>{done ? price(r.cost) : price(r.forecastCost)}</b>
      <small>{!done ? r.forecastCost!=null?"Prévu · hors bilan":"Hors bilan" : r.subtotal == null ? "Coût inconnu" : r.cost == null ? "Partiel" : r.costEstimated ? "Estimé" : "Calculé"}</small>
      {done && r.energyCost != null && <small>Élec. {r.estimatedKwh != null ? "≈ " : ""}{price(r.energyCost)}</small>}
      {done && r.filamentCost != null && <small>{r.filamentSource==="stock"?"Bobines":"Matière"} {price(r.filamentCost)}</small>}
    </div>
    <div role="cell" className="jr-edit"><button className="icon" aria-label={"Modifier " + r.title} onClick={edit}><Pencil size={17}/></button></div>
  </div>;
}

// Le collecteur reste monté, même lorsque son panneau est fermé.
export function JournalSyncPanel({page,children}) {
  const journal = page === "journal";
  return <div id="jr-sync-panel" className="jr-sync-panel" popover={journal ? "auto" : undefined}
    role={journal ? "dialog" : undefined} aria-labelledby={journal ? "jr-sync-title" : undefined}>
    {journal && <div className="jr-panel-title">
      <h2 id="jr-sync-title">Synchronisation</h2>
      <button className="icon" type="button" aria-label="Fermer la synchronisation" popoverTarget="jr-sync-panel" popoverTargetAction="hide"><X size={18}/></button>
    </div>}
    {children}
  </div>;
}

const pieceColumns = [["date","Date"],["title","Pièce"],["tag","Tag"]];
const byName = new Intl.Collator("fr", {numeric:true, sensitivity:"base"});
const followingSort = (sort,key) => key === "tag" && sort.key !== key
  ? {key,direction:"ascending"} : nextSort(sort,key);
const tagged = (item,tag) => !tag || (tag === "none" ? !item.tag : item.tag === tag);

function piecesForDisplay(items,tag,query,order) {
  const search = normalize(query.trim());
  const visible = items.filter(item => tagged(item,tag) && (!search ||
    normalize(item.title).includes(search) || item.members.some(({row,index}) =>
      normalize([row.title,row.material,row.machine,row.plate && "plateau "+row.plate,
        index != null && "pièce "+(index+1)].filter(Boolean).join(" ")).includes(search))));
  const sign = order.direction === "ascending" ? 1 : -1;
  const compare = (a,b,dir) => !a || !b ? Number(!a)-Number(!b) : dir * byName.compare(a,b);
  const sortValue = item => order.key === "tag" ? tags[item.tag] : item[order.key];
  return visible.sort((a,b) => {
    const dates = order.key === "date" ? sign : -1;
    return (order.key !== "date" && compare(sortValue(a),sortValue(b),sign)) ||
      compare(a.row.undated ? null : a.row.date,b.row.undated ? null : b.row.date,dates) ||
      compare(a.row.time,b.row.time,dates) || byName.compare(a.title,b.title);
  });
}

function PieceSources({item}) {
  // Un assemblage peut réunir plusieurs objets d'un même plateau.
  const prints = new Map();
  for (const {row,index} of item.members) {
    const key = printKey(row);
    if (!prints.has(key)) prints.set(key,{row,numbers:[]});
    if (index != null) prints.get(key).numbers.push(index+1);
  }
  const describe = ({row,numbers}) => [
    (prints.size > 1 || item.title !== row.title) && row.title,
    row.origin==="archive"?"Archive hors journal":row.plate && "Plateau "+row.plate,
    numbers.length > 0 && (numbers.length > 1 ? "Pièces " : "Pièce ")+numbers.sort((a,b)=>a-b).join(", "),
    prints.size > 1 && !row.undated && date(row.date)
  ].filter(Boolean).join(" · ") || "Plateau entier";
  if (prints.size === 1) return <small>{describe(prints.values().next().value)}</small>;
  return <details className="jr-sources">
    <summary>{prints.size} impressions</summary>
    <ul>{[...prints].map(([key,source]) => <li key={key}>{describe(source)}</li>)}</ul>
  </details>;
}

function PieceRow({item,db,book,save,notify,previewPlate}) {
  const {row,image} = item;
  return <div role="row" className="jr-row">
    <div role="cell" className="jr-date">
      <b>{row.undated ? "Date inconnue" : date(row.date)}</b>
      {!row.undated && row.time && <small>{row.time}</small>}
    </div>
    <div role="cell" className="jr-object">
      {image ? <button type="button" className="jr-thumb" aria-label={"Agrandir l’aperçu de "+item.title}
        onClick={()=>previewPlate(row,image)}>
        <img src={fileUrl(image)} loading="lazy" alt="" width="76" height="76"/>
      </button> : <span className="jr-thumb" aria-hidden="true"><Package size={23}/></span>}
      <div className="jr-caption">
        <strong>{item.title}</strong>
        <PieceSources item={item}/>
      </div>
    </div>
    <div role="cell" className="jr-piece-actions">
      <PieceActions db={db} save={save} notify={notify} book={book} items={[item]}/>
    </div>
  </div>;
}

function SortHeaders({headings,sort,change,pieces}) {
  return <div role="row" className="jr-row jr-header">
    {headings.map(([key,label]) => {
      const active = sort.key === key;
      const Icon = !active ? ChevronsUpDown : sort.direction === "ascending" ? ChevronUp : ChevronDown;
      return <div key={key} role="columnheader" aria-sort={active ? sort.direction : undefined}>
        <button type="button" onClick={()=>change(key)}
          title={"Trier par " + label.toLowerCase() + (followingSort(sort,key).direction === "ascending" ? " · ordre croissant" : " · ordre décroissant")}>
          {label}<Icon size={16} aria-hidden="true"/>
        </button>
      </div>;
    })}
    {!pieces && <div role="columnheader"><span className="jr-hidden">Modifier</span></div>}
  </div>;
}

export default function Journal({ db, save, notify, tag, setTag, importJournal, editJournal, settings, record, openModel, previewPlate }) {
  const [pieces,setPieces] = useState(false);
  const [archives,remember] = useState(null);
  const archiveId=db.galleryPack?.hash;
  useEffect(()=>{
    if(!pieces||!archiveId||archives?.id===archiveId)return;
    let live=true;
    readArchiveRows(db).then(rows=>{if(live)remember({id:archiveId,rows})})
      .catch(()=>{if(live)notify("Les pièces hors journal de l’archive sont indisponibles.")});
    return ()=>{live=false};
  },[pieces,archiveId]);
  const [pieceQuery,setPieceQuery] = useState("");
  const [pieceSort,setPieceSort] = useState(initialSort);
  const [filter, set] = useState(fields);
  const [sort,setSort] = useState(initialSort);
  const [panel,setPanel] = useState("");
  const [limit, setLimit] = useState(50);
  const all = useMemo(() => priceJournalRows(db,attempts(db)), [db]);
  const book = useMemo(()=>makeBook(db,archives&&archives.id===archiveId?
    all.concat(archives.rows.filter(a=>!all.some(r=>r.timelapse?.hash===a.id||r.date===a.date&&r.time===a.time))):all),[db,all,archives,archiveId]);
  const switchView = next => {setPieces(next); setPanel(""); setLimit(50)};
  const showQty = all.some(r=>r.qty != null);
  const headings = pieces ? pieceColumns : columns.filter(([key])=>key !== "qty" || showQty);
  const order = pieces ? pieceSort : sort.key === "qty" && !showQty ? initialSort : sort;
  const change = key => {(pieces ? setPieceSort : setSort)(followingSort(order,key)); setLimit(50)};
  const toggle = key => setPanel(panel === key ? "" : key);
  const machines = [...new Set(all.map(j => j.machine).filter(Boolean))].sort();
  const search = normalize(filter.query.trim());
  const filtered = pieces ? [] : all.filter(r =>
    (!tag || book.forPrint(printKey(r)).some(item=>tagged(item,tag))) &&
    (!filter.movies || r.timelapse) &&
    (!filter.status || (filter.status === "missing" ? r.g == null && r.estimatedG == null :
      filter.status === "review" ? r.stockStatus==="review" && r.status==="success" :
      filter.status === "uncertain" ? r.confidence === "medium" && figure(r,db.settings).projectedMaterial :
      (r.pending ? "unknown" : r.status) === filter.status)) &&
    (!filter.machine || filter.machine === r.machine) &&
    (!filter.origin || filter.origin === r.origin) &&
    (!(filter.from||filter.to)||!r.undated) && (!filter.from || r.date >= filter.from) && (!filter.to || r.date <= filter.to) &&
    (!search || normalize([r.title, r.machine, r.plate, r.note, r.material, ...(r.studioParts||[]).map(p=>slot(p[2])), origins[r.origin]].join(" ")).includes(search)));
  const rows = pieces ? piecesForDisplay(book.items,tag,pieceQuery,order) : sortJournal(filtered,order,db.settings);
  const input = k => ({ value: filter[k], onChange: e => { set({ ...filter, [k]: e.target.value }); setLimit(50); } });
  const activeFilters = [filter.from,filter.to,filter.machine,filter.origin,filter.status].filter(Boolean).length;
  const clips = all.filter(r=>r.timelapse).length;
  const attention = db.bambuIssue || db.x2dReview?.length > 0;
  const syncTitle = attention ? "Synchronisation à vérifier" : db.bambuRequest ? "Synchronisation en attente" : "Synchronisation Bambu et X2D";
  const direction = order.direction === "ascending" ? "croissant" : "décroissant";
  const DirectionIcon = order.direction === "ascending" ? ChevronUp : ChevronDown;
  return <div className="jr">
    <div className="jr-bar">
      <div className="jr-name"><h1>Journal</h1><span role="status">{pieces ? quantity(rows.length,"pièce") : count(rows.length)}</span></div>
      <div className="jr-view" role="group" aria-label="Vue du journal">
        <button type="button" aria-pressed={!pieces} onClick={()=>switchView(false)}><Printer size={16} aria-hidden="true"/>Impressions</button>
        <button type="button" aria-pressed={pieces} onClick={()=>switchView(true)}><Package size={16} aria-hidden="true"/>Pièces</button>
      </div>
      <a className="btn jr-tool" href="#galerie" aria-label="Galerie 3D" title="Galerie 3D"><Box size={17}/><span>Galerie 3D</span></a>
      <button className="btn jr-tool" type="button" aria-label={syncTitle} title={syncTitle} popoverTarget="jr-sync-panel" aria-haspopup="dialog">
        <RefreshCw size={16}/><span>Synchro</span>{(attention || db.bambuRequest) && <b aria-hidden="true">{attention ? "!" : "…"}</b>}
      </button>
      {!pieces && <button type="button" className="btn jr-tool" aria-controls="jr-summary" aria-expanded={panel==="summary"}
        onClick={()=>toggle("summary")} aria-label="Bilan" title="Bilan"><ChartNoAxesColumn size={17}/><span>Bilan</span></button>}
      <button type="button" className="btn jr-tool" aria-controls="jr-options" aria-expanded={panel==="options"}
        onClick={()=>toggle("options")} aria-label="Autres actions" title="Import, stock et tarifs"><Ellipsis size={18}/></button>
      <button type="button" className="btn primary jr-add" aria-label="Ajouter une tâche" title="Ajouter une tâche" onClick={() => editJournal()}><Plus size={17}/><span>Tâche</span></button>
    </div>
    <div id="jr-options" hidden={panel!=="options"} className="jr-options">
      <button type="button" className="btn" onClick={() => importJournal()}><Import size={17}/>Importer</button>
      <button type="button" className="btn" onClick={() => record()}><Plus size={17}/>Avec stock</button>
      <button type="button" className="btn" onClick={settings}><Settings2 size={17}/>Tarifs et consommation</button>
    </div>
    <div className="jr-tools" data-pieces={pieces}>
      <label className="jr-search"><Search size={17} aria-hidden="true"/>
        {pieces ? <input type="search" aria-label="Rechercher une pièce" placeholder="Pièce, impression, plateau…"
          value={pieceQuery} onChange={e=>{setPieceQuery(e.target.value); setLimit(50)}}/> :
          <input type="search" aria-label="Rechercher une tâche" placeholder="Titre, plateau, matière…" {...input("query")}/>}
      </label>
      <div className="jr-tag-filter"><TagFilter value={tag} onChange={value=>{setTag(value);setLimit(50)}}/></div>
      {!pieces && <button type="button" className="btn" onClick={()=>toggle("filters")} aria-expanded={panel==="filters"} aria-controls="jr-filters">
        <Filter size={16}/>Filtres{activeFilters > 0 && " ("+activeFilters+")"}
      </button>}
      {!pieces && clips > 0 && <button type="button" className="btn jr-clips" aria-label={"Timelapses ("+clips+")"} title="Afficher les tâches avec timelapse" aria-pressed={filter.movies}
        onClick={()=>{set({...filter,movies:!filter.movies});setLimit(50)}}><CirclePlay size={17}/><span>Timelapses ({clips})</span></button>}
      <div className="jr-mobile-sort">
        <select value={order.key} aria-label="Trier par" onChange={event=>change(event.target.value)}>
          {headings.map(([key,label])=><option key={key} value={key}>{label}</option>)}
        </select>
        <button type="button" className="icon" aria-label={"Ordre "+direction+" · inverser le tri"} title="Inverser le tri" onClick={()=>change(order.key)}><DirectionIcon size={18}/></button>
      </div>
    </div>
    {!pieces && <><div id="jr-filters" hidden={panel!=="filters"} className="jr-filters">
      <label>Statut ou poids<select {...input("status")}><option value="">Tous</option>{Object.entries(labels).map(([v,s]) => <option key={v} value={v}>{s}</option>)}<option value="missing">Poids inconnu</option><option value="uncertain">À confirmer</option><option value="review">Stock à vérifier</option></select></label>
      <label>Du<input type="date" {...input("from")}/></label>
      <label>Au<input type="date" {...input("to")}/></label>
      <label>Repère<select {...input("machine")}><option value="">Tous</option>{machines.map(s => <option key={s}>{s}</option>)}</select></label>
      <label>Origine<select {...input("origin")}><option value="">Toutes</option>{Object.entries(origins).map(([v,s]) => <option key={v} value={v}>{s}</option>)}</select></label>
      <button type="button" className="jr-link" onClick={() => {set(fields);setTag("");setSort(initialSort);setLimit(50)}}>Réinitialiser</button>
    </div>
    {filter.from && filter.to && filter.from > filter.to && <p role="alert">La fin de période précède le début.</p>}
    <div id="jr-summary" className="jr-summary" hidden={panel!=="summary"}>
      {panel==="summary" && <>
        <p>{rows.filter(j => j.status === "printing" && !j.pending).length} en cours · {rows.length - rows.filter(isDone).length} hors bilan</p>
        <Totals rows={filtered} settings={db.settings}/>
      </>}
    </div></>}
    <div className={pieces ? "jr-table jr-items" : "jr-table"} role="table" aria-label={pieces ? "Pièces" : "Impressions"} data-qty={!pieces && showQty}>
      <SortHeaders headings={headings} sort={order} change={change} pieces={pieces}/>
      {rows.slice(0,limit).map(r => pieces ?
        <PieceRow key={r.id} item={r} db={db} book={book} save={save} notify={notify} previewPlate={previewPlate}/> :
        <Attempt key={r.origin + r.id} row={r} db={db} editJournal={editJournal} record={record} openModel={openModel} previewPlate={previewPlate}
          showQty={showQty} book={book} save={save} notify={notify}/>)}
    </div>
    {!rows.length && <p className="jr-empty">{pieces ?
      (book.items.length ? "Aucune pièce pour ces filtres." : "Les pièces des impressions réussies apparaîtront ici.") :
      (all.length ? "Aucune tâche pour ces filtres." : "Ajoute une tâche ou importe ton historique CSV.")}</p>}
    {rows.length > limit && <button className="btn" onClick={() => setLimit(limit + 50)}>Afficher la suite</button>}
    {!pieces && <p className="jr-note">Les repères sont les libellés des machines dans les relevés. Les tarifs des impressions avec stock sont conservés. Le suivi local se règle dans <a href="#printer">Imprimante</a>. L’extension MakerWorld complète le journal avec les tâches de la X2D associée.</p>}
  </div>;
}

function Field({ name, label, form, set, ...props }) {
  return <label>{label}<input maxLength={400} {...props} value={form[name] ?? ""} onChange={e => set({ ...form, [name]: e.target.value })}/></label>;
}
function choice(form, set, key) {
  return { value: form[key] || "", onChange: e => set({ ...form, [key]: e.target.value }) };
}
const durationInput = { placeholder: "HH:MM:SS ou 1,5h" };
const number = { type: "number", min: 0, step: "any" };

const lineStyle = {display:"flex",flexWrap:"wrap",alignItems:"center",gap:".6rem"};
function FilamentForecast({form,set}) {
  const parts = form.studioParts || [];
  const total = plannedGrams(parts);
  const mismatch = total != null && form.estimatedG != null && form.estimatedG !== "" &&
    Number(String(form.estimatedG).replace(",",".")) !== total;
  const update = rows => set({...form,studioParts:rows.length ? rows : null});
  const change = (i,j,value) => update(parts.map((p,k)=>i===k ? p.map((v,l)=>j===l ? value : v) : p));
  return <section className="jr-slice" style={{display:"grid",gap:".75rem",minWidth:0}}>
    <div style={{...lineStyle,justifyContent:"space-between"}}>
      <strong>Filaments prévus</strong>
      {parts.length < journalSlots.length && <button type="button" className="btn small" onClick={()=>update([...parts,["","",""]])}>
        <Plus size={16}/>Ajouter un filament
      </button>}
    </div>
    {parts.map(([material,g,s],i)=>{
      const current = s.toLowerCase()==="ext" ? "Ext" : s;
      return <div key={i} style={{...lineStyle,alignItems:"flex-end"}}>
        <label style={{flex:"1 1 7rem"}}>Emplacement
          <select value={current} onChange={e=>change(i,2,e.target.value)}>
            <option value="">Choisir</option>
            {current && !journalSlots.includes(current) && <option value={current}>{current}</option>}
            {journalSlots.map(k=><option key={k} value={k}>{slot(k)}</option>)}
          </select>
        </label>
        <label style={{flex:"2 1 8rem"}}>Matière
          <input value={material} maxLength={64} placeholder="PLA, PETG…" onChange={e=>change(i,0,e.target.value)}/>
        </label>
        <label style={{flex:"1 1 6rem"}}>Prévu (g)
          <input inputMode="decimal" value={g} onChange={e=>change(i,1,e.target.value)}/>
        </label>
        <button type="button" className="btn" aria-label={"Retirer le filament "+(i+1)}
          onClick={()=>update(parts.filter((_,k)=>k!==i))}><Trash2 size={16}/></button>
      </div>;
    })}
    {!!parts.length && <div style={lineStyle}>
      <b aria-live="polite" className={mismatch?"jr-warn":""}>Somme · {unit(total,"g",6)}</b>
      {mismatch ? <button type="button" className="jr-link" onClick={()=>set({...form,estimatedG:total})}>Utiliser cette somme pour le plateau</button>
        : <small className="jr-note">Si le poids du plateau est vide, la somme sera utilisée.</small>}
    </div>}
  </section>;
}

function EditPreview({picture,saved,choose,reset,busy}) {
  const picker = React.useRef(null);
  const [url,setUrl] = useState("");
  React.useEffect(()=>{
    if (!picture) { setUrl(""); return; }
    const src = URL.createObjectURL(picture.img);
    setUrl(src);
    return ()=>URL.revokeObjectURL(src);
  },[picture]);
  const src = picture ? url : saved && fileUrl(saved);
  return <div className="jr-slice" style={lineStyle}>
    {src && <div className="jr-zoom" style={{width:76,height:76}}>
      <img src={src} style={{height:76}} alt="Aperçu du plateau"/>
    </div>}
    <div style={{display:"grid",gap:".4rem",flex:"1 1 13rem"}}>
      <div style={lineStyle}>
        <input ref={picker} type="file" accept="image/png" style={{display:"none"}} aria-label="Fichier PNG"
          onChange={e=>{choose(e.target.files[0]);e.target.value=""}}/>
        <button className="btn small" type="button" disabled={busy} onClick={()=>picker.current.click()}>
          {src ? "Remplacer l’aperçu" : "Ajouter un aperçu PNG"}
        </button>
        {picture && <button type="button" className="jr-link" disabled={busy} onClick={reset}>Annuler le nouvel aperçu</button>}
      </div>
      <small className="jr-note" role="status">{picture ? "Nouvel aperçu prêt à enregistrer." : "Tu peux aussi coller une image PNG dans le formulaire · 4 Mio max."}</small>
    </div>
  </div>;
}

export function JournalEdit({ db, row, close, save, notify }) {
  const prev = row?.pending ? null : row;
  const [track,setTrack]=useState(false);
  const [amounts,changeAmounts]=useState(()=>debits(db,prev));
  const previous=useMemo(()=>debits(db,prev),[db,prev]);
  const [form,set] = useState(() => ({
    date: parisDate(), origin: "manual", status: "unknown", ...row, pending:false, actual: row?.s == null ? "" : clock(row.s),
    forecast: row?.estimatedS == null ? "" : clock(row.estimatedS)
  }));
  const [error, fail] = useState("");
  const [busy, lock] = useState(false);
  const [deleting, remove] = useState(false);
  const [picture,setPicture]=useState(null);
  const [sliceNote,setSliceNote]=useState("");
  async function choosePNG(file){
    if(!file || busy) return;
    lock(true);fail("");
    try { setPicture({img:await platePNG(file)}); }
    catch(e){ fail(e.message); }
    finally { lock(false); }
  }
  function paste(event){
    const image=Array.from(event.clipboardData.files).find(file=>file.type.startsWith("image/"));
    if(!image) return;
    event.preventDefault();
    choosePNG(image);
  }
  async function fromFile(file){
    if (!file || busy) return;
    lock(true);fail("");setSliceNote("");
    try {
      const {analyze,plateThumbnail}=await import("./geometry/parser.js");
      const data=await analyze(file);
      const n=Number(form.plate?.match(/^\d+/)?.[0]);
      const choices=data.plateDetails || [];
      if(!n && data.plates>1)throw Error("Renseigne le numéro du plateau puis sélectionne à nouveau ce fichier.");
      const info=choices.length ? choices.find(p=>p.index===(n||choices[0].index)) : data;
      if(!info)throw Error("Ce plateau ne figure pas dans le tranchage.");
      const number=n||info.index||1;
      const img=/\.3mf$/i.test(file.name)?await plateThumbnail(file,number):null;
      if(!img && !info.grams)throw Error("Aucun poids ni aperçu pour ce plateau. Utilise le fichier tranché de Bambu Studio.");
      if (img) setPicture({img,number});
      set(old=>({...old,title:old.title||baseName(file.name), plate:old.plate||String(number),
        ...(info.grams ? {estimatedG:info.grams,confidence:"high",forecastOnly:false,material:info.material||old.material} : {}),
        ...(info.seconds ? {forecast:clock(info.seconds)} : {})}));
      setSliceNote([info.grams ? unit(info.grams,"g")+" estimés" : "Poids absent du fichier",img?"Aperçu chargé":"Sans nouvel aperçu"].join(" · "));
    }catch(e){fail(e.message)}finally{lock(false)}
  }
  const available = useMemo(() => attempts(db).filter(j => j.pending && j.jobId !== form.jobId), [db,form.jobId]);
  const input = (name,label,props) => <Field {...{ name,label,form,set }} {...props}/>;
  const select = k => choice(form,set,k);
  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    lock(true); fail("");
    try {
      let next,selected=prev;
      if (deleting && prev) next = { ...db, journal: db.journal.filter(j => j.id !== prev.id) };
      else {
        const r = { ...journalEditEntry(form,row), edited:true };
        if(track&&!row&&r.status==="success"&&!r.jobId){
          r.manualStock=true;
          selected=r;
          r.jobId=crypto.randomUUID().replaceAll("-","");
          r.stockStatus="review";
        }
        if (picture?.number != null && parseInt(r.plate,10)!==picture.number)throw Error("Le numéro de plateau a changé. Relis le fichier tranché.");
        if(picture){r.preview=await storeFile(picture.img,"plateau.png");delete r.previewFromClip}
        const result = mergeRows(db,[r],prev?.id);
        if (!result.added) throw Error("Tâche déjà présente. Modifie la ligne existante.");
        next = result.db;
      }

      next=amendJobStock(next,selected,amounts);
      if (await save(next)) { close(); notify(deleting ? "Tâche supprimée" : "Journal enregistré"); }
    } catch (e) { fail(e.message); }
    finally { lock(false); }
  }
  return <form className="jr-dialog" onSubmit={submit} onPaste={paste} noValidate={deleting}>
    <h2>{row?.pending ? "Vérifier le relevé" : prev ? "Modifier la tâche" : "Nouvelle tâche"}</h2>
    <p className="jr-note">{!prev?.stockStatus && !track && "Saisie sans mouvement de stock. "}Laisse les mesures inconnues vides. Les tarifs des réglages s’appliquent aux estimations.</p>
    {row?.pending && <p className="jr-note">L’heure correspond à la première observation. Si cette impression existe déjà, ferme cette fenêtre et associe le relevé depuis la tâche existante.</p>}
    {(row?.id?.startsWith("bambu:")||row?.bambuHistory) && <p className="jr-note">Historique Bambu · Les horaires viennent de Bambu. Le poids est une estimation. Vérifie les bobines avant toute déduction.</p>}
    {row?.autoSeq != null && row.observedS>0 && <p className="jr-note">
      Agent local · {clock(row.observedS)} {row.partial ? "de suivi partiel, hors cumul." : "d’observation, pauses comprises."}
      {" "}La durée mesurée est prioritaire, puis la durée finale affichée. Le relevé de l’agent reste conservé.
    </p>}
    {row?.suggested && <button className="btn" type="button" onClick={() => set({...form,status:row.suggested})}>Appliquer le statut du relevé · {labels[row.suggested]}</button>}
    {input("title","Titre",{required:true})}
    <div className="jr-edit-grid">
      <label>Statut<select value={form.status} onChange={e=>{
        const status=e.target.value;
        set({...form,status,...(status==="success" && form.status!=="success" && form.studioParts ? {forecastOnly:false,confidence:form.origin==="studio"?"high":null}:{})})
      }}>{Object.entries(labels).map(([k,v]) => <option key={k} value={k}>{v}</option>)}</select></label>
      <label>Origine<select disabled={form.autoSeq != null} {...select("origin")}>{Object.entries(origins).filter(([k]) => k !== "catalog" && (k !== "lan" || form.jobId)).map(([k,v]) => <option key={k} value={k}>{v}</option>)}</select></label>
      {input("date",form.undated?"Date de saisie":"Date",{type:"date",required:true})}{input("time","Heure (Paris)",{type:"time"})}
      {prev?.undated && <label><input type="checkbox" checked={!form.undated} onChange={e=>set({...form,undated:!e.target.checked})}/>Date du tirage retrouvée</label>}
      {input("machine","Repère machine")}{input("plate","Plateau")}
      <label>Modèle<select {...select("modelId")}><option value="">Hors collection</option>{db.models.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}</select></label>
      {input("makerworld","Lien MakerWorld",{type:"url",placeholder:"https://makerworld.com/…"})}
      <EditPreview picture={picture} saved={form.preview} choose={choosePNG} reset={()=>setPicture(null)} busy={busy}/>
      <details className="jr-slice">
        <summary>Lire un fichier Bambu Studio</summary>
        <p className="jr-note">Indique le numéro du plateau pour un projet multiple. Seuls l’aperçu et les estimations seront enregistrés.</p>
        <input aria-label="Fichier tranché" type="file" accept=".3mf,.gcode" disabled={busy} onChange={e=>{fromFile(e.target.files[0]);e.target.value=""}}/>
        {sliceNote && <p role="status">{sliceNote}</p>}
      </details>
      {isDone(form) ? input("display","Durée finale affichée",durationInput) : input("plannedDisplay","Prévision affichée",durationInput)}
      {input("actual","Durée réelle mesurée",durationInput)}
      {input("forecast","Durée estimée",durationInput)}{input("estimatedG",form.status==="printing"?"Poids prévu (g)":"Poids estimé (g)",{inputMode:"decimal"})}
      <FilamentForecast form={form} set={set}/>
      {form.status==="success" && ((form.estimatedG!=null && form.estimatedG!=="") || form.studioParts) && <label>Estimation de tranchage
        <select value={form.forecastOnly ? "planned" : form.confidence || ""}
          onChange={e=>set({...form,forecastOnly:e.target.value==="planned",confidence:e.target.value==="planned"?null:e.target.value})}>
          <option value="planned">Prévision seule · hors bilan</option>
          <option value="">Estimation sans niveau de confiance</option>
          <option value="high">Confiance forte</option>
          <option value="medium">À confirmer</option>
        </select>
      </label>}
      {input("g","Poids mesuré (g)",number)}{input("kwh","Électricité mesurée (kWh)",number)}
      {input("qty","Nombre de pièces",{...number,step:1,min:1})}{input("material","Matière et couleurs")}
    </div>
    {available.length > 0 && !form.jobId && <label>Associer une observation locale<select {...select("jobId")}><option value="">Aucune</option>
      {available.map(j => <option key={j.id} value={j.jobId}>{date(j.date)} · {j.time} · {j.title}</option>)}
    </select></label>}
    {form.jobId && !form.manualStock && form.autoSeq == null && !row?.pending && <p className="jr-note">Relevé associé · <button type="button" className="jr-link" onClick={() => set({ ...form, jobId:null, origin:form.origin === "lan" ? "manual" : form.origin })}>Dissocier</button></p>}
    {!row && form.status==="success" && !form.jobId && <label><input type="checkbox" checked={track} onChange={e=>setTrack(e.target.checked)}/>Décompter les bobines de ce tirage</label>}
    {(prev?.stockStatus||(!row&&track&&!form.jobId)) && form.status==="success" && !deleting && <section>
      <h3>{!prev||prev.stockStatus==="review"?"Stock à vérifier":"Stock déduit"} · grammes par bobine</h3>
      <Parts row={form}/>
      <p className="jr-note">Répartis le poids mesuré ou estimé sur les bobines utilisées. Seule la différence sera appliquée. Si tu laisses tout vide, la tâche restera à vérifier sans déduction.</p>
      <div className="jr-edit-grid">{db.spools.filter(s=>!s.unweighed && !s.incoming && (!s.archived||previous[s.id])).map(s=>
        <label key={s.id}>{[slot(s.slot)||(s.archived?"Archivée":"Réserve"),s.brand,s.material,s.colorName||s.color].join(" · ")}
          <input {...number} value={amounts[s.id]??""} onChange={e=>changeAmounts({...amounts,[s.id]:e.target.value})} placeholder="0 g"/>
        </label>)}</div>
    </section>}
    {prev?.stockStatus==="debited" && (deleting || form.status!=="success" || !Object.values(amounts).some(v=>Number(v)>0)) &&
      <p className="jr-warn">Cette opération remettra les grammes déduits dans les bobines d’origine.</p>}
    <label>Note<textarea rows={2} maxLength={1500} {...select("note")}/></label>
    {error && <p role="alert">{error}</p>}
    <div className="jr-actions">
      {prev && !deleting && <button type="button" className="btn" onClick={() => remove(true)}><Trash2 size={17}/>Supprimer</button>}
      <button type="button" className="btn" onClick={() => deleting ? remove(false) : close()}>Annuler</button>
      <button className="btn primary" disabled={busy} type="submit"><Check size={17}/>{deleting ? "Confirmer la suppression" : "Enregistrer"}</button>
    </div>
  </form>;
}

export function JournalImport({ db, file, save, notify, close }) {
  const [raw,set] = useState("");
  const [error,fail] = useState("");
  const [busy,lock] = useState(false);
  const request = React.useRef(0);
  async function read(f) {
    const n = ++request.current;
    set(""); fail("");
    if (!f) return;
    try {
      if (f.size > 4*1024*1024) throw Error("Fichier supérieur à 4 Mio.");
      const text = await f.text();
      if (n === request.current) set(text);
    } catch (e) { if (n === request.current) fail(e.message); }
  }
  React.useEffect(() => { if (file) read(file); },[file]);
  const preview = useMemo(() => {
    if (!raw.trim()) return null;
    try { if(raw.trimStart().startsWith('{'))return reconcile(db,JSON.parse(raw)); return mergeRows(db,parseCSV(raw)); }
    catch (e) { return { error:e.message }; }
  },[db,raw]);
  async function confirm() {
    if (!(preview?.added || preview?.enriched) || busy) return;
    lock(true);
    try {
      let next=preview.db;
      if(preview.images?.length){
        const valid=await Promise.all(preview.images.map(async({id,png})=>{
          const bytes=Uint8Array.from(atob(png),c=>c.charCodeAt(0));
          return [id,await platePNG(new Blob([bytes]))];
        }));
        const files=new Map();
        for(const [id,png] of valid)files.set(id,await storeFile(png,"plateau.png"));
        next={...next,journal:next.journal.map(r=>files.has(r.id)?{...r,preview:files.get(r.id)}:r)};
      }
      if (await save(next)) {
        close(); location.hash = "journal"; notify(preview.jobs?"Relevé enregistré · "+preview.jobs.length+" fiches":"Import terminé · " + count(preview.added) + " · " + preview.enriched + " poids " + (preview.enriched===1?"complété":"complétés"));
      }
    } catch(e){fail(e.message)} finally { lock(false); }
  }
  return <div className="jr-dialog">
    <h2>Importer un historique</h2>
    <p className="jr-note">Un CSV ajoute des tâches sans modifier le stock. Un relevé JSON de STI3D permet aussi d’attribuer les grammes aux bobines après vérification.</p>
    <input type="file" accept=".csv,.json,text/csv,application/json" aria-label="Historique CSV ou relevé JSON" onChange={e => read(e.target.files[0])}/>
    {!raw.trimStart().startsWith('{')&&<><label>Texte CSV<textarea rows={7} placeholder={csvHeader} value={raw} onChange={e => { request.current++; fail(""); set(e.target.value); }}/></label>
    <details><summary>Format du fichier</summary>
      <p className="jr-note">{csvHeader}</p>
      <p className="jr-note">Date AAAA-MM-JJ, heure HH:MM. Colonnes facultatives · duree_estimee, poids_estime_g, confiance (Forte ou Moyenne), duree_reelle, poids_reel_g, kwh, quantite, matiere, makerworld, note.</p>
    </details>
    </>}
    {preview?.jobs&&<>
      <p>{preview.added} ajouts · {preview.enriched} corrections · {preview.skipped} déjà traités · {preview.images.length} aperçus</p>
      {preview.jobs.map((line,i)=><p key={i} className="jr-note">{line}</p>)}
      {!!preview.changes.length&&<section><h3>Stock après confirmation</h3>{preview.changes.map(({label,before,after},i)=>
        <p key={i} className="jr-note">{label} · {unit(before,"g")} → <b>{unit(after,"g")}</b></p>)}</section>}
    </>}
    {(error || preview?.error) && <p role="alert">{error || preview.error}</p>}
    {preview?.db && !preview.jobs && <p>{count(preview.added)} à ajouter · {preview.enriched} poids à compléter · {preview.skipped} doublons ignorés</p>}
    <div className="jr-actions"><button className="btn" onClick={close}>Annuler</button>
      <button className="btn primary" disabled={!(preview?.added || preview?.enriched) || busy} onClick={confirm}>{preview?.jobs?"Confirmer le relevé":"Importer"}</button></div>
  </div>;
}
