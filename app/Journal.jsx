"use client";
import React, { useMemo, useState } from "react";
import { Check, Import, Pencil, Plus, Search, Settings2, Trash2 } from "lucide-react";
import { unit } from "./data.js";
import { parisDate } from "./metrics.js";
import { attempts, clock, csvHeader, entry, figure, isDone, labels, mergeRows, origins, parseCSV, summary } from "./journal.js";
import "./journal.css";

const price = n => n == null ? "—" : n.toLocaleString("fr-FR", {
  style: "currency", currency: "EUR", maximumFractionDigits: n > 0 && n < 0.01 ? 5 : 2
});
const date = d => d.split("-").reverse().join("/");
const normalize = s => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const count = n => n + (n === 1 ? " tâche" : " tâches");
const fields = { query: "", status: "", from: "", to: "", machine: "", origin: "", order: "new" };

function Tile({ name, value, children }) {
  return <section><span>{name}</span><strong>{value}</strong><small>{children}</small></section>;
}

function Totals({ rows, settings }) {
  const t = summary(rows, settings);
  const successes = summary(t.jobs.filter(r => r.status === "success"), settings);
  const cancelled = summary(t.jobs.filter(r => r.status === "cancelled"), settings);
  const total = t.jobs.length;
  const partial = t.complete.count !== total || !total;
  const rounded = t.rounded.count;
  return <>
    <div className="jr-kpis" aria-live="polite">
      <Tile name="Tâches terminées" value={total}>{t.success} réussites · {t.cancelled} annulations · {t.failed} échecs</Tile>
      <Tile name={rounded ? t.measured.count ? "Durées mesurées et affichées" : "Durées affichées" : "Durées mesurées"} value={clock(t.elapsed.total)}>
        {t.measured.count} mesurées · {rounded} affichées · {total - t.elapsed.count} inconnues
      </Tile>
      <Tile name="Filament mesuré" value={unit(t.grams.total, "g")}>{t.grams.count} sur {count(total)} renseignées</Tile>
      <Tile name={partial ? "Sous-total estimé" : "Coût calculé ou estimé"} value={price(t.subtotal.total)}>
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
    <p className="jr-note">Les totaux excluent les tâches en cours et à vérifier. Les durées affichées peuvent être arrondies. Une mesure remplace la durée affichée. Les coûts utilisent les valeurs disponibles et les tarifs des réglages. Un tiret indique une valeur inconnue.</p>
  </>;
}

function Attempt({ row, db, editJournal, record, openModel }) {
  const r = figure(row, db.settings);
  const model = db.models.find(m => m.id === r.modelId);
  const done = isDone(r);
  const status = r.pending ? "À vérifier" : labels[r.status];
  const edit = () => r.origin === "catalog" ? record(r.modelId, r.versionId, r.id) : editJournal(row);
  return <article className="jr-row">
    <div className="jr-date"><b>{date(r.date)}</b><small>{r.time || "Heure inconnue"}</small></div>
    <div className="jr-object">
      <button onClick={edit}>{r.title}</button>
      <small>{origins[r.origin]} · {r.machine ? "Repère " + r.machine : "Machine non précisée"} · Plateau {r.plate || "—"}</small>
      {model && <button className="jr-link" onClick={() => openModel(model.id,"Historique")}>{model.name}</button>}
      {r.makerworld && <a className="jr-link" href={r.makerworld} rel="noreferrer" target="_blank">Voir sur MakerWorld</a>}
      {r.material && <small>{r.material}</small>}
      {r.note && <small>{r.note}</small>}
    </div>
    <div className="jr-status"><b data-state={r.pending ? "unknown" : r.status}>{status}</b>
      {r.pending && <small>{labels[r.status]} au relevé</small>}
      {r.suggested && <small>Relevé · {labels[r.suggested]} à confirmer</small>}
      {!r.suggested && !r.pending && r.status === "printing" && <small>Au dernier relevé</small>}
      {r.qty != null && <small>{r.qty} pièce{r.qty > 1 ? "s" : ""}</small>}
    </div>
    <div><b>{clock(done ? r.elapsed : r.estimatedS ?? r.plannedS)}</b>
      <small>{done && r.s != null ? "Mesurée" : !done && (r.estimatedS != null || r.plannedS != null) ? "Prévue" : r.display ? "Affichée" : "Durée inconnue"}</small>
      {r.display && <small>Source · {r.display}</small>}
      {r.plannedDisplay && <small>Prévision affichée · {r.plannedDisplay}</small>}
      {done && r.estimatedS != null && <small>Prévue · {clock(r.estimatedS)}</small>}
      {r.pending && <small>{unit(r.observed, "min")} observées</small>}
    </div>
    <div><b>{unit(r.g ?? r.estimatedG,"g")}</b>
      <small>{r.g != null ? "Mesuré" : r.estimatedG != null ? "Estimé" : "Poids inconnu"}</small>
      {r.g != null && r.estimatedG != null && <small>Estimé · {unit(r.estimatedG,"g")}</small>}
    </div>
    <div><b>{done ? price(r.subtotal) : "—"}</b>
      <small>{!done ? "Hors bilan" : r.subtotal == null ? "Coût inconnu" : r.cost == null ? "Partiel · estimé" : r.costEstimated ? "Estimé" : "Calculé"}</small>
      {done && r.energyCost != null && <small>Élec. {price(r.energyCost)}</small>}
      {done && r.filamentCost != null && <small>Matière {price(r.filamentCost)}</small>}
    </div>
    <button className="icon jr-edit" aria-label={"Modifier " + r.title} onClick={edit}><Pencil size={17}/></button>
  </article>;
}

