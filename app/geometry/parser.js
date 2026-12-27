// Client-side inspection only. No G-code command or 3MF relationship is executed.
const MiB = 1024 * 1024;
const utf8 = new TextDecoder();
const malformed = () => { throw new Error("Archive 3MF illisible, chiffrée ou trop volumineuse."); };
const sum = values => values.length && values.every(Number.isFinite)
  ? Math.round(values.reduce((a, b) => a + b, 0) * 10000) / 10000 : null;
const positive = value => Number.isFinite(+value) && +value > 0 ? +value : null;
const clean = value => typeof value === "string" && value.trim()
  ? value.trim().replace(/[\x00-\x1f<>]/g, "").slice(0, 100) : null;
const types = values => [...new Set(values.map(clean).filter(Boolean))].slice(0,32).join(" + ") || null;
const crcTable = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let i = 0; i < 8; i++) n = (n >>> 1) ^ ((n & 1) ? 0xedb88320 : 0);
  return n;
});

// Inspect the central directory first. Read only requested files, with no disk extraction.
export async function unzip(file) {
  if (file.size < 22 || file.size > 1024 * MiB) malformed();
  const view = async (offset, length) => new DataView(await file.slice(offset, offset + length).arrayBuffer());
  const footer = await view(Math.max(0, file.size - 65557), 65557);
  let end = footer.byteLength - 22;
  while (end >= 0 && (footer.getUint32(end, true) !== 0x06054b50 ||
    end + 22 + footer.getUint16(end + 20, true) !== footer.byteLength)) end--;
  if (end < 0 || footer.getUint32(end + 4, true) !== 0) malformed();
  let count = footer.getUint16(end + 10, true);
  let size = footer.getUint32(end + 12, true);
  let start = footer.getUint32(end + 16, true);
  // Several CAD exporters always write ZIP64 headers, including for small parts.
  const u64 = (bytes, at) => Number(bytes.getBigUint64(at, true));
  if (count === 65535 || size === 0xffffffff || start === 0xffffffff) {
    if (end < 20 || footer.getUint32(end - 20, true) !== 0x07064b50) malformed();
    const pointer = u64(footer, end - 12);
    if (pointer + 56 > file.size) malformed();
    const extended = await view(pointer, 56);
    if (extended.getUint32(0, true) !== 0x06064b50 || u64(extended, 16)) malformed();
    count = u64(extended, 32);
    size = u64(extended, 40);
    start = u64(extended, 48);
  }
  if (count > 8192 || !count || size > 8 * MiB || start + size > file.size - 22) malformed();
  const directory = await view(start, size);
  const entries = new Map();
  const key = name => name.replace(/\\/g, "/").replace(/^\/+/, "").toLowerCase();
  for (let i = 0, p = 0; i < count; i++) {
    if (p + 46 > size || directory.getUint32(p, true) !== 0x02014b50) malformed();
    const u16 = n => directory.getUint16(p + n, true);
    const u32 = n => directory.getUint32(p + n, true);
    const length = u16(28);
    if (!length || p + 46 + length > size) malformed();
    const name = utf8.decode(new Uint8Array(directory.buffer, p + 46, length));
    if (entries.has(key(name))) malformed();
    const entry = {
      name, flags: u16(8), method: u16(10), crc: u32(16), compressed: u32(20),
      length: u32(24), offset: u32(42)
    };
    const extra = p + 46 + length, limit = extra + u16(30);
    if (limit > size) malformed();
    for (let cursor = extra; cursor + 4 <= limit;) {
      const id = directory.getUint16(cursor, true);
      const next = cursor + 4 + directory.getUint16(cursor + 2, true);
      if (next > limit) malformed();
      if (id === 1) {
        let value = cursor + 4;
        for (const field of ["length", "compressed", "offset"]) {
          if (entry[field] !== 0xffffffff) continue;
          if (value + 8 > next) malformed();
          entry[field] = u64(directory, value);
          value += 8;
        }
      }
      cursor = next;
    }
    entries.set(key(name), entry);
    p += 46 + length + u16(30) + u16(32);
  }
  let expanded = 0;
  async function read(name, maxBytes = 256 * MiB) {
    const entry = entries.get(key(name));
    if (!entry) return null;
    const { flags, method, crc, compressed, length, offset } = entry;
    if ((flags & 1) || ![0, 8].includes(method) || offset + 30 > start ||
      length > Math.min(maxBytes, 256 * MiB) || (expanded += length) > 512 * MiB) malformed();
    const local = await view(offset, 30);
    if (local.getUint32(0, true) !== 0x04034b50 || local.getUint16(8, true) !== method) malformed();
    const dataStart = offset + 30 + local.getUint16(26, true) + local.getUint16(28, true);
    if (dataStart + compressed > start) malformed();
    const input = file.slice(dataStart, dataStart + compressed).stream();
    const stream = method === 0 ? input : input.pipeThrough(new DecompressionStream("deflate-raw"));
    const reader = stream.getReader();
    const output = new Uint8Array(length);
    let cursor = 0, checksum = -1;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (cursor + value.length > length) { await reader.cancel(); malformed(); }
      output.set(value, cursor);
      cursor += value.length;
      for (let i = 0; i < value.length; i++) checksum = (checksum >>> 8) ^ crcTable[(checksum ^ value[i]) & 255];
    }
    if (cursor !== length || ((~checksum) >>> 0) !== crc) malformed();
    return output;
  }
  return { names: [...entries.values()].map(item => item.name), read };
}

