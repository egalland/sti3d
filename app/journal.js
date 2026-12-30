// An attempt can exist before a model, a quantity or a scale reading does.
// Manual LAN imports stay pending until confirmed. The paired agent writes
// its own versioned observations to the journal.
export const labels = {
  printing: "En cours", success: "Réussi", cancelled: "Annulé", failed: "Échoué", unknown: "À vérifier"
};
export const origins = { studio: "Bambu Studio", manual: "Saisie", maker: "MakerWorld", lan: "Agent local", catalog: "Collection" };
const finished = new Set(["success", "failed", "cancelled"]);
const known = n => Number.isFinite(n) && n >= 0;
const observationFields = ["autoSeq", "observedS", "partial", "firstSeen", "lastSeen"];
const iso = value => typeof value === "string" &&
  /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(value) &&
  Number.isFinite(Date.parse(value)) &&
  new Date(value.slice(0,10)).toISOString().slice(0,10) === value.slice(0,10);
const clean = value => String(value ?? "").trim();
const fold = value => clean(value).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ");
export const isDone = row => !row.pending && finished.has(row.status);
export function clock(seconds) {
  if (!known(seconds)) return "—";
  const n = Math.round(seconds);
  return [Math.floor(n / 3600), Math.floor(n / 60) % 60, n % 60].map(x => String(x).padStart(2, "0")).join(":");
}

export function seconds(value) {
  if (!clean(value)) return null;
  const token = clean(value).toLowerCase().replace(",", ".").replace(/\s+/g, "");
  const exact = /^(\d+):([0-5]\d)(?::([0-5]\d))?$/.exec(token);
  const decimal = /^(\d+(?:\.\d+)?)(h|min|m|s)$/.exec(token);
  const parts = /^(?:(\d+)h)?(?:(\d+)min)?(?:(\d+)s)?$/.exec(token);
  const vals = exact || parts;
  let n;
  if (decimal) n = Math.round(Number(decimal[1]) * ({ h: 3600, min: 60, m: 60, s: 1 })[decimal[2]]);
  else if (vals) n = Number(vals[1] || 0) * 3600 + Number(vals[2] || 0) * 60 + Number(vals[3] || 0);
  if (!Number.isSafeInteger(n)) throw Error("Durée attendue en HH:MM:SS, heures décimales, minutes ou secondes.");
  return n;
}
function numeric(value) {
  if (!clean(value)) return null;
  const n = Number(clean(value).replace(",", "."));
  if (!known(n)) throw Error("Vérifie les valeurs numériques.");
  return n;
}

export const journalSlots = ["A1","A2","A3","A4","Ext"];
const partMaterials = parts => [...new Set(parts.map(p => p[0]))].join(" + ");

// Use the same precision as the collector. Keep the forecast separate from
// measured weights and stock movements, including on an interrupted print.
export function plannedGrams(parts) {
  let total = 0;
  for (const [,value] of parts) {
    const text = clean(value).replace(",", ".");
    const grams = Number(text);
    if (!/^(?:\d+(?:\.\d{0,6})?|\.\d{1,6})$/.test(text) || !(grams > 0)) return null;
    total += Math.round(grams * 1e6);
    if (!Number.isSafeInteger(total)) return null;
  }
  return total ? total / 1e6 : null;
}

export function journalEditEntry(form, previous) {
  const parts = form.studioParts;
  if (!parts?.length) return entry({...form,studioParts:null});
  const estimate = numeric(form.estimatedG);
  // Leave older imports intact on unrelated edits. They may use different
  // slot names, repeat a slot or retain weights rounded by Studio.
  if (previous && estimate === previous.estimatedG &&
      JSON.stringify(parts) === JSON.stringify(previous.studioParts)) return entry(form);
  const used = new Set();
  const studioParts = parts.map(([label,grams,source]) => {
    const material = clean(label);
    const slot = journalSlots.find(s => s.toLowerCase() === clean(source).toLowerCase());
    if (!material || material.length > 64) throw Error("Indique la matière de chaque filament.");
    if (!slot) throw Error("Choisis un emplacement pour chaque filament.");
    if (used.has(slot)) throw Error("Regroupe les poids d’un même emplacement sur une seule ligne.");
    used.add(slot);
    return [material,grams,slot];
  });
  const total = plannedGrams(studioParts);
  if (total == null) throw Error("Indique un poids positif par filament, avec six décimales au maximum.");
  if (estimate != null && total !== estimate)
    throw Error("La somme des filaments doit correspondre au poids prévu du plateau.");
  const material = !clean(form.material) || (previous?.studioParts && form.material === partMaterials(previous.studioParts))
    ? partMaterials(studioParts) : form.material;
  return entry({...form,material,estimatedG:total,forecastOnly:form.status !== "success" || form.forecastOnly,
    studioParts:studioParts.map(([label,g,s]) => [label,numeric(g),s])});
}

