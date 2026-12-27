import { asAmount, fallbackCosts, readCosts } from "./profit.js";

// Use the same unit as the stock ledger. No rounding to whole grams or cents.
const scale = 1e6;
const finite = n => Number.isFinite(n) && n >= 0 ? n : null;
const amount = value => finite(asAmount(value));
function mass(value) {
  const grams = amount(value);
  if (grams === null) return null;
  const n = Math.round(grams * scale);
  return Number.isSafeInteger(n) && Math.abs(grams * scale - n) < .00001 ? n : null;
}
const text = s => typeof s === "string" ? s.trim().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
  .toUpperCase().replace(/\s+/g, " ") : "";
const rgb = value => /^#[0-9A-F]{6}$/.test(text(value)) ? text(value) : "";

function material(value) {
  const name = text(value).replace(/\s+@BBL\b.*$/, "")
    .replace(/^(BAMBU LAB|BAMBU|GENERIC|GENERIQUE) /, "").replace(/^PLA MAT$/, "PLA MATTE");
  return /^[A-Z][A-Z0-9 ._+-]{0,49}$/.test(name) && !/\s\+|\+\s/.test(name) &&
    !["UNKNOWN", "INCONNU", "INCONNUE", "AUTRE"].includes(name) ? name : "";
}

// Only ordinary finishes share a family. Never strip a technical modifier
// such as CF, GF, support, or a flexible filament's hardness.
function family(name) {
  if (["PLA BASIC", "PLA MATTE"].includes(name)) return "PLA";
  if (["PETG BASIC", "PETG HF"].includes(name)) return "PETG";
  return name;
}

function monochrome(s) {
  const name = text(s.colorName || (!rgb(s.color) ? s.color : ""));
  const black = /\b(NOIR|NOIRE|BLACK)\b/.test(name);
  const white = /\b(BLANC|BLANCHE|WHITE)\b/.test(name);
  if (black || white) return black && white ? "" : black ? "black" : "white";
  const hex = rgb(s.color);
  if (!hex) return "";
  const channels = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
  const min = Math.min(...channels), max = Math.max(...channels);
  if (max - min > 14) return "";
  return max <= 38 ? "black" : min >= 232 ? "white" : "";
}

function describe(spec) {
  const source = Array.isArray(spec.parts) && spec.parts.length ? spec.parts : [spec];
  const declared = material(spec.material);
  const invalid = source.some(p => p?.grams != null && p.grams !== "" && mass(p.grams) === null);
  const parts = source.map(p => ({
    material: material(p?.material || declared),
    color: rgb(p?.color),
    weight: mass(p?.grams ?? (source.length === 1 ? spec.grams : null))
  })).filter(p => p.weight !== 0);
  const sum = parts.every(p => p.weight !== null) ? parts.reduce((n, p) => n + p.weight, 0) : null;
  const total = spec.grams == null || spec.grams === "" ? sum : mass(spec.grams);
  const weight = Number.isSafeInteger(total) && total > 0 ? total : null;
  const families = new Set(parts.map(p => family(p.material)));
  const mixed = /[\/;,]|\s\+|\+\s/.test(text(spec.material));
  const conflict = declared && families.size === 1 && !families.has(family(declared));
  return { parts, sum, weight, families, mixed, invalid, conflict };
}

function requirements(info, mode) {
  const { weight, parts, sum, families } = info;
  if (!weight) return "Le poids du plateau reste à préciser dans le trancheur.";
  if (!parts.length || parts.some(p => !p.material)) return "Précise la matière de chaque filament.";
  if (info.invalid || (sum !== null && sum !== weight))
    return "La somme des filaments ne correspond pas au poids du plateau.";
  if (info.conflict) return "La matière du modèle diffère de celle du tranchage.";
  if (mode !== "original") {
    if (info.mixed || families.size !== 1) return "Plusieurs matières sont nécessaires. Vérifie les supports et les profils.";
    return [{ material: family(parts[0].material), weight, color: mode }];
  }
  if (parts.some(p => !p.color || !p.weight))
    return "Indique la couleur et le poids de chaque filament utilisé.";
  const groups = new Map();
  for (const p of parts) {
    const key = p.material + p.color;
    if (!groups.has(key)) groups.set(key, { ...p });
    else groups.get(key).weight += p.weight;
  }
  // Satisfy exact ranges before a generic PLA or PETG requirement.
  return [...groups.values()].sort((a, b) =>
    Number(a.material === family(a.material)) - Number(b.material === family(b.material)));
}

function candidates(spools) {
  const ids = new Set();
  const duplicates = new Set();
  const reels = [];
  for (const s of spools) {
    if (!s || s.archived || s.incoming || typeof s.id !== "string" || !s.id.trim()) continue;
    if (ids.has(s.id)) duplicates.add(s.id);
    ids.add(s.id);
    const left = mass(s.remaining);
    const total = mass(s.total);
    const remaining = s.unweighed || (s.total != null && (!total || left > total)) ? null : left;
    const price = amount(s.price);
    reels.push({
      id: s.id, material: material(s.material), color: rgb(s.color), mono: monochrome(s),
      loaded: /^(A[1-4]|EXT)$/.test(text(s.slot)), estimated: !!s.estimatedStock,
      remaining, rate: price !== null && total ? finite(price * scale / total) : null,
    });
  }
  return reels.filter(s => !duplicates.has(s.id));
}