function elapsed(input) {
  if (!input) return null;
  const clock = input.trim().match(/^(\d+):(\d{2}):(\d{2})$/);
  if (clock) return +clock[1] * 3600 + +clock[2] * 60 + +clock[3];
  let value = 0;
  for (const [, number, unit] of input.matchAll(/(\d+(?:\.\d+)?)\s*([dhms])/gi))
    value += +number * ({ d: 86400, h: 3600, m: 60, s: 1 })[unit.toLowerCase()];
  return positive(Math.round(value)) || positive(input);
}

const valuesOf = value => Array.isArray(value) ? value.slice(0,128) : String(value ?? "").split(/[;,]/,128);
const switchValue = value => ["0","1","true","false"].includes(String(value)) ? ["1","true"].includes(String(value)) : null;
const numeric = value => {
  const part = String(value ?? "").trim().replace(/%$/, "");
  return part && Number.isFinite(+part) && +part >= 0 ? +part : null;
};
function palette(values) {
  return [...new Set(values.map(value => String(value ?? "").trim().match(/^#?[0-9a-f]{6}(?:[0-9a-f]{2})?$/i)?.[0])
    .filter(Boolean).map(s => "#" + s.replace(/^#/, "").substring(0,6).toUpperCase()))];
}
function profileInfo(project, selected = []) {
  const get = key => {
    const all = valuesOf(project[key]);
    return selected.length ? selected.map(index => all[index-1]) : all;
  };
  const filamentCosts=get("filament_cost").map(numeric);
  const kgCost=filamentCosts.length && filamentCosts.every(n=>n===filamentCosts[0]) ? filamentCosts[0] : null;
  const nozzles=[...new Set(valuesOf(project.nozzle_diameter).map(positive).filter(Boolean))];
  const infill=numeric(project.sparse_infill_density ?? project.fill_density);
  return {
    material: types(get("filament_type")),
    colors:palette(get(project.filament_colour ? "filament_colour" : "filament_color")),
    nozzle:nozzles.length===1 ? nozzles[0] : null,
    ...(nozzles.length>1 ? {nozzles} : {}),
    infill:infill!=null && infill<=100 ? infill : null,
    support:switchValue(project.enable_support),
    infillPattern:clean(project.sparse_infill_pattern || project.fill_pattern),
    walls:positive(project.wall_loops || project.perimeters),
    profilePriceKg:kgCost,
    printer:clean(project.printer_model || project.printer_settings_id),
    layer:positive(project.layer_height)
  };
}
function parseGcode(text) {
  const field = expression => text.match(expression)?.[1]?.trim() || null;
  const total = value => value ? positive(sum(value.split(",").map(Number))) : null;
  const seconds = elapsed(field(/;\s*total estimated time\s*[:=]\s*([^;\r\n]+)/i)) ??
    elapsed(field(/;\s*estimated printing time(?: \(normal mode\))?\s*[:=]\s*([^;\r\n]+)/i)) ??
    elapsed(field(/;\s*model printing time\s*[:=]\s*([^;\r\n]+)/i)) ??
    positive(field(/;\s*TIME:\s*([\d.]+)/i));
  const grams = total(field(/;\s*total filament weight\s*\[g\]\s*[:=]\s*([0-9., \t]+)/i)) ??
    total(field(/;\s*(?:total )?filament used\s*\[g\]\s*[:=]\s*([0-9., \t]+)/i));
  const mm = total(field(/;\s*(?:total filament length|filament used)\s*\[mm\]\s*[:=]\s*([0-9., \t]+)/i));
  const meters = mm ? mm / 1000 : total(field(/;\s*(?:total filament length|filament used)\s*\[m\]\s*[:=]\s*([0-9., \t]+)/i))
    ?? positive(field(/;\s*filament used:\s*([\d.]+)\s*m\b/i));
  const selections = field(/;\s*filament:\s*([0-9, \t]+)/i)?.split(",").map(positive).filter(Boolean) || [];
  const settings = Object.fromEntries(Array.from(text.matchAll(/^;[ \t]*(filament_type|filament_colou?r|filament_cost|printer_model|printer_settings_id|layer_height|nozzle_diameter|sparse_infill_density|fill_density|enable_support|sparse_infill_pattern|fill_pattern|wall_loops|perimeters)[ \t]*[:=][ \t]*([^\r\n]+)/gim),
    ([, key, val]) => [key.toLowerCase(), val.trim()]));
  const weight = expression => {
    const grams=field(expression);
    return grams ? sum(grams.split(",").map(numeric)) : null;
  };
  return {
    seconds, grams, meters, ...profileInfo(settings,selections),
    filamentVolume:total(field(/;\s*(?:total filament volume|filament used)\s*\[cm(?:\^?3|³)\]\s*[:=]\s*([0-9., \t]+)/i)),
    layerCount:positive(field(/;\s*(?:total layer number|total layers|layer_count)\s*[:=]\s*([0-9]+)/i)),
    maxHeight:positive(field(/;\s*(?:max_z_height|MAXZ)\s*[:=]\s*([0-9.]+)/i)),
    // Only explicit masses. Purge volumes and wipe tower lengths are not masses.
    waste:weight(/;\s*(?:total )?(?:waste|wasted filament)(?: weight)?\s*\[g\]\s*[:=]\s*([0-9., \t]+)/i),
    purge:weight(/;\s*(?:total )?(?:flush(?:ed)?|purge)(?: filament)?(?: weight)?\s*\[g\]\s*[:=]\s*([0-9., \t]+)/i),
    supports:weight(/;\s*(?:total )?supports?(?: filament| material)?(?: weight)?\s*\[g\]\s*[:=]\s*([0-9., \t]+)/i),
    slicerCost:numeric(field(/;\s*(?:total )?filament cost\s*[:=]\s*([0-9.]+)/i))
  };
}

// Read the comment blocks at both ends, excluding the bulk of the toolpath.
async function gcode(file) {
  const head = await file.slice(0, MiB).text();
  const tail = file.size > MiB ? await file.slice(Math.max(MiB, file.size - MiB)).text() : "";
  return parseGcode(head + (file.size>2*MiB?"\n":"") + tail);
}

// Read only Bambu metadata attributes, never resolve XML entities or load external resources.
function tags(xml, expression) {
  const result = [];
  for (const [tag] of xml.matchAll(expression)) {
    result.push(Object.fromEntries(Array.from(
      tag.matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g),
      ([, key, a, b]) => [key, a ?? b]
    )));
  }
  return result;
}

function plateInfo(body, fallbackIndex) {
  const meta = Object.fromEntries(tags(body, /<metadata\b[^>]*>/gi).map(m => [m.key, m.value]));
  const used = tags(body, /<filament\b[^>]*>/gi)
    .filter(f => positive(f.used_g) || positive(f.used_m) || (f.used_g == null && f.used_m == null));
  const total = key => positive(sum(used.map(f => f[key] == null ? null : Number(f[key]))));
  return {
    index: positive(meta.index) || fallbackIndex,
    seconds: positive(meta.prediction),
    grams: positive(meta.weight) || total("used_g"),
    meters: total("used_m"),
    material: types(used.map(f => f.type)),
    colors: palette(used.map(f=>f.color || f.colour)),
    ...(used.length ? {filaments:used.map(f=>({material:clean(f.type), color:palette([f.color || f.colour])[0], g:numeric(f.used_g), m:numeric(f.used_m)}))} : {}),
    purge:numeric(meta.purge_g ?? meta.flush_g) ?? (used.length ? sum(used.map(f=>numeric(f.purge_g ?? f.flush_g))) : null),
    supports:numeric(meta.support_g) ?? (used.length ? sum(used.map(f=>numeric(f.support_g))) : null),
    waste:numeric(meta.waste_g),
    nozzle:positive(meta.nozzle_diameter || meta.nozzle_diameters),
    support:switchValue(meta.support_used ?? meta.enable_support),
    layerCount:positive(meta.layer_count),
    infill:numeric(meta.sparse_infill_density),
    printer: clean(meta.printer_model || meta.printer_model_id),
    layer: positive(meta.layer_height)
  };
}

export async function plateThumbnail(file, plate) {
  const zip = await unzip(file);
  const direct = (n, small="") => zip.names.find(path=>path.split("/").pop().toLowerCase()==="plate_"+n+small+".png");
  const name = plate ? direct(plate) || direct(plate,"_small") : direct(1) ||
    zip.names.find(n => /(?:^|\/)thumbnail(?:_3mf)?\.png$/i.test(n)) ||
    zip.names.find(n => /(?:^|\/)plate_\d+(_small)?\.png$/i.test(n));
  if (!name) return null;
  const data = await zip.read(name, 4 * MiB);
  if (data.length < 24 || ![137, 80, 78, 71, 13, 10, 26, 10].every((v, i) => data[i] === v)) return null;
  const view = new DataView(data.buffer);
  if (view.getUint32(16) > 4096 || view.getUint32(20) > 4096) return null;
  return new Blob([data], {type:"image/png"});
}

async function analyze3mf(file) {
  const zip = await unzip(file);
  if (!zip.names.some(n => /\.(model|gcode)$/i.test(n) || /slice_info\.config$/i.test(n)))
    throw new Error("Le fichier ne contient ni modèle 3MF ni plateau tranché.");
  const text = async name => utf8.decode(await zip.read("Metadata/" + name + ".config", 8 * MiB) || new Uint8Array());
  let project = {};
  try { project = JSON.parse(await text("project_settings") || "{}") || {}; } catch { /* Optional metadata */ }
  const slice = await text("slice_info");
  const estimates = new Map();
  for (const [, body] of slice.matchAll(/<plate\b[^>]*>([\s\S]*?)<\/plate\s*>/gi)) {
    const plate = plateInfo(body, estimates.size + 1);
    estimates.set(plate.index, plate);
  }
  const paths = zip.names.filter(name => /\.gcode$/i.test(name));
  if (paths.length > 128) malformed();
  for (const [i, path] of paths.entries()) {
    const index = positive(path.match(/plate_(\d+)\.gcode$/i)?.[1]) || i + 1;
    const info = estimates.get(index) || {index};
    try {
      const backup = await gcode(new Blob([await zip.read(path)]));
      for (const [field, value] of Object.entries(backup)) {
        if (info[field]==null || (field==="colors" && !info.colors.length)) info[field]=value;
      }
    } catch (error) {
      // Keep plate-level metadata if a large toolpath exceeds the bounded decoder.
      if (!estimates.has(index)) throw error;
    }
    estimates.set(index, info);
  }
  const rows = [...estimates.values()];

  const names = new Set(zip.names.map(n => n.match(/(?:^|\/)plate_(\d+)\.png$/i)?.[1]).filter(Boolean));
  const model = await text("model_settings");
  const plates = Math.max(rows.length, names.size, (model.match(/<plate\b/gi) || []).length, 1);
  const modelMetadata=tags(model, /<metadata\b[^>]*>/gi);
  const objectSettings={};
  for (const key of ["layer_height","enable_support","sparse_infill_density","sparse_infill_pattern","wall_loops","nozzle_diameter"]) {
    const all=new Set(modelMetadata.filter(tag=>tag.key===key).map(tag=>tag.value).filter(Boolean));
    if (all.size===1) objectSettings[key]=[...all][0];
  }
  // Never report a partial total as an estimate for a whole project.
  const total = field => rows.length === plates ? sum(rows.map(r => r[field])) : null;
  const extruders = [...new Set(modelMetadata
    .filter(tag=>tag.key==="extruder").map(tag=>positive(tag.value)).filter(Boolean))];
  const profile=profileInfo({...objectSettings,...project},extruders);
  const common = key => {
    const set = new Set(rows.map(r => r[key]).filter(n => n!=null));
    return set.size===1 ? [...set][0] : null;
  };
  const colors=palette(rows.flatMap(r=>r.colors || []));
  return {
    ...profile,
    seconds:total("seconds"), grams:total("grams"), meters:total("meters"), plates,
    waste:total("waste"), purge:total("purge"), supports:total("supports"), slicerCost:total("slicerCost"),
    material:types(rows.flatMap(r=>r.material?.split(" + ") || [])) || profile.material,
    printer:profile.printer || rows.find(r=>r.printer)?.printer || null,
    layer:common("layer") ?? profile.layer,
    filamentVolume:total("filamentVolume"),
    layerCount:plates===1 ? common("layerCount") : null,
    maxHeight:plates===1 ? common("maxHeight") : null,
    support:common("support") ?? profile.support,
    profilePriceKg:common("profilePriceKg") ?? profile.profilePriceKg,
    infillPattern:common("infillPattern") ?? profile.infillPattern,
    walls:common("walls") ?? profile.walls,
    colors:colors.length ? colors : profile.colors,
    nozzle:common("nozzle") ?? profile.nozzle,
    infill:common("infill") ?? profile.infill,
    ...(rows.length ? {plateDetails:rows} : {})
  };
}

export async function analyze(file) {
  if (/\.3mf$/i.test(file.name)) return analyze3mf(file);
  if (/\.(gcode|gco|g)$/i.test(file.name)) return {...await gcode(file), plates:1};
  return {};
}