// Match the size limits used when extracting PNG previews from a 3MF.
export async function platePNG(file) {
  if (file.size > 4 * 1024 * 1024) throw Error("Choisis un aperçu PNG de 4 Mio maximum.");
  const bytes = new Uint8Array(await file.slice(0,24).arrayBuffer());
  if (bytes.length !== 24 || ![137,80,78,71,13,10,26,10,0,0,0,13,73,72,68,82].every((v,i)=>bytes[i]===v))
    throw Error("Choisis une image PNG valide.");
  const view = new DataView(bytes.buffer);
  if ([view.getUint32(16),view.getUint32(20)].some(n=>!n || n>4096))
    throw Error("L’aperçu doit mesurer entre 1 et 4 096 pixels par côté.");
  const png = file.slice(0,file.size,"image/png");
  try {
    const image = await createImageBitmap(png);
    image.close();
  } catch { throw Error("Impossible de décoder cet aperçu PNG."); }
  return png;
}

export function checkEntry(r) {
  if (!r || typeof r.id !== "string" || !r.id || typeof r.title !== "string" || !r.title.trim() ||
      typeof r.status !== "string" || typeof r.date !== "string" || typeof r.origin !== "string" ||
      !Object.hasOwn(labels, r.status) || !Object.hasOwn(origins, r.origin) ||
      !/^\d{4}-\d\d-\d\d$/.test(r.date) || !Number.isFinite(Date.parse(r.date)) ||
      new Date(r.date).toISOString().slice(0, 10) !== r.date ||
      (r.time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(r.time))) throw Error("Vérifie le titre, la date, l’heure et le statut.");
  for (const key of ["time","machine","plate","display","plannedDisplay","note","makerworld","modelId","jobId","importKey","material"]) {
    if (r[key] != null && typeof r[key] !== "string") throw Error("Champ de journal non valide.");
  }
  if (r.confidence != null && !["high","medium"].includes(r.confidence)) throw Error("Confiance du poids inconnue.");
  if (r.forecastOnly != null && typeof r.forecastOnly !== "boolean") throw Error("Prévision invalide.");
  for (const key of ["s","estimatedS","estimatedG","g","kwh","qty"]) {
    if (r[key] != null && !known(r[key])) throw Error("Mesure du journal non valide.");
  }
  if (r.qty != null && !(Number.isSafeInteger(r.qty) && r.qty > 0)) throw Error("Indique un nombre entier positif ou laisse la quantité vide.");
  if (r.makerworld && !/^https:\/\/(?:[a-z0-9-]+\.)*makerworld\.com(?:\/|$)/i.test(r.makerworld)) throw Error("Lien MakerWorld non valide.");
  if (r.jobId && !/^[a-f0-9]{32}$/i.test(r.jobId)) throw Error("Référence locale incorrecte.");
  if (r.bambuImageRef != null && !/^[a-f0-9]{32}$/.test(r.bambuImageRef)) throw Error("Référence Bambu invalide.");
  if (r.stockStatus != null && ((!r.autoSeq && !(r.manualStock===true && r.jobId)) || !["debited","review"].includes(r.stockStatus)))
    throw Error("État du stock de la tâche incorrect.");
  if (r.autoSeq != null || r.observedS != null) {
    if (!r.jobId || !Number.isSafeInteger(r.autoSeq) || r.autoSeq < 1 ||
        !Number.isSafeInteger(r.observedS) || r.observedS < 0 || typeof r.partial !== "boolean" ||
        !iso(r.firstSeen) || !iso(r.lastSeen) || Date.parse(r.lastSeen) < Date.parse(r.firstSeen))
      throw Error("Observation automatique incomplète ou incorrecte.");
  }
  if (r.studioParts != null && (!Array.isArray(r.studioParts) || !r.studioParts.length || r.studioParts.length > 32 ||
      r.studioParts.some(p => !Array.isArray(p) || p.length !== 3 || typeof p[0] !== "string" ||
        p[0].length > 64 || !known(p[1]) || typeof p[2] !== "string" || p[2].length > 24)))
    throw Error("Détail des filaments invalide.");
  seconds(r.display);
  seconds(r.plannedDisplay);
  return r;
}

