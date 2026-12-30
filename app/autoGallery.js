import {unzip} from "./geometry/parser.js";

const token=s=>typeof s==="string"&&/^(?:[a-f0-9]{32})?$/.test(s);
const positive=t=>Number.isSafeInteger(t)&&t>=1577836800&&t<=Date.now()/1000+300;
const title=name=>String(name||"").normalize("NFKC").toLowerCase().trim().replace(/\s+/g," ");
const samePlate=(r,v)=>!r.plate||!v.plate||Number(r.plate)===Number(v.plate);

export function validCapture(c){
  return !!c&&typeof c==="object"&&!Array.isArray(c)&&(c.converter==null||c.converter===2)&&token(c.job)&&token(c.ref)&&positive(c.time)&&
    (c.end===0||positive(c.end)&&c.end>=c.time-30)&&
    typeof c.plate==="string"&&/^(?:[1-9]\d{0,2})?$/.test(c.plate)&&
    typeof c.name==="string"&&!!c.name.trim()&&c.name.length<=220&&!/[\x00-\x1f/\\]/.test(c.name);
}

// Never infer a job from a filename or the latest row alone. The relay cannot
// select a row by its database key or write to the journal or stock.
export function capturePlan(db,c){
  if(!validCapture(c))return {state:"invalid"};
  const rows=(db.journal||[]).filter(r=>!r.pending&&!r.undated&&
    (r.origin==="lan"||r.bambuHistory||r.id.startsWith("bambu:"))&&(!r.machine||/^x2d$/i.test(r.machine)));
  const matches=rows.filter(r=>c.job&&c.job===r.jobId||
    c.ref&&[r.bambuRef,r.bambuImageRef,r.id.startsWith("bambu:")&&r.jobId].includes(c.ref));
  const begins=r=>Math.abs(Date.parse(r.firstSeen)/1000-c.time);
  const ends=r=>Math.abs(Date.parse(r.lastSeen)/1000-c.end);
  const candidates=matches.length?matches:rows.filter(r=>
    samePlate(r,c)&&begins(r)<=35&&title(r.title)===title(c.name)&&
    (!c.end||r.status==="printing"||ends(r)<=60)&&
    (!c.job||r.origin!=="lan"||!r.jobId||r.jobId===c.job));
  if(candidates.length!==1)return {state:"wait"};
  const r=candidates[0];
  if(!samePlate(r,c)||c.ref&&(r.bambuRef||r.bambuImageRef)&&![r.bambuRef,r.bambuImageRef].includes(c.ref))return {state:"wait"};
  if(r.status!=="success")return {state:["cancelled","failed"].includes(r.status)?"skip":"wait"};
  if(!(begins(r)<=90||matches.length&&c.end&&ends(r)<=60))return {state:"wait"};
  const key=r.origin+":"+r.id;
  if(db.galleryFiles?.[key])return {state:"manual"};
  const old=db.galleryAuto?.[key];
  if(old&&!(old.converter==null&&c.converter===2))return {state:"done"};
  return {state:"need",key};
}

export function planCaptures(db,items) {
  const plans=items.map(c=>capturePlan(db,c));
  return plans.map(p=>p.key&&plans.some(q=>q!==p&&q.key===p.key)?"wait":p.state);
}

function check(ok){
  if(!ok)throw Error("Fichier de galerie automatique invalide.");
}
export async function inspectCapture(file){
  check(file.size>22&&file.size<=32*1024*1024);
  const zip=await unzip(file);
  const meta=JSON.parse(new TextDecoder().decode(await zip.read("index.json",16384)));
  const {pieces,source}=meta||{};
  check(meta?.version===1&&["project","paths"].includes(source)&&Array.isArray(pieces)&&
    pieces.length&&pieces.length<=128&&zip.names.length===pieces.length+1&&
    pieces.every((name,i)=>name===(i+1)+".glb"&&zip.names.includes(name)));
  return {pieces,source,zip};
}

export function attachCapture(db,c,file){
  const plan=capturePlan(db,c);
  if(plan.state!=="need")return plan.state;
  const prior=db.galleryAuto?.[plan.key];
  if(prior?.source==="project"&&file.source!=="project")return "done";
  db.galleryAuto={...db.galleryAuto,[plan.key]:c.converter===2?{...file,converter:2}:file};
  return "saved";
}
