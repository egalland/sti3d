"use client";
import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Box, CalendarDays, ChevronLeft, ChevronRight, Clock3, Coins, Euro, Gauge,
  Layers3, Plus, Printer, Settings2, Timer, Zap,
} from "lucide-react";
import { calendar, chartWindow, known, parisDate, periods, production } from "./metrics.js";
import { clock } from "./journal.js";
import "./stats.css";

const format = (n, decimals = 1) => known(n) ? n.toLocaleString("fr-FR", { maximumFractionDigits: decimals }) : "—";
const euros = n => known(n) ? n.toLocaleString("fr-FR", { style: "currency", currency: "EUR" }) : "—";
const percent = n => known(n) ? format(n) + " %" : "—";
const date = (d, parts = { day: "numeric", month: "short", year: "numeric" }) =>
  new Date(d).toLocaleDateString("fr-FR", { timeZone: "UTC", ...parts });
const prints = n => format(n) + " impression" + (n === 1 ? "" : "s");
const pieces = n => format(n) + " pièce" + (n === 1 ? "" : "s");
const pair = (a, b) => a === b ? date(a) : date(a) + " – " + date(b);
const duration = s => {
  if (!known(s)) return "—";
  if (s < 60) return format(s, 0) + " s";
  const m = Math.round(s / 60);
  return m < 60 ? m + " min" : format(Math.floor(m / 60)) + " h " + String(m % 60).padStart(2, "0");
};
const units = (n, symbol, decimals = 2) => known(n) ? format(n, decimals) + " " + symbol : "—";
const energy = n => units(n, "kWh", 3);
const unitsByMetric = {
  jobs: { label: "Impressions", scale: 1, format: prints, precision: 0 },
  displayedS: { label: "Durées affichées (h)", scale: 3600, format: clock, precision: 2 },
  s: { label: "Temps réel (h)", scale: 3600, format: duration, precision: 2 },
  g: { label: "Filament (g)", scale: 1, format: n => units(n, "g"), precision: 1 },
  cost: { label: "Coût calculé (€)", scale: 1, format: euros, precision: 2 },
  kwh: { label: "Énergie mesurée (kWh)", scale: 1, format: energy, precision: 3 },
};
const jobStates = { success: "Réussie", failed: "Échouée", cancelled: "Annulée" };
function coverage(stat, total, fullText) {
  if (!total) return fullText;
  return stat.count === total ? fullText : stat.count + " sur " + prints(total);
}

function Indicator({ icon: Icon, label, value, note }) {
  return <section className="st-kpi">
    <div><Icon size={17} strokeWidth={1.8} /><span>{label}</span></div>
    <strong>{value}</strong><small>{note}</small>
  </section>;
}