function allocate(reels, needs, mode) {
  const unknown = reason => ({ status: "unknown", reason, missingGrams: null });
  if (typeof needs === "string") return unknown(needs);
  if (!reels) return unknown("Le stock de filaments est indisponible.");
  const chosen = new Map();
  let short = 0, uncertain = false, firstMissing;
  for (const need of needs) {
    const matches = [];
    let best = 0, verify = false;
    for (const s of reels) {
      if (s.material !== need.material && family(s.material) !== need.material) continue;
      if ((mode === "original" ? s.color : s.mono) !== need.color) continue;
      if (s.remaining === null) { verify = true; continue; }
      const reserved = chosen.get(s) || 0;
      const available = s.remaining - reserved;
      best = Math.max(best, available);
      if (available < need.weight) continue;
      // An estimated balance near the limit warrants a weighing before printing.
      if (s.estimated && s.remaining < Math.ceil((reserved + need.weight) * 105 / 100)) {
        verify = true;
        continue;
      }
      matches.push(s);
    }
    if (!matches.length) {
      if (verify) uncertain = true;
      else { short += need.weight - best; firstMissing ??= need; }
      continue;
    }
    matches.sort((a, b) => Number(b.loaded) - Number(a.loaded) ||
      Number(a.estimated) - Number(b.estimated) || a.remaining - b.remaining);
    const selected = matches[0];
    chosen.set(selected, (chosen.get(selected) || 0) + need.weight);
  }
  if (short) {
    const color = mode === "original" ? firstMissing.color : mode === "black" ? "noir" : "blanc";
    return { status: "missing", missingGrams: short / scale,
      reason: "Stock insuffisant en " + firstMissing.material + " " + color + ". Chaque filament doit tenir sur une bobine." };
  }
  if (uncertain) return unknown("Pèse la bobine compatible. Une marge de 5 % est prévue sur les soldes estimés.");
  const selected = [...chosen.keys()];
  const reserve = selected.some(s => !s.loaded);
  const buffered = selected.some(s => s.estimated);
  return { status: "ok", chosen, missingGrams: 0, buffered,
    reason: (reserve ? "Stock suffisant. Prévois de charger une bobine de réserve." : "Filament suffisant sur les bobines chargées.") +
      (buffered ? " Marge de 5 % vérifiée sur le stock estimé." : "") };
}

function fabrication(settings, seconds) {
  // This is one print. Sales fees, packaging and expected retries do not enter.
  const inputs = { ...fallbackCosts };
  for (const k of ["kg", "kwh", "watts", "machine", "lifetime", "ams", "amsLifetime", "accessories", "maintenance"]) {
    if (settings?.[k] !== undefined) inputs[k] = settings[k];
  }
  const { values: cost } = readCosts(inputs);
  const hours = amount(seconds) / 3600;
  const energy = cost && hours > 0 ? finite(hours * cost.watts / 1000) : null;
  const electricity = energy === null ? null : finite(energy * cost.kwh);
  const equipment = hours > 0 && cost?.machine != null ?
    finite(hours * ((cost.machine + cost.accessories) / cost.lifetime + cost.ams / cost.amsLifetime + cost.maintenance)) : null;
  return { energy, electricity, equipment, rate: cost ? cost.kg / 1000 : null };
}

export function filamentPlan(db, spec = {}) {
  const info = describe(spec ?? {});
  const reels = Array.isArray(db?.spools) ? candidates(db.spools) : null;
  const { energy, electricity, equipment, rate } = fabrication(db?.settings, spec?.seconds);
  function plan(mode) {
    const match = allocate(reels, requirements(info, mode), mode);
    const allocations = [];
    let fallback = false, filament = 0;
    const rows = match.chosen || (info.weight ? [[null, info.weight]] : []);
    for (const [s, n] of rows) {
      const grams = n / scale;
      if (s) allocations.push({ spoolId: s.id, grams });
      if (s?.rate == null) fallback = true;
      const price = s?.rate ?? rate;
      filament = price === null || filament === null ? null : finite(filament + grams * price);
    }
    if (!info.weight) filament = null;
    const total = [filament, electricity, equipment].includes(null) ? null : finite(filament + electricity + equipment);
    const estimated = !!(fallback || match.buffered || mode !== "original");
    let reason = match.reason;
    if (fallback && filament !== null) reason += " Tarif au kilo indicatif.";
    if (mode !== "original" && info.weight && !info.invalid && !info.mixed && info.families.size === 1)
      reason += " Estimation à poids constant. Retranche le modèle avant impression.";
    return { status: match.status, reason, allocations, filament, electricity, equipment,
      total, energy, estimated, missingGrams: match.missingGrams };
  }
  return { original: plan("original"), black: plan("black"), white: plan("white") };
}