export function entry(form) {
  const estimatedG = numeric(form.estimatedG);
  const forecastOnly = estimatedG != null && (form.status === "printing" || form.forecastOnly === true);
  return checkEntry({
    ...(form.autoSeq == null ? {} : Object.fromEntries(observationFields.map(k => [k, form[k]]))),
    ...(form.stockStatus ? {stockStatus:form.stockStatus} : {}),
    ...(form.manualStock===true?{manualStock:true}:{}),
    ...(form.reconciliation?{reconciliation:form.reconciliation}:{}),
    ...(form.undated===true?{undated:true}:{}),
    ...(form.preview ? {preview:form.preview} : {}),
    ...(form.previewFromClip && form.preview ? {previewFromClip:true} : {}),
    ...(form.timelapse ? {timelapse:form.timelapse} : {}),
    ...(form.bambuImageRef ? {bambuImageRef:form.bambuImageRef} : {}),
    ...(form.bambuRef ? {bambuRef:form.bambuRef} : {}),
    ...(form.bambuHistory===true ? {bambuHistory:true} : {}),
    ...(form.studioParts ? {studioParts:form.studioParts} : {}),
    id: form.id || crypto.randomUUID(), title: clean(form.title), origin: form.origin || "manual",
    date: clean(form.date), time: clean(form.time), machine: clean(form.machine), plate: clean(form.plate),
    modelId: form.modelId || null, jobId: form.jobId || null, importKey: form.importKey || null,
    status: form.status, display: finished.has(form.status) ? clean(form.display) : "",
    plannedDisplay: finished.has(form.status) ? clean(form.plannedDisplay) : clean(form.display || form.plannedDisplay),
    s: form.actual === undefined ? form.s ?? null : seconds(form.actual),
    estimatedS: form.forecast === undefined ? form.estimatedS ?? null : seconds(form.forecast),
    estimatedG, forecastOnly, confidence: estimatedG == null || forecastOnly ? null : form.confidence || null,
    g: numeric(form.g), kwh: numeric(form.kwh), qty: numeric(form.qty),
    material: clean(form.material), note: clean(form.note), makerworld: clean(form.makerworld)
  });
}

export function key(r) {
  return JSON.stringify([r.date, r.time || "", fold(r.machine), fold(r.plate), fold(r.title)]);
}
export function conflictsWithJournal(db, p, title) {
  if (!p.time) return false;
  const signature = key({ ...p, title: p.title || title });
  return (db.journal || []).some(r => key(r) === signature || r.importKey === signature);
}
function titles(db) {
  return new Map((db.models || []).map(m => [m.id, m.name]));
}
export function mergeRows(db, rows, editId = null) {
  const others = (db.journal || []).filter(r => r.id !== editId);
  const imports = new Map(others.map((r,i) => [r.importKey, i]).filter(([k])=>k));
  let enriched = 0;
  const original = editId && db.journal?.find(r => r.id === editId);
  if (editId && !original) throw Error("Tâche introuvable.");
  const names = titles(db);
  const ids = new Set(), keys = new Set(), jobs = new Set();
  function index(r) {
    ids.add(r.id);
    if (r.time || r.importKey || !r.jobId) keys.add(key(r));
    if (r.importKey) keys.add(r.importKey);
    if (r.jobId) jobs.add(r.jobId);
  }
  others.forEach(index);
  for (const p of db.prints || []) index({ ...p, title: p.title || names.get(p.modelId) });
  const added = [];
  for (const row of rows) {
    checkEntry(row);
    // A richer transcript can fill a missing slicer weight exactly once.
    // A manual correction, even clearing a field, always wins over a later import.
    const i = imports.get(row.importKey);
    const prior = others[i];
    if (!editId && prior && !prior.edited && prior.status === row.status && key(prior) === row.importKey &&
        prior.g == null && prior.estimatedG == null && row.estimatedG != null && row.status === "success") {
      others[i] = { ...prior, estimatedG:row.estimatedG, confidence:row.confidence, material:prior.material || row.material };
      enriched++;
      continue;
    }
    // Two short automatic runs can share a minute. Their distinct job IDs
    // must not prevent a correction to an existing observation.
    const sameRun = original?.autoSeq && original.id === row.id && original.jobId === row.jobId && key(original) === key(row);
    if (ids.has(row.id) || (!sameRun && (row.time || row.importKey) && keys.has(key(row))) || (row.importKey && keys.has(row.importKey)) ||
        (row.jobId && jobs.has(row.jobId))) continue;
    index(row);
    added.push(row);
  }
  if (editId && added.length !== 1) throw Error("Cette tâche figure déjà dans le journal.");
  return { db: { ...db, journal: [...added, ...others] }, added: added.length, enriched, skipped: rows.length - added.length - enriched };
}