function Summary({ history: h, machine, onSettings }) {
  const count = h.jobs.length;
  const estimated = h.jobs.some(j => known(j.cost) && j.costEstimated);
  const productionCost = estimated ? "Coût estimé" : "Coût de fabrication";
  const includeMachine = known(machine) && h.since && (h.cost.count || !count);
  return <>
    <div className="st-scope">
      <span><CalendarDays size={17} />{h.since ? "Depuis le " + date(h.since) : "Tout l’historique"}</span>
      <button type="button" className="st-text-btn" onClick={onSettings}>
        <Settings2 size={16} />{h.since ? "Régler la période" : "Date d’achat"}
      </button>
    </div>
    <div className="st-kpis">
      <Indicator icon={Box} label="Modèles uniques" value={format(h.models.size)} note="Collection complète" />
      <Indicator icon={Printer} label="Impressions" value={format(count)} note={h.quantities ? pieces(h.pieces) + (h.quantities < h.success ? " · partiel" : h.pieces === 1 ? " réussie" : " réussies") : h.success + " réussites"} />
      <Indicator icon={Clock3} label="Temps mesuré" value={clock(h.seconds.total)} note={coverage(h.seconds, count, "Durées réelles")} />
      <Indicator icon={Layers3} label="Filament utilisé" value={h.grams.count ? units(h.grams.total / 1000, "kg", 3) : "—"} note={coverage(h.grams, count, "Poids renseignés")} />
      <Indicator icon={Coins} label={productionCost} value={euros(h.cost.total)} note={coverage(h.cost, count, "Matière et électricité")} />
      <Indicator icon={Euro} label={estimated ? "Moyenne estimée" : "Coût moyen"} value={euros(h.average)} note={h.cost.count ? "Sur " + prints(h.cost.count) : "Par impression"} />
      <Indicator icon={Zap} label="Énergie mesurée" value={energy(h.energy.total)} note={coverage(h.energy, count, "Relevés en kWh")} />
      <Indicator icon={Gauge} label="Utilisation" value={percent(h.utilization)} note={!h.since ? "Date d’achat requise" : h.utilization > 100 ? "Vérifier les durées" : coverage(h.seconds, count, "Jours calendaires entiers")} />
    </div>
    {h.displayed.count > 0 && <div className="st-notes">
      <a href="#journal"><b>{clock(h.displayed.total)}</b> de durées affichées pour {prints(h.displayed.count)} sans mesure. Voir le journal</a>
    </div>}
    {(estimated || includeMachine || h.projected.count > 0) && <div className="st-notes">
      {includeMachine && <span>Avec achat machine{h.cost.count < count ? " · partiel" : ""}{estimated ? " · estimation" : ""} <b>{euros(machine + (h.cost.total ?? 0))}</b></span>}
      {estimated && <span>Les coûts incluent des estimations de matière ou d’électricité.</span>}
      {h.projected.count > 0 && <span>Hors relevés, <b>{energy(h.projected.total)}</b> estimés pour {prints(h.projected.count)}.</span>}
    </div>}
  </>;
}

function Axis({ value }) {
  return <span><small>{value}</small></span>;
}

function BarChart({ history, onRecord }) {
  const [unit, setUnit] = useState("day");
  const [page, setPage] = useState(0);
  const [metric, setMetric] = useState("jobs");
  const [active, setActive] = useState(null);
  const { begin, end, buckets, previous } = chartWindow(history, unit, page, metric);
  const metricInfo = unitsByMetric[metric];
  const max = Math.max(...buckets.map(b => b.value ?? 0));
  const step = Math.pow(10, -metricInfo.precision);
  const scale = Math.max(step, Math.ceil(max / metricInfo.scale / (step * 4)) * step);
  const limit = scale * 4 * metricInfo.scale;
  const noRecords = !buckets.some(b => b.jobs.length);
  const noData = !noRecords && !buckets.some(b => b.count);
  const bucket = buckets[active];
  function changePage(next) { setPage(next); setActive(null); }
  function changeUnit(next) { setUnit(next); changePage(0); }
  function tick(d) {
    if (unit === "year") return d.slice(0, 4);
    if (unit === "month") return date(d, { month: "short" }).replace(".", "");
    return date(d, { month: "2-digit", day: "2-digit" });
  }
  return <section className="st-panel st-production">
    <div className="st-heading">
      <h2>Production</h2>
      <select aria-label="Indicateur du graphique" value={metric} onChange={e => { setMetric(e.target.value); setActive(null); }}>
        {Object.entries(unitsByMetric).map(([key, item]) => <option value={key} key={key}>{item.label}</option>)}
      </select>
    </div>
    <div className="st-chart-tools">
      <div className="st-segments">
        {Object.entries(periods).map(([key, p]) => <button key={key} type="button" aria-pressed={key === unit} onClick={() => changeUnit(key)}>{p.label}</button>)}
      </div>
      <div className="st-pages">
        <button type="button" aria-label="Période précédente" disabled={!previous} onClick={() => changePage(page + 1)}><ChevronLeft size={17} /></button>
        <span>{pair(begin, end)}</span>
        <button type="button" aria-label="Période suivante" disabled={!page} onClick={() => changePage(page - 1)}><ChevronRight size={17} /></button>
      </div>
    </div>
    <div className="st-chart" aria-label={metricInfo.label} role="group">
      <div className="st-grid" aria-hidden="true">
        {[4, 3, 2, 1, 0].map(n => <Axis key={n} value={noRecords || noData ? "" : format(n * scale, metricInfo.precision)} />)}
      </div>
      <div className="st-columns">
        {buckets.map((b, i) => <div key={b.start} className="st-column">
          <button type="button" aria-label={pair(b.start, b.end) + " · " + (b.value === null ? "Non renseigné" : metricInfo.format(b.value))}
            className={b.value === null ? "is-unknown" : ""} aria-pressed={active === i} disabled={!b.jobs.length}
            onMouseEnter={() => setActive(i)} onClick={() => setActive(i)} onFocus={() => setActive(i)}>
            <span style={{ height: b.value ? Math.max(1.5, b.value / limit * 100) + "%" : b.value === null ? "8px" : "0px" }} />
          </button>
          <small>{tick(b.start)}</small>
        </div>)}
      </div>
      {(noRecords || noData) && <div className="st-empty">
        <p>{noData ? "Aucune valeur renseignée sur cette période." : "Aucune impression sur cette période."}</p>
        {!history.jobs.length && <button className="st-quiet" type="button" onClick={onRecord}><Plus size={16} />Consigner une impression</button>}
      </div>}
    </div>
    <div className="st-readout" aria-live="polite">
      {bucket && bucket.jobs.length ? <span>{pair(bucket.start, bucket.end)} · <b>{bucket.value === null ? "Non renseigné" : metricInfo.format(bucket.value)}</b>
        {bucket.count < bucket.jobs.length ? " · données partielles" : ""}{metric === "cost" && bucket.jobs.some(j => j.costEstimated) ? " · estimation incluse" : ""}
      </span> : <span>{metric === "cost" && buckets.some(b => b.jobs.some(j => j.costEstimated)) ? "Les coûts incluent des estimations." : unit === "week" ? "Semaines du lundi au dimanche" : "Tentatives terminées, échecs et annulations inclus"}</span>}
    </div>
  </section>;
}

