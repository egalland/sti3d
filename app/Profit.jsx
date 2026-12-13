"use client";
import React, { useState } from "react";
import { ChevronDown, CircleHelp, Save, SlidersHorizontal } from "lucide-react";
import { fallbackCosts, readCosts, simulate } from "./profit.js";
import "./profit.css";

const format = (n, digits = 2) => n.toLocaleString("fr-FR", { maximumFractionDigits: digits });
const money = n => (Math.abs(n) < .0000001 ? 0 : n).toLocaleString("fr-FR", { style: "currency", currency: "EUR" });
const date = d => new Date(d).toLocaleDateString("fr-FR", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" });
const groups = [
  ["Machine et matière", [
    ["kg", "Filament", "€/kg"],
    ["kwh", "Électricité", "€/kWh"],
    ["watts", "Puissance moyenne", "W"],
    ["machine", "Achat machine", "€", "Facultatif"],
    ["lifetime", "Amortissement", "h"],
    ["maintenance", "Maintenance et usure", "€/h"],
    ["loss", "Plateaux perdus", "%"],
  ]],
  ["Vente et préparation", [
    ["fee", "Frais variables", "%"],
    ["fixed", "Frais fixes", "€/vente"],
    ["pack", "Emballage", "€/pièce"],
    ["labour", "Main-d’œuvre", "€/pièce"],
  ]],
];

function Numeric({ label, unit, value, onChange, integer = false, hint = "" }) {
  return <label className="pf-input">
    <span>{label}</span>
    <div>
      <input type="number" step={integer ? 1 : "any"} min={integer ? 1 : 0} inputMode={integer ? "numeric" : "decimal"}
        value={value ?? ""} placeholder={hint} onChange={event => onChange(event.target.value)} />
      <span>{unit}</span>
    </div>
  </label>;
}

function Dropdown({ label, value, change, children }) {
  return <label className="pf-input">
    <span>{label}</span>
    <div><select value={value} onChange={event => change(event.target.value)}>{children}</select><ChevronDown size={16} /></div>
  </label>;
}

function inputs(source = {}, measured = false) {
  return {
    grams: source.g ?? "",
    minutes: source.s ? Number((source.s / 60).toFixed(6)) : "",
    batch: source.qty ?? 1,
    energy: measured ? source.kwh ?? "" : "",
  };
}

function Split({ result: r, quantity, settings, hasEnergy, sale }) {
  const segments = [
    ["Filament", r.filament],
    ["Électricité", r.electricity],
    ["Amortissement", r.amortization],
    ["Maintenance", r.maintenance],
    ["Emballage", r.packaging],
    ["Main-d’œuvre", r.labour],
    ["Frais fixes", r.fixedFees],
    ["Frais variables", r.variableFees],
  ];
  return <section className="pf-box pf-results" aria-live="polite">
    <div className="pf-price">
      <span>Prix conseillé par pièce</span>
      <strong>{money(r.suggested)}</strong>
      <p>Pour une marge de {format(Number(settings.margin))} % sur le prix de vente.</p>
    </div>
    <div className="pf-grid pf-figures">
      <div><span>Coût de revient / pièce</span><strong>{money(r.unitCost)}</strong></div>
      <div><span>Bénéfice net / pièce</span><strong>{money(r.netPerPiece)}</strong></div>
      <div><span>Bénéfice / heure</span><strong>{money(r.perHour)}</strong></div>
      <div><span>Marge estimée</span><strong>{r.margin === null ? "—" : format(r.margin) + " %"}</strong></div>
    </div>
    <h3>Série de {format(Number(quantity), 0)} pièce{Number(quantity) === 1 ? "" : "s"}</h3>
    <p>{format(r.plates)} plateau{r.plates === 1 ? "" : "x"} · {format(r.hours)} h · {format(r.kg, 3)} kg · {format(r.energy, 3)} kWh</p>
    {r.surplus > 0 && <p>{format(r.surplus)} pièce{r.surplus === 1 ? "" : "s"} en surplus, sans recette associée.</p>}
    {r.runs > r.plates && <p>En moyenne, {format(r.runs)} plateaux à lancer avec les pertes.</p>}
    <dl className="pf-costs">
      <div className="pf-sum"><dt>Ventes à {money(r.price)}{!sale ? " · prix conseillé" : ""}</dt><dd>{money(r.revenue)}</dd></div>
      {segments.map(([label, total]) => <div key={label}><dt>{label}</dt><dd>{label === "Amortissement" && settings.machine == null ? "Non inclus" : money(total)}</dd></div>)}
      <div className="pf-sum"><dt>Coût total estimé</dt><dd>{money(r.costTotal)}</dd></div>
      <div className="pf-net"><dt>Bénéfice net estimé</dt><dd>{money(r.net)}</dd></div>
    </dl>
    <p>Seuil de rentabilité par pièce <b>{money(r.breakEven)}</b>.</p>
    <p>{hasEnergy ? "Énergie extrapolée à partir des kWh du plateau." : "Énergie estimée à partir de la puissance moyenne."} {settings.machine == null && "Renseigne le prix de la machine pour inclure son amortissement."}</p>
  </section>;
}

export default function Profit({ db, save, notify }) {
  const firstModel = db.models.find(m => m.versions.some(v => v.meta?.s && v.meta?.g)) ?? db.models[0];
  const initialVersion = firstModel?.versions.find(v => v.meta?.s && v.meta?.g) ?? firstModel?.versions[0];
  const [modelId, setModelId] = useState(firstModel?.id ?? "");
  const [versionId, setVersionId] = useState(initialVersion?.id ?? "");
  const [basis, setBasis] = useState(initialVersion ? "slice" : "manual");
  const [run, setRun] = useState(() => ({ ...inputs(initialVersion?.meta), quantity: 1, sale: "" }));
  const [cost, setCost] = useState(() => ({ ...fallbackCosts, ...db.settings }));
  const [pending, setPending] = useState(false);
  const model = db.models.find(m => m.id === modelId);
  const version = model?.versions.find(v => v.id === versionId);
  const jobs = db.prints.filter(j => j.status === "success" && j.modelId === modelId && j.versionId === versionId)
    .sort((a, b) => b.date.localeCompare(a.date));
  const result = simulate(cost, run);
  const params = readCosts(cost);
  function chooseVersion(v) {
    setVersionId(v?.id ?? "");
    setBasis(v ? "slice" : "manual");
    setRun(old => ({ ...old, ...inputs(v?.meta) }));
  }
  function chooseModel(id) {
    setModelId(id);
    chooseVersion(db.models.find(m => m.id === id)?.versions[0]);
  }
  function chooseBasis(source) {
    setBasis(source);
    if (source === "manual") return;
    const job = jobs.find(j => j.id === source);
    setRun(old => ({ ...old, ...inputs(job ?? version?.meta, !!job) }));
  }
  function setRunValue(key, value, editSource = false) {
    if (editSource) setBasis("manual");
    setRun(old => ({ ...old, [key]: value }));
  }
  function setCostValue(key, value) { setCost(old => ({ ...old, [key]: value })); }
  async function persist() {
    if (pending || params.error) return;
    setPending(true);
    try {
      if (await save({ ...db, settings: { ...db.settings, ...params.values } })) notify("Paramètres de calcul enregistrés.");
    } catch { notify("Impossible d’enregistrer les paramètres."); }
    finally { setPending(false); }
  }
  return <div className="pf-wrap">
    <div className="pf-layout">
      <div className="pf-stack">
        <section className="pf-box">
          <h2>Simulation Etsy</h2>
          <p>Les résultats sont des estimations. Modifie les valeurs pour tester un autre prix ou une série.</p>
          <div className="pf-grid pf-fields">
            <Dropdown label="Modèle" value={modelId} change={chooseModel}>
              <option value="">Saisie libre</option>
              {db.models.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
            </Dropdown>
            {model?.versions.length > 0 && <Dropdown label="Version" value={versionId} change={id => chooseVersion(model.versions.find(v => v.id === id))}>
              {model.versions.map(v => <option key={v.id} value={v.id}>{v.label}</option>)}
            </Dropdown>}
          </div>
          {version && <Dropdown label="Source des valeurs du plateau" value={basis} change={chooseBasis}>
            <option value="slice">Estimation du trancheur</option>
            {jobs.map((j, i) => <option key={j.id} value={j.id}>Impression du {date(j.date)} · {j.s ? format(j.s / 60) + " min" : "durée inconnue"} · {j.g ? format(j.g) + " g" : "poids inconnu"} · n° {i + 1}</option>)}
            <option value="manual">Saisie personnalisée</option>
          </Dropdown>}
          <div className="pf-grid pf-fields">
            <Numeric label="Durée du plateau" unit="min" value={run.minutes} onChange={v => setRunValue("minutes", v, true)} />
            <Numeric label="Filament du plateau" unit="g" value={run.grams} onChange={v => setRunValue("grams", v, true)} />
            <Numeric label="Énergie du plateau" unit="kWh" hint="Automatique" value={run.energy} onChange={v => setRunValue("energy", v, true)} />
            <Numeric label="Pièces par plateau" unit="pièces" integer value={run.batch} onChange={v => setRunValue("batch", v, true)} />
            <Numeric label="Quantité à vendre" unit="pièces" integer value={run.quantity} onChange={v => setRunValue("quantity", v)} />
            <Numeric label="Marge visée" unit="%" value={cost.margin} onChange={v => setCostValue("margin", v)} />
          </div>
          <Numeric label="Prix de vente par pièce à tester" unit="€" value={run.sale} hint="Utiliser le prix conseillé" onChange={v => setRunValue("sale", v)} />
          <p className="pf-tip"><CircleHelp size={17} />Vérifie le nombre de pièces par plateau. Le poids comprend supports et purges. Un champ d’énergie vide utilise la puissance moyenne.</p>
        </section>
        <section className="pf-box pf-rates">
          <h2><SlidersHorizontal size={19} /> Paramètres de calcul</h2>
          <p>Les tarifs sont indicatifs. L’enregistrement actualise aussi les réglages de l’atelier.</p>
          {groups.map(([group, fields]) => <div key={group}>
            <h3>{group}</h3>
            <div className="pf-grid pf-fields">
              {fields.map(([key, label, unit, hint]) => <Numeric key={key} label={label} unit={unit} hint={hint} value={cost[key]} onChange={value => setCostValue(key, value)} />)}
            </div>
          </div>)}
          {params.error && <p role="alert">{params.error}</p>}
          <button type="button" className="pf-save" disabled={pending || !!params.error} onClick={persist}><Save size={16} />{pending ? "Enregistrement…" : "Enregistrer les paramètres"}</button>
        </section>
        <section className="pf-box pf-method">
          <h2>Hypothèses de la simulation</h2>
          <p>Chaque pièce vendue correspond à une vente. Le prix conseillé couvre les charges saisies et la marge visée, exprimée en pourcentage du prix de vente. Il est arrondi au centime supérieur.</p>
          <p>La simulation compte des plateaux entiers et répartit les coûts sur les pièces vendues. Un plateau perdu consomme autant qu’un plateau réussi. L’amortissement est linéaire selon les heures machine.</p>
          <p>Le bénéfice est calculé après les seuls frais saisis. Adapte les frais à tes ventes et ajoute si nécessaire les frais d’expédition, cotisations et taxes à tes hypothèses.</p>
        </section>
      </div>
      {result.error ? <section className="pf-box pf-results" aria-live="polite"><h2>Calcul estimatif</h2><p>{result.error}</p></section> :
        <Split result={result} quantity={run.quantity} settings={params.values} hasEnergy={run.energy !== ""} sale={run.sale} />}
    </div>
  </div>;
}
