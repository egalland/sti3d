import { checkEntry } from "./journal.js";
import { checkBook } from "./pieceBook.js";
import { validTagRef } from "./live-x2d.js";

// .strate v1 = magic[8] + version:u32le + JSON length:u32le + SHA256(JSON)[32]
// followed by UTF-8 JSON and the original, uncompressed files. Offsets start
// after JSON. Binary content appears once per hash, even for shared previews.
const encoder = new TextEncoder();
const magic = encoder.encode("STRATE\r\n");
const HEADER = 48;
const MAX_MANIFEST = 16 * 1024 * 1024;
const MAX_FILE = 90 * 1024 * 1024;
const SHA = /^[a-f0-9]{64}$/;
const plain = x => x !== null && typeof x === "object" && !Array.isArray(x);
const text = x => typeof x === "string" && x.trim().length > 0;
const validDate = d => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d) &&
  Number.isFinite(Date.parse(d)) && new Date(d).toISOString().slice(0, 10) === d;
function check(ok, message = "Structure de données STI3D invalide.") {
  if (!ok) throw new Error(message);
}

function checkTree(value, depth = 0) {
  check(depth <= 32, "Arborescence trop profonde.");
  if (value == null || typeof value === "boolean" || typeof value === "string") return;
  if (typeof value === "number") return check(Number.isFinite(value));
  check(plain(value) || Array.isArray(value));
  for (const [k, item] of Object.entries(value)) {
    check(!["__proto__", "prototype", "constructor"].includes(k), "Clé de données interdite.");
    if (item != null && item !== "" && /^(?:link|url|href|src|makerworld(?:url|link)?)$/i.test(k)) {
      let url;
      try { url = new URL(item); } catch { /* rejected below */ }
      check(typeof item === "string" && url?.protocol === "https:" &&
        !url.username && !url.password && !url.port &&
        /(^|\.)makerworld\.com$/i.test(url.hostname), "Lien MakerWorld non valide.");
    }
    checkTree(item, depth + 1);
  }
}

function unique(rows, label) {
  check(Array.isArray(rows), "Liste manquante · " + label);
  const ids = new Set();
  for (const r of rows) {
    check(plain(r) && text(r.id) && !ids.has(r.id), "Identifiant absent ou répété · " + label);
    ids.add(r.id);
  }
  return ids;
}

function* descriptors(db) {
  if (db.galleryPack != null) {
    check(db.galleryPack.type === "application/zip", "Archive de galerie invalide.");
    yield db.galleryPack;
  }
  if (db.galleryAuto != null) {
    check(plain(db.galleryAuto), "Liste de captures 3D invalide.");
    for (const file of Object.values(db.galleryAuto)) {
      check(plain(file) && file.type==="application/zip" && file.size>22 && file.size<=32*1024*1024 &&
        !file.seed && !file.gzip && ["project","paths"].includes(file.source) &&
        Number.isSafeInteger(file.count) && file.count>0 && file.count<=128, "Capture 3D invalide.");
      yield file;
    }
  }
  if (db.galleryFiles != null) {
    check(plain(db.galleryFiles), "Associations de galerie invalides.");
    for (const file of Object.values(db.galleryFiles)) {
      check(/\.(glb|stl|3mf)$/i.test(file?.name), "Modèle de galerie invalide.");
      yield file;
    }
  }
  for (const row of db.journal ?? []) {
    if (row.preview != null) {
      check(["image/webp","image/png","image/jpeg"].includes(row.preview.type) && (!row.preview.seed || row.preview.type==="image/webp"), "Vignette de journal invalide.");
      yield row.preview;
    }
    if (row.timelapse != null) {
      const t=row.timelapse;
      check(plain(t)&&t.type==="video/mp4"&&!t.seed&&!t.gzip&&t.size>0&&Number.isSafeInteger(t.durationMs)&&
        t.durationMs>=0&&t.durationMs<=86400000,"Timelapse de journal invalide.");
      yield t;
    }
  }
  for (const model of db.models) {
    if (model.cover != null) yield model.cover;
    yield* model.photos ?? [];
    for (const v of model.versions) {
      if (v.cover != null) yield v.cover;
      yield* v.files;
    }
  }
}