function Completion({ history }) {
  const { jobs, rate, success, failed, cancelled } = history;
  const failedRate = jobs.length ? failed / jobs.length * 100 : 0;
  const statuses = [
    ["Réussies", success, "var(--accent)"],
    ["Échouées", failed, "var(--ink)"],
    ["Annulées", cancelled, "var(--st-soft)"],
  ];
  return <section className="st-panel st-result">
    <h2>Taux de réussite</h2>
    <div className="st-ring" style={{ background: jobs.length ? 'conic-gradient(var(--accent) 0 ' + rate + '%,var(--ink) ' + rate + '% ' + (rate + failedRate) + '%,var(--st-soft) 0)' : "var(--line)" }}>
      <div><strong>{percent(rate)}</strong><small>{prints(jobs.length)}</small></div>
    </div>
    <div className="st-legend">
      {statuses.map(([label, total, color]) => <div key={label}><i style={{ background: color }} />{label}<b>{format(total)}</b></div>)}
    </div>
  </section>;
}

function Activity({ history, openModel }) {
  const { today, jobs, models, byDay } = history;
  const [year, setYear] = useState("");
  const [selected, setSelected] = useState("");
  const scroller = useRef(null);
  useEffect(() => {
    if (scroller.current) scroller.current.scrollLeft = scroller.current.scrollWidth;
  }, [year]);
  const weeks = calendar(today, year);
  const years = [...new Set([today.slice(0, 4), ...jobs.map(job => job.date.slice(0, 4))])];
  const days = weeks.flat().filter(d => byDay.has(d));
  const selectedDay = days.includes(selected) ? selected : days.at(-1);
  const max = Math.max(1, ...days.map(d => byDay.get(d).length));
  const marks = weeks.map(week => week.find(day => day?.endsWith("-01")));
  return <section className="st-panel st-activity">
    <div className="st-heading">
      <div><h2>Calendrier d’activité</h2><p>{days.length} jour{days.length === 1 ? " actif" : "s actifs"} · {prints(days.reduce((n, d) => n + byDay.get(d).length, 0))}</p></div>
      <select aria-label="Année du calendrier" value={year} onChange={e => { setYear(e.target.value); setSelected(""); }}>
        <option value="">365 derniers jours</option>
        {years.map(value => <option key={value} value={value}>{value}</option>)}
      </select>
    </div>
    <div className="st-calendar-wrap">
      <div className="st-days" aria-hidden="true"><span>Lun.</span><span>Mer.</span><span>Ven.</span><span>Dim.</span></div>
      <div ref={scroller} className="st-scroll">
        <div className="st-weeks" style={{ "--st-count": weeks.length }}>
          {weeks.map((week, index) => <div className="st-week" key={week.find(Boolean)}>
            <span>{marks[index] && (index <= marks.length - 3 || index === 0) ? date(marks[index], { month: "short" }) : ""}</span>
            {week.map((day, i) => {
              if (!day) return <i key={i} />;
              const n = byDay.get(day)?.length || 0;
              const level = Math.ceil(4 * n / max);
              const label = date(day) + " · " + prints(n);
              return n ? <button type="button" key={day} aria-label={label} title={label} aria-pressed={day === selectedDay}
                onClick={() => setSelected(day)} className={"st-level-" + level} /> :
                <i className="st-level-0" key={day} title={label} />;
            })}
          </div>)}
        </div>
      </div>
    </div>
    <div className="st-activity-foot">
      <div>{selectedDay ? <b>{date(selectedDay)} · {prints(byDay.get(selectedDay).length)}</b> : "Aucune activité enregistrée"}</div>
      <div className="st-scale">Moins {[0, 1, 2, 3, 4].map(n => <i key={n} className={"st-level-" + n} />)} Plus</div>
    </div>
    {selectedDay && <div className="st-daily">
      {byDay.get(selectedDay).map(job => {
        const model = models.get(job.modelId);
        return <button key={job.id} type="button" disabled={!model} onClick={() => openModel(job.modelId)}>
          <b>{model?.name || job.title || "Sans modèle"}</b> <span>{jobStates[job.status]}{known(job.s) ? " · " + clock(job.s) : known(job.displayedS) ? " · affiché " + clock(job.displayedS) : ""}</span>
        </button>;
      })}
    </div>}
  </section>;
}