function cells(line) {
  const result = [];
  let field = "", quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') {
      if (quoted && line[i+1] === '"') { field += '"'; i++; }
      else quoted = !quoted;
    } else if (c === ";" && !quoted) { result.push(field.trim()); field = ""; }
    else field += c;
  }
  if (quoted) throw Error("Guillemets non fermés.");
  return [...result, field.trim()];
}
export const csvHeader = "date;heure;machine;plateau;duree_affichee;statut;titre";
const states = { reussi:"success", reussie:"success", annule:"cancelled", annulee:"cancelled", echoue:"failed", echouee:"failed", "en cours":"printing", "a verifier":"unknown" };
export function parseCSV(raw) {
  const [header, ...lines] = raw.trim().split(/\r?\n/);
  const columns = cells(header).map(fold);
  if (new Set(columns).size !== columns.length || !csvHeader.split(";").every(k => columns.includes(k)))
    throw Error("En-tête attendu · " + csvHeader);
  const rows = [];
  lines.forEach((line, i) => {
    if (!line.trim()) return;
    try {
      const fields = cells(line);
      if (fields.length !== columns.length) throw Error("Nombre de colonnes incorrect.");
      const at = k => fields[columns.indexOf(k)] || "";
      const r = entry({ id: "csv", date: at("date"), time: at("heure"), machine: at("machine"), plate: at("plateau"),
        title: at("titre"), status: states[fold(at("statut"))] || at("statut"), origin: "studio",
        display: at("duree_affichee"), forecast: at("duree_estimee"), estimatedG: at("poids_estime_g"),
        actual: at("duree_reelle"), g: at("poids_reel_g"), kwh: at("kwh"), qty: at("quantite"),
        confidence: ({forte:"high", moyenne:"medium"})[fold(at("confiance"))] || at("confiance"),
        material: at("matiere"), makerworld: at("makerworld"), note: at("note") });
      r.importKey = key(r);
      r.id = "studio:" + r.importKey;
      rows.push(r);
    } catch (e) { throw Error("Ligne " + (i + 2) + " · " + e.message); }
  });
  if (!rows.length) throw Error("Le fichier ne contient aucune tâche.");
  return rows;
}

// The optional CSV is provided to the private Worker at deployment time.
// A saved edit, deletion or a restored journal must survive reloads.
export function initializeJournal(db, csv) {
  if (!csv || db.journalInitialized) return db;
  return { ...mergeRows(db, parseCSV(csv)).db, journalInitialized: true };
}

const lanStatus = { FINISH: "success", FAILED: "failed", CANCELLED: "cancelled", RUNNING: "printing", PAUSE: "printing", PREPARE: "printing", INIT: "printing", SLICING: "printing" };
const dateFormat = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Paris", year:"numeric",month:"2-digit",day:"2-digit" });
const timeFormat = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Paris", hourCycle:"h23", hour:"2-digit",minute:"2-digit" });
export const localTime = value => timeFormat.format(new Date(value));
function observations(db) {
  const map = new Map();
  for (const j of [...(db.observations || []), ...(db.live?.jobs || [])]) {
    const old = map.get(j.id);
    if (!old || old.lastSeen < j.lastSeen) map.set(j.id, j);
  }
  return [...map.values()];
}
export function remember(db, live) {
  const observationsBefore = observations(db);
  return { ...db, live, observations: observations({ observations: observationsBefore, live }) };
}
export function attempts(db) {
  const models = titles(db);
  const confirmed = (db.prints || []).map(p => ({
    ...p, origin: "catalog", title: p.title || models.get(p.modelId) || "Sans modèle",
    material: [...new Set((p.allocations || []).map(a => a.material).filter(Boolean))].join(", ")
  }));
  const journal = [...confirmed, ...(db.journal || [])];
  const recorded = new Map(journal.filter(r => r.jobId).map(r => [r.jobId, r]));
  for (const j of observations(db)) {
    const found = recorded.get(j.id);
    if (found) {
      if (found.autoSeq != null) continue;
      const index = journal.indexOf(found);
      journal[index] = { ...found, observed:j.observedMin, partial:j.partial,
        suggested: !isDone(found) && finished.has(lanStatus[j.state]) ? lanStatus[j.state] : undefined };
      continue;
    }
    if (!Number.isFinite(Date.parse(j.firstSeen))) continue;
    const d = new Date(j.firstSeen);
    journal.push({ id: "lan:" + j.id, jobId: j.id, pending: true, title: j.name || "Sans titre",
      date: dateFormat.format(d), time: localTime(d), status: lanStatus[j.state] || "unknown",
      observed: j.observedMin, partial: j.partial, origin: "lan", observedAt: j.lastSeen });
  }
  return journal.sort((a,b) => b.date.localeCompare(a.date) || (b.time || "").localeCompare(a.time || ""));
}

