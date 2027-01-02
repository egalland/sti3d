"use client";
import React, { useEffect, useRef, useState } from "react";
import { Plus, X, Archive, ArchiveRestore, Pencil, CircleAlert, Check, Trash2, History, Search, ChevronDown, List, LayoutGrid } from "lucide-react";
import { today, num, statusLabel, storeSpool, receiveSpool, evaluate, storePrint, removePrint } from "./stock.js";
import { attempts, localTime } from "./journal.js";
import {groupReserves,shade} from "./reserves.js";
import { estimateStock } from "./stockJournal.js";
import "./stock.css";
import "./reserves.css";
import Workshop from "./workshop/Workshop.jsx";
import AmsSync from "./workshop/AmsSync.jsx";
import QuickSwap from "./workshop/QuickSwap.jsx";
import {externalView} from "./ams.js";
import {displayStock,mass,support,volume,windingRadius} from "./workshop/layout.js";
import {normalizeSlot} from "./live-x2d.js";


const format = (n, digits = 2) => n == null ? "—" : n.toLocaleString("fr-FR", { maximumFractionDigits: digits });
const weight = n => n == null ? "—" : format(n, 3) + " g";
const money = n => n == null ? "—" : n.toLocaleString("fr-FR", { style: "currency", currency: "EUR", maximumFractionDigits: n > 0 && n < 0.01 ? 5 : 2 });
const day = value => value?.split("-").reverse().join("/");
const title = s => [s.slot, s.brand==="Non renseignée"?null:s.brand, s.material, s.colorName || s.color].filter(Boolean).join(" · ");
const slots=["A1","A2","A3","A4","Ext"];
const slotLabel = slot => slot==="Ext" ? "Externe" : /^[AB][1-4]$/.test(slot) ? "AMS "+slot : slot;
const slotName = normalizeSlot;
const seenAt = v => new Date(v).toLocaleString("fr-FR",{timeZone:"Europe/Paris",day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit"});
const blankRow = () => ({ spoolId: "", g: "", material: "" });
const asDate = value => value && Number.isFinite(Date.parse(value))
  ? new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Paris" }).format(new Date(value)) : today();

function Action({ icon: Icon, children, className = "", ...props }) {
  return <button type="button" className={"st-action " + className} {...props}>{Icon && <Icon size={17} aria-hidden />}{children}</button>;
}
function Field({ label, children, className="" }) {
  return <label className={"st-field " + className}><span>{label}</span>{children}</label>;
}
function Input({ label, value, onChange, type = "number", className = "", ...props }) {
  const numeric = type === "number" ? { min: 0, step: "any", inputMode: "decimal" } : { maxLength: 100 };
  return <Field label={label} className={className}><input type={type} {...numeric} {...props}
    value={value ?? ""} onChange={event => onChange(event.target.value)} /></Field>;
}
function Notice({ children }) {
  return children ? <p className="st-notice" role="alert"><CircleAlert size={18} />{children}</p> : null;
}
function useStore(save, notify) {
  const guard = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function commit(change, done, message) {
    if (guard.current) return;
    guard.current = true;
    setBusy(true);
    setError("");
    try {
      if (await save(change())) {
        done();
        notify(message);
      } else setError("Enregistrement non effectué. Vérifie la synchronisation.");
    } catch (e) {
      setError(e.message || "Enregistrement impossible.");
    } finally {
      guard.current = false;
      setBusy(false);
    }
  }
  return { busy, error, setError, commit };
}

function Reel({ color, fraction = 1 }) {
  const fill = Math.max(0, Math.min(1, fraction));
  return <svg className="st-reel" viewBox="0 0 124 124" aria-hidden>
    <circle cx="62" cy="62" r="60" fill="#25272a" stroke="#414448" />
    <circle cx="62" cy="62" r="55" fill="#161819" stroke="#606368" strokeWidth="1.5" />
    <circle cx="62" cy="62" r={24 + fill * 28} fill={color} />
    {Array.from({ length: Math.floor(fill * 14) }, (_, i) =>
      <circle key={i} cx="62" cy="62" r={25 + 2 * i} fill="none" stroke="#0a0a0a" opacity=".28" strokeWidth=".8" />)}
    <circle cx="62" cy="62" r="23" fill="#292b2e" stroke="#626569" strokeWidth="2" />
    <circle cx="62" cy="62" r="16" fill="var(--paper)" stroke="#121314" strokeWidth="3" />
    {Array.from({length: 6}, (_, i) => <g key={i} transform={'rotate(' + i * 60 + ' 62 62)'}>
      <rect x="57" y="5" width="10" height="37" rx="4" fill="#282b2e"/>
      <path d="M58 10v27" stroke="#595b5e" />
      <circle cx="62" cy="13" r="2" fill="#131415" />
    </g>)}
  </svg>;
}

function SpoolForm({ spool, close, db, save, notify }) {
  const [form, set] = useState(spool ? {...spool,brand:spool.brand==="Non renseignée"?"":spool.brand} : {
    brand: "", material: "PLA", total: 1000, remaining: "", price: "", color: "#fc5929", colorName: "", date: today()
  });
  const control = key => ({ value: form[key], onChange: v => set(old => ({ ...old, [key]: v })) });
  const { busy, error, commit } = useStore(save, notify);
  const panel = useRef(null);
  useEffect(() => {
    panel.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    panel.current?.querySelector("input")?.focus({ preventScroll: true });
  }, []);
  return <form className="st-panel st-form" ref={panel} onSubmit={event => {
    event.preventDefault();
    commit(() => storeSpool(db, {...form,brand:form.brand?.trim()||"Non renseignée"}), () => close(form.incoming?"incoming":"active"), spool?.id ? "Bobine mise à jour" : form.incoming ? "Arrivage enregistré" : "Bobine ajoutée");
  }}>
    <div className="st-line">
      <h2>{spool?.id ? "Modifier la bobine" : "Nouvelle bobine"}</h2>
      <Action className="st-icon" aria-label="Fermer" icon={X} onClick={close} />
    </div>
    <div className="st-grid st-purchase">
      <Input label="Marque" type="text" placeholder="Facultatif" {...control("brand")} />
      <Input label="Matière" type="text" required list="st-material" {...control("material")} />
      <datalist id="st-material">{["PLA", "PLA Basic", "PLA Matte", "PETG", "PETG HF", "ABS", "ASA", "TPU", "PVA", "PA", "PC"].map(m => <option key={m}>{m}</option>)}</datalist>
      <div className="st-swatch">
        <Input label="Couleur" type="color" {...control("color")} />
        <Input label="Code couleur" type="text" required pattern="#[a-fA-F0-9]{6}" maxLength={7} {...control("color")} />
      </div>
      <Input label="Nom de la couleur" type="text" placeholder="Orange" {...control("colorName")} />
      <Input label="Poids initial (g)" min="0.001" placeholder="Ex. 1 000" required={!form.unweighed || !!form.remaining} {...control("total")} />
      {!form.incoming && <Input label="Poids restant (g)" required={!!spool?.id && !form.unweighed} max={form.total || undefined} placeholder={form.unweighed ? "À renseigner" : String(form.total || "Pleine")} {...control("remaining")} />}
      <Input label="Prix de la bobine (€)" placeholder="Facultatif" {...control("price")} />
      <Input label="Date d’achat" type="date" max={today()} {...control("date")} />
      {!form.incoming && <Field label="Emplacement"><select value={form.slot||""} onChange={e=>control("slot").onChange(e.target.value)}>
        <option value="">En réserve</option>
        {[...new Set([...slots,form.slot].filter(Boolean))].map(s=><option key={s} value={s} disabled={db.spools.some(b=>!b.archived && b.id!==form.id && b.slot===s)}>{slotLabel(s)}</option>)}
      </select></Field>}
    </div>
    <div className="st-flags">
      {!spool?.id && <label className="st-unweighed"><input type="checkbox" checked={!!form.incoming} onChange={e=>set(old=>({...old,incoming:e.target.checked,slot:"",remaining:"",total:old.total||1000,unweighed:false}))}/> En arrivage</label>}
      <label className="st-unweighed"><input type="checkbox" checked={!!form.refill} onChange={e=>control("refill").onChange(e.target.checked)}/> Recharge sans support</label>
      {!spool?.id && !form.incoming && <label className="st-unweighed"><input type="checkbox" checked={!!form.unweighed} onChange={e=>set(old=>({...old,unweighed:e.target.checked,remaining:"",total:e.target.checked?"":old.total||1000}))}/> Bobine entamée, poids à compléter</label>}
    </div>
    <p className="st-hint">{form.incoming ? "La quantité sera disponible en réserve après confirmation de la réception." : form.unweighed ? "Pèse le filament sans le support. Les poids inconnus peuvent rester vides." : spool?.id ? "Une correction de stock conserve l’historique des impressions." : "Si la bobine est neuve, laisse le poids restant vide."}</p>
    <Notice>{error}</Notice>
    <div className="st-end"><Action onClick={close}>Annuler</Action><Action icon={Check} type="submit" className="st-primary" disabled={busy}>{spool?.id ? "Enregistrer" : form.incoming ? "Enregistrer l’arrivage" : "Ajouter au stock"}</Action></div>
  </form>;
}

export function Stock({ db, save, notify, inventory, feed, dark }) {
  const [editor, setEditor] = useState(null);
  const [filter, setFilter] = useState("active");
  const [selected, select] = useState("");
  const [limit, setLimit] = useState(12);
  const [query, search] = useState("");
  const [compact, density] = useState(false);
  const [family, choose] = useState("");
  const { busy, error, commit } = useStore(save, notify);
  const active = db.spools.filter(s => !s.archived && !s.incoming);
  const mounted=active.filter(s=>s.slot).sort((a,b)=>a.slot.localeCompare(b.slot));
  const reserve=active.filter(s=>!s.slot);
  const incoming=db.spools.filter(s=>!s.archived && s.incoming);
  const archived=db.spools.filter(s=>s.archived);
  const plan = React.useMemo(() => estimateStock(db), [db]);
  const opening = db.stockOpening;
  const weighed = active.filter(s=>s.remaining!=null);
  const unweighed = active.length - weighed.length;
  const last = active.find(s=>s.observedAt)?.observedAt;
  const low = s => s.remaining!=null && s.remaining <= (num(db.settings.low) ?? 0);
  const alerts = active.filter(low);
  const fold=x=>(x||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
  const type=s=>(s.material||"").split(/[\s-]/)[0].toUpperCase();
  const families=[...new Set(db.spools.map(type).filter(Boolean))].sort();
  const list = {active:[...mounted,...reserve], mounted, reserve, incoming, archived, low:alerts}[filter]
    .filter(s=>(!family||type(s)===family)&&fold(title(s)).includes(fold(query.trim())));
  const mapped=externalView(inventory,db.settings.externalSource);
  const data=displayStock(db.spools,mapped);
  const liveTrays=!!feed?.current?.trays?.length;
  const inventoryAnchor=useRef();
  const showHistory=id=>{select(id);setLimit(12);history.current?.scrollIntoView({block:"start",behavior:"smooth"})};
  function showCategory(key){setFilter(key);choose("");search("");inventoryAnchor.current?.scrollIntoView({behavior:"smooth"})}
  const movements = db.spools.filter(s => !selected || s.id === selected)
    .flatMap(spool => (spool.history || []).map(item => ({ ...item, spool })))
    .sort((a,b) => b.date.localeCompare(a.date) || b.at.localeCompare(a.at));
  const history = useRef(null);

  function archive(spool) {
    commit(() => ({
      ...db, spools: db.spools.map(s => s.id !== spool.id ? s : { ...s, archived: !s.archived, slot:"", observedAt:null,
        profileRequest:null,pendingSignal:false,amsLink:null })
    }), () => setEditor(null), spool.archived ? "Bobine restaurée" : "Bobine archivée");
  }
  const renderSpool=s=><article key={s.id} className="st-panel st-card">
          <div className="st-line">
            <h2><span className="st-slot">{s.archived?"Archivée":s.incoming?"En arrivage":s.slot?slotLabel(s.slot):"Réserve"}</span>{s.material}</h2>
            <div className="st-inline">
              <Action className="st-icon" icon={Pencil} title="Modifier" aria-label={"Modifier " + title(s)} onClick={() => setEditor(s)}/>
              <Action className="st-icon" disabled={busy} icon={s.archived ? ArchiveRestore : Archive} title={s.archived ? "Restaurer" : "Archiver"}
                aria-label={(s.archived ? "Restaurer " : "Archiver ") + title(s)} onClick={() => archive(s)} />
            </div>
          </div>
          <div className="st-item">
            <button type="button" className="ws-sample" style={{"--filament":s.color,"--wound":100*windingRadius(volume(s))+"%"}} aria-label={"Ouvrir la fiche de "+title(s)} onClick={()=>setEditor(s)}>
              <i/><span/><i/>
            </button>
            <div>
              <p>{s.brand!=="Non renseignée" && s.brand+" · "}{s.colorName || s.color}</p>
              {s.refill && <small className="st-balance">Recharge sans support</small>}
              {s.incoming ? <><div className="st-count"><strong>{weight(s.total)}</strong> attendus</div>
                {!s.archived && <Action className="st-primary" disabled={busy} onClick={()=>commit(()=>receiveSpool(db,s.id),()=>{setFilter("reserve");setEditor(null)},"Réception enregistrée en réserve")}>Marquer reçue</Action>}</> :
               s.unweighed ? <button className="st-weigh" onClick={()=>setEditor(s)}>Renseigner le poids</button> : <>
                <div className="st-count"><strong>{weight(s.remaining)}</strong> / {weight(s.total)}</div>
                {s.estimatedStock && <small className="st-balance">Reste estimé · {format(100*s.remaining/s.total,1)} %</small>}
                <div className="st-bar"><span style={{width:volume(s)+"%",backgroundColor:s.color}}/></div>
                {s.total<support(s)&&<small className="st-balance">≈ {format(volume(s),1)} % du support de {mass(support(s))}</small>}
              </>}
              {low(s) && !s.archived && <span className="st-low"><CircleAlert size={14} />{s.remaining ? "Stock faible" : "Épuisée"}</span>}
            </div>
          </div>
          <footer className="st-line">
            <span>{[day(s.date), s.price!=null?money(s.price):null].filter(Boolean).join(" · ") || (s.unweighed ? "Poids inconnu" : "Prix non renseigné")}</span>
            <Action icon={History} onClick={() => {
              select(s.id); setLimit(12); history.current?.scrollIntoView({ block: "start", behavior: "smooth" });
            }}>Historique</Action>
          </footer>
        </article>;
  const groups=["reserve","active"].includes(filter)?groupReserves(list):list.map(s=>({items:[s]}));
  return <div className="st-ui st-stock">
    <div className="ws-heading">
      <h1>Filaments<span className="ws-dot" aria-hidden="true"/></h1>
      <Action className="st-primary" icon={Plus} aria-label="Ajouter une bobine" onClick={() => {setEditor("new");setFilter("active");search("");choose("")}}>Ajouter<span className="ws-wide"> une bobine</span></Action>
      <div className="ws-summary">
        <button onClick={()=>showCategory("active")}><b>{active.length}</b> bobine{active.length===1?"":"s"}</button>
        <span><b>{weighed.some(s=>s.estimatedStock)?"≈ ":""}{mass(data.total)}</b> {unweighed?"connus":"disponibles"}</span>
        <button onClick={()=>showCategory("reserve")}><b>{reserve.length}</b> en réserve</button>
        {!!incoming.length&&<button className="ws-more" onClick={()=>showCategory("incoming")}><b>{incoming.length}</b> en arrivage</button>}
        {!!unweighed&&<span className="ws-more">{unweighed} à peser</span>}
        {!!alerts.length&&<button className="ws-low" onClick={()=>showCategory("low")}>{alerts.length} à renouveler</button>}
      </div>
    </div>
    <Notice>{error}</Notice>
    <QuickSwap {...{db,data,feed,busy,commit}}/>
    <Workshop data={data} feed={feed} dark={dark} edit={setEditor} history={showHistory}/>
    {inventory?.trays?.length>0 && <details className="ws-reports">
      <summary><i className={"dx-led "+(liveTrays?"dx-on":"")}/><b>{liveTrays?"X2D en direct":"Dernier relevé"}</b>
        <span className="ws-mini">{data.channels.map(t=><i style={{background:t.paint}} key={t.key}/>)}</span>
        <span>{data.mismatches.length?data.mismatches.map(t=>t.label).join(", ")+" à vérifier":seenAt(inventory.at)}</span>
        <span className="ws-rep-title">Voir le relevé</span><ChevronDown size={16}/></summary>
      <p className="st-hint">Relevé {inventory.partial?"partiel ":""}du {seenAt(inventory.at)} · La vue utilise les couleurs du relevé et complète les emplacements manquants avec les fiches de stock. Seules les impressions terminées et attribuées peuvent débiter une bobine.</p>
      <div className="st-live">{mapped.trays.map(t=>{
        const slot=slotName(t.slot), existing=active.find(s=>slotName(s.slot)===slot);
        return <Action key={slot} onClick={()=>{setFilter("active");setEditor(existing||{slot,observedAt:t.at,unweighed:true,material:t.material,brand:"Non renseignée",color:t.color||"#888888"})}}>
          <i style={{background:t.color||"#888888"}}/>{slotLabel(slot)} · {t.material}{t.remainingPct!=null?" · ≈ "+t.remainingPct+" %":""} · {existing?"Modifier":"Ajouter"}
        </Action>
      })}</div>
    </details>}
    <AmsSync {...{db,data,busy,commit}} live={feed?.current} seen={feed?.pc?.seen}/>
    {editor && <SpoolForm key={editor.id ?? editor.slot ?? editor} spool={editor === "new" ? null : editor} close={next=>{setEditor(null);if(typeof next==="string")setFilter(next)}} db={db} save={save} notify={notify}/>}
    {!db.spools.length && !editor && <div className="st-panel st-empty">
      <Reel color="var(--accent)" /><h2>Aucune bobine en stock</h2>
      <p>Enregistre une bobine neuve ou entamée. À chaque impression confirmée, les grammes saisis seront déduits des bobines choisies.</p>
    </div>}
    {!!db.spools.length && <>
      <div className="ws-catalog" ref={inventoryAnchor}>
        <h2>Inventaire</h2>
        <label className="ws-find"><Search size={17}/><input aria-label="Chercher une bobine" value={query} onChange={e=>search(e.target.value)} type="search" placeholder="Marque, couleur…"/></label>
        <select value={family} aria-label="Filtrer par matière" onChange={e=>choose(e.target.value)}><option value="">Matières</option>{families.map(f=><option key={f}>{f}</option>)}</select>
        <div className="switch"><button aria-label="Vue en grille" aria-pressed={!compact} onClick={()=>density(false)}><LayoutGrid size={17}/></button><button aria-label="Vue en liste" aria-pressed={compact} onClick={()=>density(true)}><List size={18}/></button></div>
      </div>
      <div className="st-tabs" role="group" aria-label="Filtrer les bobines">
        {[["active","En stock",active.length],["mounted","Sur la X2D",mounted.length],["reserve","En réserve",reserve.length],["incoming","Arrivages",incoming.length],["low","Stock faible",alerts.length],["archived","Archivées",archived.length]].map(([key, text, count]) =>
          <button key={key} type="button" aria-pressed={key === filter} onClick={() => setFilter(key)}>{text} <span>{count}</span></button>)}
      </div>
      {plan && !editor && filter==="active" && <section className="st-panel st-line">
        <div><h2>Estimer le stock à partir du journal</h2>
        <p className="st-hint">1 000 g au départ par bobine, puis {weight(plan.used)} à déduire sur {plan.count} impressions réussies. Les emplacements doivent être restés identiques.</p>
        <p className="st-hint">{plan.db.spools.map(s=>slotLabel(s.slot)+" · "+weight(s.remaining)).join("   /   ")}</p></div>
        <Action className="st-primary" disabled={busy} onClick={()=>commit(()=>plan.db,()=>setLimit(12),"Stock estimé à partir du journal")}>Appliquer l’estimation</Action>
      </section>}
      {filter==="incoming"&&incoming.length>0&&<p className="st-hint">{weight(incoming.reduce((a,s)=>a+s.total,0))} en arrivage</p>}
      <div className={"st-cards"+(compact?" ws-aslist":"")}>
        {groups.map(({ref,items,unknown,grams,estimated})=>{
          const s=items[0];
          if(items.length===1)return renderSpool(s);
          return <details className="st-panel st-group" key={ref}>
            <summary>
              <span className="st-slot">Réserve · {items.length} bobines</span>
              <strong>{s.material} · {shade(s)}</strong>
              <span className="st-stack">{items.slice(0,5).map(b=><i style={{background:b.color}} key={b.id}/>)}</span>
              <span className="st-subtotal">{estimated?"≈ ":""}{unknown===items.length?"À peser":grams>=1000&&grams%1000===0?format(grams/1000)+" kg":weight(grams)}
                <small>{unknown?unknown+" à peser":"restants au total"}</small></span>
              <span className="st-group-action">Détail des bobines <ChevronDown size={16}/></span>
            </summary>
            <div className="st-singles">{items.map(renderSpool)}</div>
          </details>
        })}
        {!list.length && <p className="st-hint">{query||family?"Aucune bobine ne correspond à ces critères.":filter === "incoming"?"Aucune livraison en attente.":filter === "low" ? "Aucune bobine en stock faible." : "Aucune bobine dans cette vue."}</p>}
      </div>
      {filter==="active" && (opening ? <p className="st-hint">Estimation initiale du {day(opening.date)} au {day(opening.through)} · {weight(opening.used)} déduits pour {opening.count} impressions réussies, avec 1 000 g par bobine au départ. Les annulations sont exclues. Tu peux corriger chaque poids après pesée.</p>
       : last && <p className="st-hint">Emplacements relevés le {seenAt(last)} dans Bambu Studio. Les bobines sans poids restent visibles et ne déclenchent pas d’alerte.</p>)}
      <div className="st-panel st-history" ref={history}>
        <div className="st-line">
          <h2>Mouvements de stock</h2>
          <select aria-label="Historique par bobine" value={selected} onChange={event => { select(event.target.value); setLimit(12); }}>
            <option value="">Toutes les bobines</option>
            {db.spools.map(s => <option key={s.id} value={s.id}>{[title(s), day(s.date), s.incoming?"En arrivage":s.remaining==null?"Poids inconnu":weight(s.remaining)].filter(Boolean).join(" · ")}</option>)}
          </select>
        </div>
        {!movements.length && <p className="st-hint">Aucun mouvement enregistré pour le moment.</p>}
        {movements.slice(0,limit).map(entry => <div className="st-event" key={entry.id}>
          <time>{day(entry.date)}</time><span><b style={{backgroundColor:entry.spool.color}}/>{title(entry.spool)}</span>
          <span>{entry.text}{entry.price != null && " · " + money(entry.price)}</span>
          <strong>{entry.delta===0?"—":(entry.delta > 0 ? "+" : "")+weight(entry.delta)}</strong>
        </div>)}
        {movements.length > limit && <Action onClick={() => setLimit(limit + 20)}>Afficher la suite</Action>}
      </div>
    </>}
  </div>;
}

function initialForm(db, modelId, versionId, job, prev) {
  const suggested = job?.name && db.models.find(m => m.name.toLowerCase() === job.name.toLowerCase());
  const model = db.models.find(m => m.id === (prev?.modelId || modelId)) || suggested;
  const s = prev?.s;
  const rows = prev?.allocations?.length ? prev.allocations : [{ ...blankRow(), g: prev?.g ?? "" }];
  return {
    ...prev, modelId: model?.id ?? (job || !db.models.length ? "" : "?"),
    versionId: prev?.versionId || versionId || model?.versions[0]?.id || "",
    date: prev?.date || asDate(job?.firstSeen || job?.lastSeen), name: job?.name || "",
    time: prev?.time ?? (job?.firstSeen ? localTime(job.firstSeen) : ""),
    machine: prev?.machine || "", plate: prev?.plate || "",
    status: prev?.status ?? (job?.state === "CANCELLED" ? "cancelled" : job?.state === "FAILED" ? "failed" : job && job.state !== "FINISH" ? "" : "success"),
    qty: prev?.qty ?? (job ? "" : 1), rows,
    hours: s == null ? "" : Math.floor(s / 3600),
    minutes: s == null ? "" : Math.floor(s / 60) % 60,
    seconds: s == null ? "" : s % 60
  };
}
function duration(s) {
  if (s == null) return "—";
  return [Math.floor(s/3600) + " h", Math.floor(s/60) % 60 + " min", s % 60 + " s"].join(" ");
}

export function Record({ db, save, notify, close, modelId, versionId, job, editId }) {
  const prev = db.prints.find(p => p.id === editId);
  const [form,set] = useState(() => initialForm(db, modelId, versionId, job, prev));
  const [deleting, setDeleting] = useState(false);
  const { busy, error, setError, commit } = useStore(save, notify);
  const model = db.models.find(m => m.id === form.modelId);
  const meta = model?.versions.find(v => v.id === form.versionId)?.meta;
  const observations = React.useMemo(() => attempts(db).filter(j => j.pending), [db]);
  const duplicate = job?.id && [...db.prints, ...(db.journal ?? [])].some(p => p.jobId === job.id && p.id !== editId);
  const update = fields => {
    setError("");
    setDeleting(false);
    set(old => ({ ...old, ...fields }));
  };
  const control = key => ({ value: form[key], onChange: v => update({ [key]: v }) });
  const updateRow = (i, fields) => update({ rows: form.rows.map((r,j) => i === j ? { ...r, ...fields } : r) });
  const spools = db.spools.filter(s => !s.unweighed && !s.incoming && (!s.archived || prev?.allocations?.some(a => a.spoolId === s.id)));
  const available = s => s.remaining + (prev?.allocations?.find(a => a.spoolId === s.id)?.g || 0);
  let result;
  try { result = evaluate(db, form, prev); } catch { /* Show incomplete values until submission. */ }
  const impact = result?.allocations?.filter(a => a.spoolId && a.g > 0) || [];
  const fallback = result?.filamentEstimated;
  const estimatedPower = result?.estimatedKwh != null;

  return <form className="st-ui st-form st-record" onSubmit={event => {
    event.preventDefault();
    if (deleting || duplicate) return;
    commit(() => storePrint(db, form, editId, job), close, prev ? "Impression mise à jour" : "Impression enregistrée");
  }}>
    <h2>{prev ? "Modifier l’impression" : "Enregistrer une impression"}</h2>
    {job && <p className="st-hint">Relevé de l’imprimante · {job.name || "Sans titre"}. Vérifie le modèle et les mesures avant de confirmer.</p>}
    <Notice>{duplicate && "Cette impression a déjà été importée."}</Notice>
    {!job && !prev?.jobId && observations.length > 0 && <Field label="Associer un relevé local">
      <select value={form.jobId || ""} onChange={e => update({jobId:e.target.value})}>
        <option value="">Aucun</option>
        {observations.map(r => <option key={r.jobId} value={r.jobId}>{day(r.date)} · {r.time} · {r.title}</option>)}
      </select>
    </Field>}
    <div className="st-grid st-pair">
      <Field label="Modèle">
        <select value={form.modelId} onChange={event => {
          const selected = db.models.find(m => m.id === event.target.value);
          update({ modelId: event.target.value, versionId: selected?.versions[0]?.id || "" });
        }}>
          <option value="?" disabled>Choisir un modèle</option>
          <option value="">+ Nouveau modèle externe</option>
          {db.models.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
        </select>
      </Field>
      {!form.modelId ? <Input label="Nom du modèle externe" required type="text" {...control("name")}/> :
        <Field label="Version"><select disabled={!model} value={form.versionId} onChange={e => update({versionId:e.target.value})}>
          {!model && <option value="">—</option>}
          {model?.versions.map(v => <option key={v.id} value={v.id}>{v.label}</option>)}
        </select></Field>}
    </div>
    <div className="st-grid st-trio">
      <Input label="Date d’impression" type="date" required max={today()} {...control("date")}/>
      <Input label="Heure (Paris)" type="time" {...control("time")}/>
      <Input label="Repère machine" type="text" {...control("machine")}/>
      <Input label="Plateau" type="text" {...control("plate")}/>
      <Field label="Résultat"><select required value={form.status} onChange={e => update({status:e.target.value})}>
        {!form.status && <option value="">Choisir le résultat</option>}
        {Object.entries(statusLabel).map(([v,label]) => <option key={v} value={v}>{label}</option>)}
      </select></Field>
      <Input label={form.status === "success" ? "Pièces réussies" : "Pièces lancées"} min="1" step="1" required {...control("qty")}/>
    </div>
    {(meta?.s != null || meta?.g != null) && <p className="st-estimate">Estimation du plateau sélectionné · {duration(meta.s)} · {weight(meta.g)}</p>}
    <div className="st-section">
      <h3>Mesures réelles</h3>
      <p className="st-hint">Saisis les totaux de l’impression, toutes pièces comprises. Laisse les mesures inconnues vides.</p>
    </div>
    <div className="st-grid st-time">
      <Input label="Heures" step="1" {...control("hours")}/>
      <Input label="Minutes" step="1" max="59" {...control("minutes")}/>
      <Input label="Secondes" step="1" max="59" {...control("seconds")}/>
      <Input label="Énergie (kWh)" {...control("kwh")}/>
      <Input label="Longueur (m)" {...control("m")}/>
    </div>
    <div className="st-section">
      <h3>Filaments consommés</h3>
      <p className="st-hint">Inclure les purges et les supports. Seules les bobines sélectionnées seront débitées, même en cas d’échec.</p>
    </div>
    {db.spools.some(s=>!s.archived && !s.incoming && s.unweighed) && <p className="st-hint">Pour débiter une bobine sans poids connu, renseigne d’abord son poids dans Filaments.</p>}
    {form.rows.map((row, i) => <div key={i} className="st-row">
      <Field label={"Bobine " + (i+1)}>
        <select value={row.spoolId} onChange={e => updateRow(i, { spoolId:e.target.value, material:"" })}>
          <option value="">Hors stock</option>
          {spools.map(s => <option key={s.id} value={s.id} disabled={form.rows.some((r,j) => j !== i && r.spoolId === s.id)}>
            {[title(s), weight(available(s)),day(s.date)].filter(Boolean).join(" · ")}
          </option>)}
        </select>
      </Field>
      <Input label="Poids (g)" value={row.g} required={!!row.spoolId || form.rows.length > 1} onChange={v => updateRow(i,{g:v})} />
      {form.rows.length > 1 && <Action className="st-icon" aria-label={"Retirer la ligne " + (i+1)} icon={X}
        onClick={() => update({rows:form.rows.filter((_,j) => j !== i)})}/>}
      {!row.spoolId && <Input label="Matière et couleur hors stock" className="st-other" type="text" value={row.material}
        placeholder="Facultatif" onChange={v => updateRow(i,{material:v})}/>}
    </div>)}
    <div className="st-line">
      {form.rows.length <= spools.length && <Action icon={Plus} onClick={() => {
        const s = spools.find(s => !form.rows.some(r => r.spoolId === s.id));
        update({ rows: [...form.rows, { ...blankRow(), spoolId:s?.id || "" }] });
      }}>Autre filament</Action>}
      <span className="st-hint">Total · {weight(result?.g)}</span>
    </div>
    <details className="st-details" open={prev && (prev.waste != null || prev.purge != null || prev.supports != null) || undefined}>
      <summary>Déchets et notes</summary>
      <div className="st-grid st-trio">
        <Input label="Déchets totaux (g)" {...control("waste")} />
        <Input label="Dont purges (g)" {...control("purge")} />
        <Input label="Dont supports (g)" {...control("supports")} />
      </div>
      <Field label="Note"><textarea maxLength={1000} rows="2" value={form.note || ""} onChange={e => update({note:e.target.value})}/></Field>
    </details>
    <section className="st-bill">
      <div className="st-line"><span>Filament {fallback && "· tarif par défaut"}</span><strong>{money(result?.filamentCost)}</strong></div>
      <div className="st-line"><span>Électricité {estimatedPower && "· " + format(result.estimatedKwh, 4) + " kWh estimés"}</span><strong>{money(result?.energyCost)}</strong></div>
      <div className="st-line st-total"><span>{result?.costEstimated ? "Coût estimé" : "Coût calculé"}</span><strong>{money(result?.cost)}</strong></div>
      {result?.cost == null && <p className="st-hint">Le coût total nécessite le poids, les tarifs et l’énergie mesurée ou calculée à partir de la durée et de la puissance.</p>}
      {prev && <p className="st-hint">Les tarifs enregistrés avec l’impression sont conservés. Le stock est ajusté de la différence.</p>}
      {!!impact.length && <p className="st-hint">Bobines après confirmation · {impact.map(a => {
        const s = spools.find(s => s.id === a.spoolId);
        return (a.colorName || a.color) + " " + weight(available(s)-a.g);
      }).join(" · ")}</p>}
    </section>
    <Notice>{error}</Notice>
    {deleting ? <div>
      <p className="st-hint">Supprimer cette impression de l’historique et restituer les quantités à chaque bobine ?</p>
      <div className="st-end">
        <Action onClick={() => setDeleting(false)}>Conserver</Action>
        <Action className="st-primary" icon={Trash2} disabled={busy} onClick={() =>
          commit(() => removePrint(db, editId), close, "Impression supprimée et stock ajusté")}>Supprimer</Action>
      </div>
    </div> : <div className="st-end">
      {prev && <Action className="st-remove" icon={Trash2} onClick={() => setDeleting(true)} disabled={busy}>Supprimer</Action>}
      <Action onClick={close}>Annuler</Action>
      <Action type="submit" className="st-primary" icon={Check} disabled={busy || !!duplicate || form.modelId === "?"}>
        {busy ? "Enregistrement…" : prev ? "Enregistrer" : "Confirmer"}
      </Action>
    </div>}
  </form>;
}