function Ranking({ title, rows, metric, history, openModel }) {
  const [all, setAll] = useState(false);
  const price = metric === "cost";
  const max = rows[0]?.[metric] || 1;
  return <section className="st-panel st-ranking">
    <h2>{title}</h2>
    <p>{price ? "Coûts cumulés renseignés" + (history.jobs.some(j => j.costEstimated) ? ", estimations incluses" : "") : "Exemplaires réussis"}</p>
    {!rows.length && <div className="st-no-list">{price ? "Aucun coût complet enregistré." : "Aucune quantité réussie renseignée."}</div>}
    {rows.slice(0, all ? rows.length : 5).map(row => <button key={row.id} type="button" disabled={!history.models.has(row.id)} className="st-rank" onClick={() => openModel(row.id)}>
      <span><b>{row.name}</b> <strong>{price ? euros(row.cost) : pieces(row.pieces)}</strong></span>
      <i><i style={{ width: row[metric] / max * 100 + "%" }} /></i>
      {price && row.priced < row.count && <small>{row.priced} sur {prints(row.count)}</small>}
    </button>)}
    {rows.length > 5 && <button type="button" className="st-text-btn" onClick={() => setAll(!all)}>{all ? "Réduire" : "Voir tout (" + rows.length + ")"}</button>}
  </section>;
}

