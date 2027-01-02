import { conflictsWithJournal } from "./journal.js";

// Grams, seconds, kWh and euros. Empty fields must stay unknown.
const round = value => Math.round((value + Number.EPSILON) * 1e6) / 1e6;
const id = () => crypto.randomUUID();
const now = () => new Date().toISOString();
export const today = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Paris" }).format(new Date());
export const statusLabel = { success: "Réussie", failed: "Échouée", cancelled: "Annulée" };
export function num(value) {
  if (value == null || String(value).trim() === "") return null;
  const n = Number(String(value).replace(",", "."));
  return Number.isFinite(n) && n >= 0 ? n : null;
}
function required(ok, message) {
  if (!ok) throw new Error(message);
}
function inputNumber(value, requiredValue = false) {
  const result = num(value);
  required(result !== null || (!requiredValue && (value == null || !String(value).trim())), "Vérifie les valeurs numériques.");
  return result;
}
function checkDate(date) {
  required(/^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(Date.parse(date)) &&
    new Date(date).toISOString().slice(0, 10) === date && date <= today(), "Indique une date valide, au plus tard aujourd’hui.");
}
const event = (kind, date, delta, text, extra = {}) => ({ id: id(), at: now(), kind, date, delta, text, ...extra });

export function storeSpool(db, form) {
  const prev = db.spools.find(s => s.id === form.id);
  required(!form.id || prev, "Cette bobine n’est plus disponible.");
  const incoming = prev ? !!prev.incoming : !!form.incoming;
  const unweighed = incoming || (!!form.unweighed && (form.remaining == null || form.remaining === ""));
  const total = inputNumber(form.total, incoming || !unweighed);
  const remaining = unweighed ? null : inputNumber(form.remaining, !!prev && !prev.unweighed) ?? total;
  const slot = String(form.slot ?? "").trim();
  required(!incoming || (!slot && total>0), "Une commande en attente doit avoir un poids et aucun emplacement.");
  required(!slot || !db.spools.some(s=>!s.archived && s.id!==form.id && s.slot===slot), "Cet emplacement est déjà occupé. Déplace d’abord l’autre bobine.");
  const price = inputNumber(form.price);
  required((unweighed && total==null) || (total > 0 && (unweighed || remaining <= total)), "Le poids restant doit être compris entre zéro et le poids initial.");
  const brand = form.brand.trim(), material = form.material.trim();
  required(brand && material, "Renseigne la marque et la matière.");
  required(/^#[\da-f]{6}$/i.test(form.color), "Vérifie la couleur.");
  if(form.date) checkDate(form.date);
  required(!prev || prev.unweighed || !unweighed, "Le poids de cette bobine est déjà suivi.");
  const history = [...(prev?.history ?? [])];
  if (incoming && !prev) {
    history.push(event("order",form.date||today(),0,"En commande",{price,total}));
  } else if (!unweighed && (!prev || prev.unweighed)) {
    if (!prev && form.date) {
      history.push(event("purchase", form.date, total, "Achat", { price }));
      if (remaining < total) history.push(event("initial", today(), round(remaining - total), "Utilisation avant le suivi"));
    } else history.push(event("initial", today(), remaining, "Premier relevé", {price,total}));
  } else if (!unweighed && (remaining!==prev.remaining || total!==prev.total)) {
    history.push(event("adjust", today(), round(remaining - prev.remaining), "Correction d’inventaire", { price, total }));
  } else if (prev && price!==prev.price) {
    history.push(event("price",today(),0,"Prix d’achat renseigné",{price,total}));
  }
  const sameFilament=prev&&prev.brand===brand&&prev.material===material&&prev.color?.toLowerCase()===form.color.toLowerCase();
  const spool = {
    ...prev, id: prev?.id ?? id(), date: form.date || "", color: form.color, slot, unweighed, incoming,
    tagRef:sameFilament?prev.tagRef??null:null,
    amsLink:sameFilament&&prev.slot===slot?prev.amsLink??null:null,
    profileRequest:sameFilament&&prev.slot===slot&&remaining!==0?prev.profileRequest??null:null,
    pendingSignal:prev?.slot===slot&&!!prev?.pendingSignal,
    refill: !!form.refill,
    ...(slot && slot !== prev?.slot ? {assignedAt:now()} : {}),
    observedAt:prev && prev.slot===slot ? prev.observedAt : form.observedAt && !prev ? form.observedAt : null,
    colorName: form.colorName?.trim() || "", brand, material, price, remaining, total, history,
    estimatedStock: !!prev?.estimatedStock && prev.remaining===remaining && prev.total===total,
    archived: prev?.archived ?? false
  };
  return { ...db, spools: prev ? db.spools.map(s => s.id === spool.id ? spool : s) : [spool, ...db.spools] };
}

export function receiveSpool(db, spoolId) {
  const item=db.spools.find(s=>s.id===spoolId);
  required(item?.incoming && !item.archived && item.total>0 && item.remaining==null && !item.slot,
    "Cette commande a déjà été reçue ou n’est plus disponible.");
  const date=today();
  const received={...item,incoming:false,remaining:item.total,unweighed:false,received:date,
    history:[...item.history,event("receipt",date,item.total,"Réception en réserve")]};
  return {...db,spools:db.spools.map(s=>s===item ? received : s)};
}

// Frozen allocation details preserve historical prices after inventory corrections.
function allocate(db, rows, prev) {
  const seen = new Set();
  return rows.flatMap(row => {
    const grams = inputNumber(row.g);
    if (!row.spoolId && grams === null && rows.length === 1) return [];
    required(grams !== null, "Indique le poids utilisé pour chaque filament ou retire la bobine.");
    required(!seen.has(row.spoolId), "Regroupe les quantités d’une même bobine sur une seule ligne.");
    seen.add(row.spoolId);
    if (!row.spoolId) return [{ spoolId: "", g: grams, material: row.material?.trim() || "" }];
    const spool = db.spools.find(s => s.id === row.spoolId);
    const old = prev?.allocations?.find(a => a.spoolId === row.spoolId);
    required(spool && !spool.incoming && (!spool.archived || old), "Bobine indisponible, en arrivage ou archivée.");
    required(spool.remaining != null && !spool.unweighed, "Renseigne le poids restant dans Filaments avant de débiter cette bobine.");
    const { brand, material, color, colorName } = old || spool;
    const unitPrice = old ? old.unitPrice : spool.price == null ? null : spool.price / spool.total;
    return [{ spoolId: row.spoolId, g: grams, brand, material, color, colorName, unitPrice }];
  });
}

export function printCosts(allocations, s, kwh, rates) {
  const g = allocations.length ? round(allocations.reduce((sum, a) => sum + a.g, 0)) : null;
  const fallback = num(rates.kg);
  let filamentCost = g === null ? null : 0;
  let filamentEstimated = false;
  for (const a of allocations) {
    if (a.g === 0) continue;
    if (a.unitPrice == null) {
      if (fallback == null) { filamentCost = null; break; }
      filamentEstimated = true;
      filamentCost += a.g * fallback / 1000;
    } else filamentCost += a.g * a.unitPrice;
  }
  const estimatedKwh = kwh == null && s != null && num(rates.watts) > 0 ? round(s * rates.watts / 3600000) : null;
  const energy = kwh ?? estimatedKwh;
  const energyCost = energy == null || num(rates.kwh) == null ? null : round(energy * rates.kwh);
  const cost = filamentCost == null || energyCost == null ? null : round(filamentCost + energyCost);
  return {
    g, filamentCost: filamentCost == null ? null : round(filamentCost), energyCost,
    cost, estimatedKwh, filamentEstimated, costEstimated: filamentEstimated || estimatedKwh != null
  };
}

export function evaluate(db, form, prev) {
  const h = inputNumber(form.hours), min = inputNumber(form.minutes), sec = inputNumber(form.seconds);
  required([h, min, sec].every(v => v == null || Number.isSafeInteger(v)) && min < 60 && sec < 60, "Vérifie les heures, minutes et secondes.");
  const s = [h, min, sec].every(v => v == null) ? null : (h || 0) * 3600 + (min || 0) * 60 + (sec || 0);
  const kwh = inputNumber(form.kwh);
  const allocations = allocate(db, form.rows, prev);
  const { kg, watts, kwh: tariff } = prev?.rates ?? db.settings;
  const rates = { kg: num(kg), watts: num(watts), kwh: num(tariff) };
  const costs = printCosts(allocations, s, kwh, rates);
  const waste = inputNumber(form.waste), purge = inputNumber(form.purge), supports = inputNumber(form.supports);
  const knownWaste = round((purge ?? 0) + (supports ?? 0));
  required(waste == null || waste >= knownWaste, "Les purges et supports dépassent le total des déchets.");
  required(costs.g == null || costs.g >= (waste ?? knownWaste), "Les déchets dépassent la quantité de filament consommée.");
  return { ...costs, allocations, s, kwh, rates, m: inputNumber(form.m), waste, purge, supports };
}

// One immutable update for the job, model history and all spool deltas.
function changePrint(db, prev, next) {
  const at = now();
  const model = db.models.find(m => m.id === (next || prev).modelId);
  const prints = !prev ? [next, ...db.prints] : db.prints.flatMap(p => p.id !== prev.id ? [p] : next ? [next] : []);
  const used = (p, spool) => p?.allocations?.filter(a => a.spoolId === spool.id).reduce((sum, a) => sum + a.g, 0) ?? 0;
  const spools = db.spools.map(spool => {
    const delta = round(used(prev, spool) - used(next, spool));
    if (delta === 0) return spool;
    const remaining = round(spool.remaining + delta);
    required(remaining >= 0, "Stock insuffisant pour " + spool.brand + " " + spool.material + " · " + (spool.colorName || spool.color) + ".");
    required(remaining <= spool.total, "La restitution dépasserait le poids initial. Vérifie la dernière correction d’inventaire.");
    const text = (!next ? "Suppression" : prev ? "Correction" : "Impression") + " · " + (model?.name || "Modèle");
    const entry = event("print", prev ? today() : next.date, delta, text, { printId: (next || prev).id });
    return { ...spool, remaining, history: [...(spool.history || []), entry] };
  });
  const models = db.models.map(m => {
    if (m.id !== next?.modelId && m.id !== prev?.modelId) return m;
    const latest = prints.filter(p => p.modelId === m.id).sort((a,b) =>
      b.date.localeCompare(a.date) || (b.createdAt || "").localeCompare(a.createdAt || ""))[0];
    const linked = next?.modelId === m.id;
    const text = linked ? (prev ? "Impression modifiée" : "Impression enregistrée") + " · " +
      statusLabel[next.status] + " · " + next.date : next ? "Impression réaffectée" : "Impression supprimée";
    const status = m.status === "archived" ? "archived" :
      !latest || latest.status === "cancelled" ? "todo" : latest.status;
    return { ...m, status, history: [{ date: at, text }, ...(m.history || [])] };
  });
  return { ...db, models, prints, spools };
}

export function removePrint(db, editId) {
  const prev = db.prints.find(p => p.id === editId);
  required(prev, "Impression introuvable.");
  return changePrint(db, prev, null);
}
export function storePrint(db, form, editId, job) {
  const prev = db.prints.find(p => p.id === editId);
  required(!editId || prev, "Impression introuvable.");
  const jobId = prev?.jobId || job?.id || form.jobId || null;
  required(!jobId || !db.prints.some(p => p.jobId === jobId && p.id !== editId), "Ce relevé a déjà été enregistré.");
  required(!jobId || !db.journal?.some(r => r.jobId === jobId), "Ce relevé figure déjà dans le journal.");
  checkDate(form.date);
  const qty = inputNumber(form.qty, true);
  required(Number.isSafeInteger(qty) && qty > 0, "Le nombre de pièces doit être un entier positif.");
  required(Object.hasOwn(statusLabel, form.status), "Vérifie le résultat.");
  const details = evaluate(db, form, prev);
  let model = db.models.find(m => m.id === form.modelId);
  if (!form.modelId) {
    const name = form.name?.trim();
    required(name, "Donne un nom au nouveau modèle.");
    required(!db.models.some(m => m.name.trim().toLowerCase() === name.toLowerCase()), "Ce nom existe déjà dans la collection. Sélectionne le modèle.");
    model = {
      id: id(), name, category: "Autres", source: "Externe", tags: [], status: "todo",
      versions: [{ id: id(), label: "V1", meta: {}, files: [] }], history: [], photos: [], favorite: false
    };
    db = { ...db, models: [model, ...db.models] };
  }
  required(model, "Modèle introuvable.");
  const version = form.modelId ? model.versions.find(v => v.id === form.versionId) : model.versions[0];
  required(version, "Sélectionne la version imprimée.");
  const meta = version.meta || {};
  const same = prev && prev.modelId === model.id && prev.versionId === version.id;
  const next = {
    ...prev, ...details, id: prev?.id ?? id(), jobId,
    modelId: model.id, versionId: version.id, status: form.status, qty, date: form.date,
    time: form.time ?? prev?.time ?? "", machine: form.machine?.trim() ?? prev?.machine ?? "",
    plate: form.plate?.trim() ?? prev?.plate ?? "", title: prev?.title || job?.name || "",
    createdAt: prev?.createdAt ?? now(), updatedAt: now(), note: form.note?.trim() || "",
    estimatedS: same ? prev.estimatedS : num(meta.s), estimatedG: same ? prev.estimatedG : num(meta.g)
  };
  required(!conflictsWithJournal(db, next, model.name), "Cette tâche figure déjà dans le journal.");
  return changePrint(db, prev, next);
}
