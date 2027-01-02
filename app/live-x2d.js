export const connections={
  unpaired:'À associer', connecting:'Connexion en cours',waiting:'En attente d’un relevé',
  offline:'X2D hors connexion',auth_error:'Code LAN refusé',tls_error:'Certificat à vérifier',
  missing_cert:'Certificat manquant',storage_error:'Association à vérifier',stopped:'Collecteur arrêté',
  unknown:'Suivi indisponible',listening:'En direct',paired:'En attente de données'
}
export const phases={IDLE:'Au repos',RUNNING:'En impression',PAUSE:'En pause',INIT:'Initialisation',PREPARE:'Préparation',SLICING:'Tranchage',FINISH:'Impression terminée',CANCELLED:'Impression annulée',FAILED:'Échec de l’impression',UNKNOWN:'État non reçu'}
const safeText=(x,max)=>typeof x==='string'?x.replace(/[\x00-\x1f\u202a-\u202e\u2066-\u2069]/g,' ').trim().slice(0,max):''
function metric(x,max=100,integer=false){return Number.isFinite(x)&&x>=0&&x<=max&&(!integer||Number.isInteger(x))?x:null}
function timestamp(x){
 const t=typeof x==='string'&&x.length<=35&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|\+00:00)$/.test(x)?Date.parse(x):NaN
 return Number.isFinite(t)?t:0
}
function recent(at,now,seconds=90){
 const n=timestamp(at)
 return n>0&&now>=n-10000&&now-n<seconds*1000
}
export function normalizeSlot(value){
 const ams=/^AMS ([12]) · ([1-4])$/.exec(value)
 if(ams)return (ams[1]==='1'?'A':'B')+ams[2]
 return value==='Externe'?'Ext':value
}
// Le PC pseudonymise la puce. Aucun identifiant matériel brut n'est repris.
export const validTagRef=x=>typeof x==='string'&&/^[a-f0-9]{32}$/.test(x)&&!/^0+$/.test(x)
export function trayTraits(t){
 const profileId=typeof t.profileId==='string'&&/^(G[A-Z0-9]{4}|P[a-fA-F0-9]{7})$/.test(t.profileId)?t.profileId:null
 const tagRef=validTagRef(t.tagRef)?t.tagRef:null
 // Une puce, même mal renseignée, interdit toute écriture de profil.
 return {profileId,tagRef,writable:t.writable===true&&t.tagRef==null}
}
export function liveFields(d,now){
 if(!d||!recent(d.at,now))return null
 const phase=Object.hasOwn(phases,d.phase)?d.phase:'UNKNOWN'
 const running=['RUNNING','PAUSE','INIT','PREPARE','SLICING'].includes(phase)
 const trays=[]
 for(const t of (Array.isArray(d.trays)?d.trays:[]).slice(0,24)){
  if(!recent(t?.at,now,300)||!/^((AMS \d{1,3} · [1-4])|(Externe( [12])?))$/.test(t.slot))continue
  trays.push({slot:t.slot,material:safeText(t.material,50),at:t.at,...trayTraits(t),
    color:/^#[0-9a-f]{6}$/i.test(t.color)?t.color:null,remainingPct:metric(t.remainingPct)})
 }
 const result=d.profileResult
 const profileResult=typeof result?.id==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(result.id)&&
  ['sent','studio','changed','preset','blocked','expired'].includes(result.state)?{id:result.id,state:result.state}:null
 return {...(profileResult?{profileResult}:{}),phase,at:d.at,name:running?safeText(d.name,150).split(/[\\/]/).pop().split(/[?#]/)[0]:'',
  plate:running&&/^\d{1,4}$/.test(d.plate)?String(d.plate):'',
  percent:running?metric(d.percent):null,remainingMin:running?metric(d.remainingMin,525600,true):null,
  layer:running?metric(d.layer,1000000,true):null,layers:running?metric(d.layers,1000000,true):null,
  nozzle:metric(d.nozzle,500),bed:metric(d.bed,200),chamber:metric(d.chamber,180),
  error:/^[0-9a-f]{8}$/i.test(d.error)&&d.error!=='00000000'?d.error:null,trays,partial:d.partial!==false}
}
export function relayInfo(req,now){
 let telemetry=Object.hasOwn(connections,req.telemetry)?req.telemetry:'unknown'
 const live=telemetry==='listening'?liveFields(req.live,now):null
 if(!live&&telemetry==='listening')telemetry='waiting'
 const info={installed:req.installed===true,busy:req.busy===true,prepare:req.prepare===1,telemetry,live}
 const studio=req.studio
 if(typeof studio?.session==='string'&&/^[a-f0-9]{32}$/.test(studio.session)&&Array.isArray(studio.reports)){
   info.studio={session:studio.session,reports:studio.reports.slice(0,24).filter(x=>typeof x==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(x))}
 }
 return info
}
export function machine(pc,now,failed=false){
 const available=!failed&&pc&&now>=pc.seen-10000&&now-pc.seen<70000
 const current=available&&pc.telemetry==='listening'?liveFields(pc.live,now):null
 const mode=failed?'error':!available?'away':pc.telemetry==='listening'&&!current?'waiting':pc.telemetry
 const label=mode==='away'?'PC hors ligne':mode==='error'?'Site non joignable':connections[mode]||connections.unknown
 const short=current?(phases[current.phase]+(current.percent!=null?' · '+current.percent+' %':'')):label
 return {current,mode,label,short,last:pc?.live?.at||null}
}
export function liveInventory(live){
 if(!live?.trays?.length)return null
 return {at:live.trays.map(t=>t.at).sort().at(-1),trays:live.trays,partial:live.partial}
}