function Compare({ history, openModel }) {
  const { pairs, models, estimated, observed } = history;
  const [all, setAll] = useState(false);
  const gap = (actual, plan) => (actual > plan ? "+" : actual < plan ? "−" : "") + percent(Math.abs((actual - plan) / plan * 100));
  return <section className="st-panel st-comparison">
    <div className="st-heading">
      <div><h2>Temps prévu et temps réel</h2><p>Impressions réussies avec les deux durées renseignées</p></div>
      {pairs.length > 0 && <strong>{gap(observed, estimated)} au total</strong>}
    </div>
    {!pairs.length ? <div className="st-no-list">La comparaison apparaîtra dès la première impression réussie avec une estimation et une durée réelle.</div> :
      <div className="st-scroll"><table>
        <thead><tr><th>Modèle</th><th>Date</th><th>Estimation</th><th>Durée réelle</th><th>Écart</th></tr></thead>
        <tbody>{pairs.slice(0, all ? pairs.length : 5).map(job => {
          const model = models.get(job.modelId);
          const version = model?.versions?.find(v => v.id === job.versionId);
          return <tr key={job.id}><td><button type="button" disabled={!model} onClick={() => openModel(job.modelId)}>{model?.name || job.title || "Sans modèle"} {version && <small>{version.label}</small>}</button></td>
            <td>{date(job.date)}</td><td>{duration(job.estimatedS)}</td><td>{duration(job.s)}</td><td>{gap(job.s, job.estimatedS)}</td></tr>;
        })}</tbody>
        <tfoot><tr><td colSpan="2">Total · {prints(pairs.length)}</td><td>{duration(estimated)}</td><td>{duration(observed)}</td><td>{gap(observed, estimated)}</td></tr></tfoot>
      </table></div>}
    {pairs.length > 5 && <button type="button" className="st-text-btn" onClick={() => setAll(!all)}>{all ? "Réduire" : "Voir tout (" + pairs.length + ")"}</button>}
  </section>;
}

function AvailableEstimates({ models, openModel }) {
  const entries = models.flatMap(m => m.versions.filter(v => known(v.meta?.s)).map(v => ({ model: m, version: v })));
  const [all, setAll] = useState(false);
  if (!entries.length) return null;
  return <section className="st-panel st-comparison">
    <div className="st-heading"><div><h2>Estimations disponibles</h2>
      <p>Prévisions du trancheur pour {entries.length} version{entries.length === 1 ? "" : "s"}. Ces valeurs sont exclues des mesures de production.</p></div>
      <Timer size={21} />
    </div>
    <div className="st-scroll"><table>
      <thead><tr><th>Modèle</th><th>Version</th><th>Temps estimé</th><th>Poids estimé</th></tr></thead>
      <tbody>{entries.slice(0, all ? entries.length : 5).map(({ model, version }) => <tr key={model.id + "/" + version.id}>
        <td><button onClick={() => openModel(model.id)} type="button">{model.name}</button></td>
        <td>{version.label}</td><td>{duration(version.meta.s)}</td><td>{units(version.meta.g, "g")}</td>
      </tr>)}</tbody>
    </table></div>
    {entries.length > 5 && <button type="button" className="st-text-btn" onClick={() => setAll(!all)}>{all ? "Réduire" : "Toutes les versions (" + entries.length + ")"}</button>}
  </section>;
}

export default function Stats({ db, openModel, onRecord, onSettings }) {
  const [today, setToday] = useState(() => parisDate());
  useEffect(() => {
    const interval = setInterval(() => setToday(parisDate()), 60000);
    return () => clearInterval(interval);
  }, []);
  const h = useMemo(() => production(db, today), [db, today]);
  return <div className="st-dashboard">
    <Summary history={h} machine={db.settings?.machine} onSettings={onSettings} />
    <div className="st-top">
      <BarChart key={h.since || "all"} history={h} onRecord={onRecord} />
      <Completion history={h} />
    </div>
    {!h.jobs.length && <AvailableEstimates models={db.models} openModel={openModel} />}
    <Activity history={h} openModel={openModel} />
    {h.jobs.length > 0 && <>
      <div className="st-rankings">
        <Ranking title="Les plus imprimés" rows={h.mostPrinted} metric="pieces" history={h} openModel={openModel} />
        <Ranking title="Les plus coûteux" rows={h.mostCostly} metric="cost" history={h} openModel={openModel} />
      </div>
      <Compare history={h} openModel={openModel} />
    </>}
  </div>;
}