// Only completed jobs contribute. Rounded screen values stay in their own
// field. Forecasts are never counted as runtime or as filament consumption.
export function figure(row, settings = {}) {
  const done = isDone(row);
  const displayedS = done ? seconds(row.display) : null;
  const plannedS = seconds(row.plannedDisplay);
  const durationKind = !done ? null : known(row.s) ? "measured" : displayedS != null ? "displayed"
    : row.autoSeq && row.partial === false && known(row.observedS) ? "observed" : null;
  const retainedObservedS = durationKind === "observed" ? row.observedS : null;
  const elapsed = !done ? null : row.s ?? displayedS ?? retainedObservedS;
  const rates = row.rates || settings;
  const estimatedKwh = !done || known(row.kwh) ? null : row.estimatedKwh ??
    (known(elapsed) && known(rates.watts) && rates.watts > 0 ? elapsed * rates.watts / 3600000 : null);
  const energy = row.kwh ?? estimatedKwh;
  const energyCost = !done ? null : row.energyCost ?? (known(energy) && known(rates.kwh) ? energy * rates.kwh : null);
  const projectedMaterial = !known(row.g) && known(row.estimatedG) && !row.forecastOnly && isDone(row) && row.status === "success";
  const grams = row.g ?? (projectedMaterial ? row.estimatedG : null);
  const filamentCost = !done ? null : row.filamentCost ?? (known(grams) && known(rates.kg) ? grams * rates.kg / 1000 : null);
  const complete = known(energyCost) && known(filamentCost);
  const subtotal = known(energyCost) || known(filamentCost) ? (energyCost || 0) + (filamentCost || 0) : null;
  const forecastSeconds = row.estimatedS ?? plannedS;
  const forecastCost = row.status === "printing" && known(forecastSeconds) && known(row.estimatedG) &&
    known(rates.kg) && known(rates.kwh) && known(rates.watts) && rates.watts > 0
    ? row.estimatedG * rates.kg / 1000 + forecastSeconds * rates.watts * rates.kwh / 3600000 : null;
  return { ...row, elapsed, durationKind, retainedObservedS, displayedS, plannedS, estimatedKwh, energyCost, filamentCost, subtotal, projectedMaterial, forecastCost,
    cost: !done ? null : row.cost ?? (complete ? subtotal : null),
    costEstimated: !!row.costEstimated || !!(complete && (estimatedKwh != null || row.filamentCost == null || projectedMaterial)) };
}
export function summary(rows, settings) {
  const jobs = rows.filter(isDone).map(r => figure(r, settings));
  const sum = (field, subset = jobs) => {
    const items = subset.filter(j => known(j[field]));
    return { count: items.length, total: items.length ? items.reduce((total,j) => total + j[field], 0) : null };
  };
  return {
    jobs, pending: rows.filter(r => r.pending).length,
    active: rows.filter(r => r.status === "printing" && !r.pending).length,
    success: jobs.filter(j => j.status === "success").length,
    cancelled: jobs.filter(j => j.status === "cancelled").length,
    failed: jobs.filter(j => j.status === "failed").length,
    elapsed: sum("elapsed"), measured: sum("s"), rounded: sum("displayedS", jobs.filter(j => j.durationKind === "displayed")),
    observed: sum("retainedObservedS"),
    partialCount: jobs.filter(j => j.autoSeq && j.partial && j.elapsed == null).length,
    grams: sum("g"), energy: sum("kwh"), projected: sum("estimatedKwh"),
    estimates: sum("estimatedG", jobs.filter(j=>j.projectedMaterial)),
    strong: sum("estimatedG", jobs.filter(j=>j.projectedMaterial && j.confidence==="high")),
    uncertain: sum("estimatedG", jobs.filter(j=>j.projectedMaterial && j.confidence==="medium")),
    electricity: sum("energyCost"), material: sum("filamentCost"), subtotal: sum("subtotal"), complete: sum("cost")
  };
}
