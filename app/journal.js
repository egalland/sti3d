// An attempt can exist before a model, a quantity or a scale reading does.
// LAN observations never become completed attempts without confirmation.
export const labels = {
  printing: "En cours", success: "Réussi", cancelled: "Annulé", failed: "Échoué", unknown: "À vérifier"
};
export const origins = { studio: "Bambu Studio", manual: "Saisie", maker: "MakerWorld", lan: "Agent local", catalog: "Collection" };
const finished = new Set(["success", "failed", "cancelled"]);
const known = n => Number.isFinite(n) && n >= 0;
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
  for (const key of ["s","estimatedS","estimatedG","g","kwh","qty"]) {
    if (r[key] != null && !known(r[key])) throw Error("Mesure du journal non valide.");
  }
  if (r.qty != null && !(Number.isSafeInteger(r.qty) && r.qty > 0)) throw Error("Indique un nombre entier positif ou laisse la quantité vide.");
  if (r.makerworld && !/^https:\/\/(?:[a-z0-9-]+\.)*makerworld\.com(?:\/|$)/i.test(r.makerworld)) throw Error("Lien MakerWorld non valide.");
  if (r.jobId && !/^[a-f0-9]{32}$/i.test(r.jobId)) throw Error("Référence locale incorrecte.");
  seconds(r.display);
  seconds(r.plannedDisplay);
  return r;
}

export function entry(form) {
  return checkEntry({
    id: form.id || crypto.randomUUID(), title: clean(form.title), origin: form.origin || "manual",
    date: clean(form.date), time: clean(form.time), machine: clean(form.machine), plate: clean(form.plate),
    modelId: form.modelId || null, jobId: form.jobId || null, importKey: form.importKey || null,
    status: form.status, display: finished.has(form.status) ? clean(form.display) : "",
    plannedDisplay: finished.has(form.status) ? clean(form.plannedDisplay) : clean(form.display || form.plannedDisplay),
    s: seconds(form.actual), estimatedS: seconds(form.forecast),
    estimatedG: numeric(form.estimatedG), g: numeric(form.g), kwh: numeric(form.kwh), qty: numeric(form.qty),
    material: clean(form.material), note: clean(form.note), makerworld: clean(form.makerworld)
  });
}

function key(r) {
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
  if (editId && !db.journal?.some(r => r.id === editId)) throw Error("Tâche introuvable.");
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
    if (ids.has(row.id) || ((row.time || row.importKey) && keys.has(key(row))) || (row.importKey && keys.has(row.importKey)) ||
        (row.jobId && jobs.has(row.jobId))) continue;
    index(row);
    added.push(row);
  }
  if (editId && added.length !== 1) throw Error("Cette tâche figure déjà dans le journal.");
  return { db: { ...db, journal: [...added, ...others] }, added: added.length, skipped: rows.length - added.length };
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
    ...p, origin: "catalog", title: p.title || models.get(p.modelId) || "Sans modèle"
  }));
  const journal = [...confirmed, ...(db.journal || [])];
  const recorded = new Map(journal.filter(r => r.jobId).map(r => [r.jobId, r]));
  for (const j of observations(db)) {
    const found = recorded.get(j.id);
    if (found) {
      if (!isDone(found) && finished.has(lanStatus[j.state])) {
        const index = journal.indexOf(found);
        journal[index] = { ...found, suggested: lanStatus[j.state] };
      }
      continue;
    }
    if (!Number.isFinite(Date.parse(j.firstSeen))) continue;
    const d = new Date(j.firstSeen);
    journal.push({ id: "lan:" + j.id, jobId: j.id, pending: true, title: j.name || "Sans titre",
      date: dateFormat.format(d), time: localTime(d), status: lanStatus[j.state] || "unknown",
      observed: j.observedMin, origin: "lan", observedAt: j.lastSeen });
  }
  return journal.sort((a,b) => b.date.localeCompare(a.date) || (b.time || "").localeCompare(a.time || ""));
}

// Only completed jobs contribute. Rounded screen values stay in their own
// field. Forecasts are never counted as runtime or as filament consumption.
export function figure(row, settings = {}) {
  const displayedS = isDone(row) ? seconds(row.display) : null;
  const plannedS = seconds(row.plannedDisplay);
  const measured = known(row.s);
  const elapsed = !isDone(row) ? null : measured ? row.s : displayedS;
  const rates = row.rates || settings;
  const estimatedKwh = known(row.kwh) ? null : row.estimatedKwh ??
    (known(elapsed) && known(rates.watts) && rates.watts > 0 ? elapsed * rates.watts / 3600000 : null);
  const energy = row.kwh ?? estimatedKwh;
  const energyCost = row.energyCost ?? (known(energy) && known(rates.kwh) ? energy * rates.kwh : null);
  const projectedMaterial = !known(row.g) && known(row.estimatedG) && row.status === "success";
  const grams = row.g ?? (projectedMaterial ? row.estimatedG : null);
  const filamentCost = row.filamentCost ?? (known(grams) && known(rates.kg) ? grams * rates.kg / 1000 : null);
  const complete = known(energyCost) && known(filamentCost);
  const subtotal = known(energyCost) || known(filamentCost) ? (energyCost || 0) + (filamentCost || 0) : null;
  return { ...row, elapsed, displayedS, plannedS, estimatedKwh, energyCost, filamentCost, subtotal, projectedMaterial,
    cost: row.cost ?? (complete ? subtotal : null),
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
    elapsed: sum("elapsed"), measured: sum("s"), rounded: sum("displayedS", jobs.filter(j => !known(j.s))),
    grams: sum("g"), energy: sum("kwh"), projected: sum("estimatedKwh"),
    electricity: sum("energyCost"), material: sum("filamentCost"), subtotal: sum("subtotal"), complete: sum("cost")
  };
}