export default function Journal({ db, importJournal, editJournal, settings, record, openModel }) {
  const [filter, set] = useState(fields);
  const [limit, setLimit] = useState(50);
  const all = useMemo(() => attempts(db), [db]);
  const machines = [...new Set(all.map(j => j.machine).filter(Boolean))].sort();
  const search = normalize(filter.query.trim());
  const rows = all.filter(r =>
    (!filter.status || (r.pending ? "unknown" : r.status) === filter.status) &&
    (!filter.machine || filter.machine === r.machine) &&
    (!filter.origin || filter.origin === r.origin) &&
    (!filter.from || r.date >= filter.from) && (!filter.to || r.date <= filter.to) &&
    (!search || normalize([r.title, r.machine, r.plate, r.note, r.material, origins[r.origin]].join(" ")).includes(search)));
  if (filter.order === "old") rows.reverse();
  const input = k => ({ value: filter[k], onChange: e => { set({ ...filter, [k]: e.target.value }); setLimit(50); } });
  const stats = rows.filter(isDone).length;
  return <div className="jr">
    <div className="jr-bar">
      <p><b>{count(rows.length)}</b> · {rows.filter(j => j.status === "printing" && !j.pending).length} en cours · {rows.length - stats} hors bilan</p>
      <div>
        <button className="btn" onClick={settings} title="Tarifs et consommation" aria-label="Tarifs et consommation"><Settings2 size={17}/></button>
        <button className="btn" onClick={() => importJournal()}><Import size={17}/>CSV</button>
        <button className="btn" onClick={() => record()}>Avec stock</button>
        <button className="btn primary" onClick={() => editJournal()}><Plus size={17}/>Tâche</button>
      </div>
    </div>
    <Totals rows={rows} settings={db.settings}/>
    <div className="jr-filters">
      <label className="jr-search"><span><Search size={16}/> Rechercher</span><input type="search" placeholder="Titre, plateau, matière…" {...input("query")}/></label>
      <label>Du<input type="date" {...input("from")}/></label>
      <label>Au<input type="date" {...input("to")}/></label>
      <label>Statut<select {...input("status")}><option value="">Tous</option>{Object.entries(labels).map(([v,s]) => <option key={v} value={v}>{s}</option>)}</select></label>
      <label>Repère<select {...input("machine")}><option value="">Tous</option>{machines.map(s => <option key={s}>{s}</option>)}</select></label>
      <label>Origine<select {...input("origin")}><option value="">Toutes</option>{Object.entries(origins).map(([v,s]) => <option key={v} value={v}>{s}</option>)}</select></label>
      <label>Ordre<select {...input("order")}><option value="new">Récentes</option><option value="old">Anciennes</option></select></label>
      <button className="jr-link" onClick={() => set(fields)}>Réinitialiser</button>
    </div>
    {filter.from && filter.to && filter.from > filter.to && <p role="alert">La fin de période précède le début.</p>}
    <div className="jr-table">
      <div className="jr-row jr-header"><span>Date et heure</span><span>Tâche et plateau</span><span>Statut</span><span>Durée</span><span>Filament</span><span>Coût</span><span/></div>
      {rows.slice(0,limit).map(r => <Attempt key={r.origin + r.id} row={r} db={db} editJournal={editJournal} record={record} openModel={openModel}/>)}
      {!rows.length && <p className="jr-empty">{all.length ? "Aucune tâche pour ces filtres." : "Ajoute une tâche ou importe ton historique CSV."}</p>}
    </div>
    {rows.length > limit && <button className="btn" onClick={() => setLimit(limit + 50)}>Afficher la suite</button>}
    <p className="jr-note">Les repères distinguent les libellés de machine dans les relevés. Ils ne permettent pas de compter les imprimantes. Le suivi local dépend du fichier choisi dans <a href="#printer">Imprimante</a>.</p>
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

export function JournalEdit({ db, row, close, save, notify }) {
  const prev = row?.pending ? null : row;
  const [form,set] = useState(() => ({
    date: parisDate(), origin: "manual", status: "unknown", ...row, pending:false, actual: row?.s == null ? "" : clock(row.s),
    forecast: row?.estimatedS == null ? "" : clock(row.estimatedS)
  }));
  const [error, fail] = useState("");
  const [busy, lock] = useState(false);
  const [deleting, remove] = useState(false);
  const available = useMemo(() => attempts(db).filter(j => j.pending && j.jobId !== form.jobId), [db,form.jobId]);
  const input = (name,label,props) => <Field {...{ name,label,form,set }} {...props}/>;
  const select = k => choice(form,set,k);
  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    lock(true); fail("");
    try {
      let next;
      if (deleting && prev) next = { ...db, journal: db.journal.filter(j => j.id !== prev.id) };
      else {
        const r = entry(form);
        const result = mergeRows(db,[r],prev?.id);
        if (!result.added) throw Error("Tâche déjà présente. Modifie la ligne existante.");
        next = result.db;
      }
      if (await save(next)) { close(); notify(deleting ? "Tâche supprimée" : "Journal enregistré"); }
    } catch (e) { fail(e.message); }
    finally { lock(false); }
  }
  return <form className="jr-dialog" onSubmit={submit}>
    <h2>{row?.pending ? "Vérifier le relevé" : prev ? "Modifier la tâche" : "Nouvelle tâche"}</h2>
    <p className="jr-note">Saisie sans mouvement de stock. Laisse les mesures inconnues vides. Les tarifs des réglages s’appliquent aux estimations.</p>
    {row?.pending && <p className="jr-note">L’heure correspond à la première observation. Si cette impression existe déjà, ferme cette fenêtre et associe le relevé depuis la tâche existante.</p>}
    {row?.suggested && <button className="btn" type="button" onClick={() => set({...form,status:row.suggested})}>Appliquer le statut du relevé · {labels[row.suggested]}</button>}
    {input("title","Titre",{required:true})}
    <div className="jr-edit-grid">
      <label>Statut<select {...select("status")}>{Object.entries(labels).map(([k,v]) => <option key={k} value={k}>{v}</option>)}</select></label>
      <label>Origine<select {...select("origin")}>{Object.entries(origins).filter(([k]) => k !== "catalog" && (k !== "lan" || form.jobId)).map(([k,v]) => <option key={k} value={k}>{v}</option>)}</select></label>
      {input("date","Date",{type:"date",required:true})}{input("time","Heure (Paris)",{type:"time"})}
      {input("machine","Repère machine")}{input("plate","Plateau")}
      <label>Modèle<select {...select("modelId")}><option value="">Hors collection</option>{db.models.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}</select></label>
      {input("makerworld","Lien MakerWorld",{type:"url",placeholder:"https://makerworld.com/…"})}
      {isDone(form) ? input("display","Durée finale affichée",durationInput) : input("plannedDisplay","Prévision affichée",durationInput)}
      {input("actual","Durée réelle mesurée",durationInput)}
      {input("forecast","Durée estimée",durationInput)}{input("estimatedG","Poids estimé (g)",number)}
      {input("g","Poids mesuré (g)",number)}{input("kwh","Électricité mesurée (kWh)",number)}
      {input("qty","Nombre de pièces",{...number,step:1,min:1})}{input("material","Matière et couleurs")}
    </div>
    {available.length > 0 && !form.jobId && <label>Associer une observation locale<select {...select("jobId")}><option value="">Aucune</option>
      {available.map(j => <option key={j.id} value={j.jobId}>{date(j.date)} · {j.time} · {j.title}</option>)}
    </select></label>}
    {form.jobId && !row?.pending && <p className="jr-note">Relevé associé · <button type="button" className="jr-link" onClick={() => set({ ...form, jobId:null, origin:form.origin === "lan" ? "manual" : form.origin })}>Dissocier</button></p>}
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
    try { return mergeRows(db,parseCSV(raw)); }
    catch (e) { return { error:e.message }; }
  },[db,raw]);
  async function confirm() {
    if (!preview?.added || busy) return;
    lock(true);
    try {
      if (await save(preview.db)) {
        close(); location.hash = "journal"; notify(count(preview.added) + " ajoutées au journal");
      }
    } finally { lock(false); }
  }
  return <div className="jr-dialog">
    <h2>Importer un historique</h2>
    <p className="jr-note">Choisis un CSV UTF-8 séparé par des points-virgules ou colle ses lignes. Les tâches existantes sont conservées. Aucune bobine ne sera débitée.</p>
    <input type="file" accept=".csv,text/csv" aria-label="Historique CSV" onChange={e => read(e.target.files[0])}/>
    <label>Texte CSV<textarea rows={7} placeholder={csvHeader} value={raw} onChange={e => { request.current++; fail(""); set(e.target.value); }}/></label>
    <details><summary>Format du fichier</summary>
      <p className="jr-note">{csvHeader}</p>
      <p className="jr-note">Date AAAA-MM-JJ, heure HH:MM. Colonnes facultatives · duree_estimee, poids_estime_g, duree_reelle, poids_reel_g, kwh, quantite, matiere, makerworld, note.</p>
    </details>
    {(error || preview?.error) && <p role="alert">{error || preview.error}</p>}
    {preview?.db && <p>{count(preview.added)} à ajouter · {preview.skipped} doublons ignorés</p>}
    <div className="jr-actions"><button className="btn" onClick={close}>Annuler</button>
      <button className="btn primary" disabled={!preview?.added || busy} onClick={confirm}>Importer</button></div>
  </div>;
}