function inspectDatabase(db) {
  checkTree(db);
  checkBook(db.pieceBook);
  check(plain(db) && plain(db.settings) && (db.live == null || plain(db.live)));
  unique(db.models, "modèles");
  unique(db.prints, "impressions");
  const spoolIds = unique(db.spools, "bobines");
  const versions = new Map(), binaries = new Map(), jobIds = new Set();
  for (const m of db.models) {
    check(text(m.name) && text(m.category) && ["ChatGPT", "Externe", "Personnel"].includes(m.source),
      "Fiche de modèle incomplète.");
    check(["todo", "printing", "success", "failed", "archived"].includes(m.status), "Statut de modèle inconnu.");
    check(Array.isArray(m.tags) && m.tags.every(text) && Array.isArray(m.history) &&
      Array.isArray(m.photos) && Array.isArray(m.versions) && m.versions.length > 0);
    versions.set(m.id, unique(m.versions, "versions"));
    for (const v of m.versions) check(text(v.label) && plain(v.meta) && Array.isArray(v.files));
  }
  for (const p of db.prints) {
    check(versions.get(p.modelId)?.has(p.versionId), "Impression sans version correspondante.");
    check(validDate(p.date) && ["success", "failed", "cancelled"].includes(p.status) &&
      Number.isSafeInteger(p.qty) && p.qty > 0, "Impression invalide.");
    for (const field of ["time", "machine", "plate", "title"]) check(p[field] == null || typeof p[field] === "string");
    if (p.jobId != null) {
      check(!jobIds.has(p.jobId), "Relevé d’impression en double.");
      jobIds.add(p.jobId);
    }
    for (const key of ["s", "g", "m", "kwh", "cost", "waste", "purge", "supports"]) {
      check(p[key] == null || (Number.isFinite(p[key]) && p[key] >= 0), "Valeur d’impression invalide.");
    }
    check(p.allocations == null || Array.isArray(p.allocations));
    for (const a of p.allocations ?? []) {
      check(plain(a) && (!a.spoolId || spoolIds.has(a.spoolId)) &&
        Number.isFinite(a.g) && a.g >= 0, "Consommation de bobine invalide.");
    }
  }
  if (db.journalInitialized != null) check(typeof db.journalInitialized === "boolean");
  unique(db.journal ?? [], "journal");
  if(db.bambuRequest!=null)check(text(db.bambuRequest)&&Number.isFinite(Date.parse(db.bambuRequest)), "Demande Bambu invalide.");
  if(db.bambuSync!=null){
    const b=db.bambuSync;
    check(plain(b)&&text(b.at)&&Number.isFinite(Date.parse(b.at))&&Number.isSafeInteger(b.from)&&
      [b.added,b.completed,b.known,b.review].every(n=>Number.isSafeInteger(n)&&n>=0)&&
      Array.isArray(b.seen)&&b.seen.length<=4096&&b.seen.every(id=>typeof id==="string"&&/^[a-f0-9]{32}$/.test(id))&&
      Array.isArray(b.conflicts)&&b.conflicts.length<=40&&b.conflicts.every(c=>plain(c)&&text(c.name)&&validDate(c.date)&&text(c.time)),
      "Historique Bambu invalide.");
  }
  for (const row of db.journal ?? []) {
    checkEntry(row);
    check(row.origin !== "catalog" && !row.pending && (!row.modelId || versions.has(row.modelId)), "Lien de journal invalide.");
    if (row.jobId) {
      check(!jobIds.has(row.jobId), "Relevé d’impression en double.");
      jobIds.add(row.jobId);
    }
  }
  unique(db.x2dReview ?? [], "rapprochements X2D");
  for (const row of db.x2dReview ?? []) {
    checkEntry(row);
    check(row.origin === "lan" && row.autoSeq && row.partial && !row.pending &&
          !jobIds.has(row.jobId) && Array.isArray(row.possible) && row.possible.every(text),
          "Rapprochement X2D invalide.");
    jobIds.add(row.jobId);
  }
  for (const list of [db.observations ?? [], db.live?.jobs ?? []]) {
    unique(list, "relevés");
    for (const j of list) check(/^[0-9a-f]{32}$/i.test(j.id) && typeof j.name === "string" &&
      Number.isFinite(Date.parse(j.firstSeen)) && Number.isFinite(Date.parse(j.lastSeen)) &&
      Date.parse(j.lastSeen) >= Date.parse(j.firstSeen) && Number.isFinite(j.observedMin) && j.observedMin >= 0,
      "Relevé d’impression incorrect.");
  }
  const tags=new Set();
  for (const s of db.spools) {
    if(s.tagRef!=null){
      check(validTagRef(s.tagRef)&&!tags.has(s.tagRef),"Référence de bobine invalide ou dupliquée.");
      tags.add(s.tagRef);
    }
    if(s.profileRequest!=null){
      const r=s.profileRequest;
      check(plain(r)&&typeof r.id==="string"&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(r.id)&&
        text(r.source)&&/^(A[1-4]|Externe( [12])?)$/.test(r.source)&&
        text(r.at)&&Number.isFinite(Date.parse(r.at))&&typeof r.beforeProfileId==="string"&&
        /^(G[A-Z0-9]{4}|P[a-fA-F0-9]{7}|)$/.test(r.beforeProfileId)&&
        [r.before,r.after].every(p=>text(p)&&p.length<=100&&/ #[A-F0-9]{6}$/.test(p))&&r.before!==r.after,
        "Demande de profil invalide.");
    }
    if (s.incoming != null) check(typeof s.incoming==="boolean","Statut de réception invalide.");
    if (s.incoming) check(s.unweighed===true && s.remaining===null && !s.slot && s.total>0,
      "Une commande en attente ne peut pas être montée ou consommée.");
    if (s.refill != null) check(typeof s.refill==="boolean","Format de bobine invalide.");
    const unweighed = s.unweighed === true && s.remaining === null && (s.total === null || (Number.isFinite(s.total) && s.total > 0));
    const weighed = !s.unweighed && Number.isFinite(s.total) && s.total > 0 &&
      Number.isFinite(s.remaining) && s.remaining >= 0 && s.remaining <= s.total;
    check(text(s.material) && text(s.brand) && (weighed || unweighed) &&
      (s.slot == null || typeof s.slot === "string" && s.slot.length < 50) &&
      (s.price == null || Number.isFinite(s.price) && s.price >= 0) && Array.isArray(s.history),
      "Fiche de bobine invalide.");
  }
  for (const d of descriptors(db)) {
    check(plain(d) && text(d.name) && !/[\x00-\x1f/\\]/.test(d.name) && !/^\.{1,2}$/.test(d.name) &&
      typeof d.hash === "string" && SHA.test(d.hash) && Number.isSafeInteger(d.size) &&
      d.size >= 0 && d.size <= MAX_FILE, "Référence de fichier invalide ou supérieure à 90 Mio.");
    check(d.type == null || typeof d.type === "string" && !/[\x00-\x1f]/.test(d.type));
    check(d.libraryId == null || typeof d.libraryId === "string" && /^libfile_[\w-]+$/.test(d.libraryId),
      "Identifiant de fichier invalide.");
    if (binaries.has(d.hash)) {
      check(binaries.get(d.hash).size === d.size, "Même empreinte avec des tailles différentes.");
    } else binaries.set(d.hash, d);
  }
  return binaries;
}

// Pure, synchronous validation shared by the client and the persistence route.
export function validate(db) {
  inspectDatabase(db);
  return true;
}

const digest = async data => new Uint8Array(await crypto.subtle.digest("SHA-256", data));
const asHex = bytes => Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");
async function verify(blob, d) {
  check(blob?.size === d.size, "Taille incorrecte · " + d.name);
  // One bounded file at a time. Never materialize the whole archive as an ArrayBuffer.
  const hash = asHex(await digest(await blob.arrayBuffer()));
  check(hash === d.hash, "Empreinte SHA-256 incorrecte · " + d.name);
}

export async function exportBackup(db, { read, progress = () => {} }) {
  // A later save, e.g. a printer update, cannot change the manifest mid-export.
  const refs = inspectDatabase(db);
  const files = [];
  let offset = 0;
  for (const { hash, name, size } of refs.values()) {
    files.push({ hash, name, size, offset });
    offset += size;
  }
  const bytes = encoder.encode(JSON.stringify({
    format: "strate-3d", version: 1, createdAt: new Date().toISOString(), db, files
  }));
  check(bytes.byteLength <= MAX_MANIFEST, "Manifeste trop volumineux.");
  const header = new Uint8Array(HEADER);
  const view = new DataView(header.buffer);
  header.set(magic);
  view.setUint32(8, 1, true);
  view.setUint32(12, bytes.byteLength, true);
  header.set(await digest(bytes), 16);
  const chunks = [header, bytes];
  let i = 0;
  for (const d of refs.values()) {
    progress("Sauvegarde " + (++i) + "/" + refs.size + " · " + d.name);
    const blob = await read(d);
    await verify(blob, d);
    chunks.push(blob);
  }
  return new Blob(chunks, { type: "application/octet-stream" });
}

export async function importBackup(file, { write, progress = () => {} }) {
  const invalid = "Fichier de sauvegarde STI3D invalide ou incomplet.";
  check(file.size >= HEADER, invalid);
  const header = new Uint8Array(await file.slice(0, HEADER).arrayBuffer());
  const view = new DataView(header.buffer);
  check(magic.every((b, i) => b === header[i]), invalid);
  check(view.getUint32(8, true) === 1, "Version de sauvegarde non prise en charge.");
  const length = view.getUint32(12, true);
  const start = HEADER + length;
  check(length && length <= MAX_MANIFEST && start <= file.size, invalid);
  const bytes = await file.slice(HEADER, start).arrayBuffer();
  check((await digest(bytes)).every((b, i) => b === header[16 + i]), "Manifeste endommagé.");
  let data;
  try { data = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)); }
  catch { throw new Error(invalid); }
  check(data?.format === "strate-3d" && data.version === 1 && Array.isArray(data.files), invalid);
  const db = data.db;
  const refs = inspectDatabase(db);
  // Restaurer le stock ne rejoue jamais une ancienne demande d'écriture.
  for(const s of db.spools)if(s.profileRequest)s.profileRequest=null;
  check(data.files.length === refs.size, invalid);
  const records = [];
  let pos = start;
  for (const f of data.files) {
    const d = refs.get(f?.hash);
    check(d && f.name === d.name && f.size === d.size && f.offset === pos - start &&
      pos + d.size <= file.size, "Index de fichiers incohérent.");
    records.push({ d, blob: file.slice(pos, pos + d.size, d.type || "application/octet-stream") });
    refs.delete(d.hash);
    pos += d.size;
  }
  check(!refs.size && pos === file.size, invalid);
  for (const d of descriptors(db)) {
    delete d.seed;
    delete d.gzip;
    delete d.libraryId;
  }
  // Check all files before any write. Blobs are immutable slices of the input.
  // A failed upload leaves the previous database untouched. A retry is idempotent.
  for (const [i, { d, blob }] of records.entries()) {
    progress("Vérification " + (i + 1) + "/" + records.length + " · " + d.name);
    await verify(blob, d);
  }
  for (const [i, { d, blob }] of records.entries()) {
    progress("Restauration " + (i + 1) + "/" + records.length + " · " + d.name);
    await write(blob, d);
  }
  return db;
}
