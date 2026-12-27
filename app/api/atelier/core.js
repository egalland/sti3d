import {context,kinds,normalize} from '../../atelier.js'
import {relayInfo} from '../../live-x2d.js'
export class Problem extends Error {
 constructor(message,status=400){super(message);this.status=status}
}
function requireIt(ok,msg='Demande invalide.',code=400){if(!ok)throw new Problem(msg,code)}
function checkId(id){requireIt(typeof id==='string'&&/^[a-zA-Z0-9_-]{1,70}$/.test(id));return id}
const safe=fn=>{try{return fn()}catch(e){throw new Problem(e.message)}}
const stale='Cette fiche a changé. La file a été actualisée.'
const json=JSON.stringify
function item(r){return {...JSON.parse(r.data),id:r.id,changed:r.changed}}
export async function list(db){
 const [p,r,pc,metrics]=await db.batch([
    db.prepare('SELECT * FROM atelier_plans ORDER BY pos,id'),
    db.prepare("SELECT id,item,kind,state,stamp,updated,result,usage,json_extract(payload,'$.report') AS report,json_extract(payload,'$.question') AS question,json_extract(payload,'$.revision') AS revision,json_extract(payload,'$.plan.name') AS project,json_extract(payload,'$.plan.part') AS part FROM atelier_runs ORDER BY stamp DESC LIMIT 150"),
    db.prepare("SELECT seen,info FROM atelier_relay WHERE id='desktop'"),
    db.prepare("SELECT COUNT(*) AS runs, SUM(COALESCE(json_extract(usage,'$.input'),0)) AS input, SUM(COALESCE(json_extract(usage,'$.output'),0)) AS output, SUM(COALESCE(json_extract(usage,'$.cached'),0)) AS cached FROM atelier_runs WHERE usage IS NOT NULL")
 ])
 const relay=pc.results[0]
 return {now:Date.now(),plans:p.results.map(item),runs:r.results.map(v=>({...v,usage:JSON.parse(v.usage||'null')})),pc:relay?{...JSON.parse(relay.info),seen:relay.seen}:null,totals:metrics.results[0]}
}
async function add(db,data,now,initial=false){
 requireIt(Array.isArray(data)&&data.length>0&&data.length<=60,'Ajoute de 1 à 60 plateaux à la fois.')
 const rows=safe(()=>data.map(normalize))
 const max=await db.prepare("SELECT count(*) AS n,coalesce(max(pos),0) AS last FROM atelier_plans").first()
 requireIt(max.n+rows.length<=1000,'La file contient déjà trop de fiches.')
 if(initial&&max.n)return {exists:true}
 const pos=Math.max(now*100,max.last+1)
 const ids=rows.map((r,i)=>initial?'start-'+i:crypto.randomUUID())
 const inserts=rows.map((r,i)=>db.prepare("INSERT INTO atelier_plans(id,pos,changed,data) VALUES(?,?,?,?)").bind(ids[i],pos+i,now,json(r)))
 if(initial)inserts.push(db.prepare("INSERT INTO atelier_relay(id,seen,info) VALUES('initialized',?,'{}')").bind(now))
 await db.batch(inserts)
 return {ids}
}
const onlyPending="state IN ('waiting','running')"
async function ask(db,req,now){
 const id=checkId(req.id)
 requireIt(Object.hasOwn(kinds,req.kind))
 const p=await db.prepare('SELECT * FROM atelier_plans WHERE id=?').bind(id).first()
 requireIt(p&&p.changed===req.changed,stale,409)
 const ctx=safe(()=>context(req))
 requireIt(req.kind!=='ask'||ctx.question,'Écris ta question.')
 const uid=checkId(req.request)
 const plan=item(p)
 if(req.kind==='prepare'){
   requireIt(['todo','ready'].includes(plan.stage),'La préparation est réservée aux plateaux à préparer ou prêts.',409)
   if(req.source!=null){
     const {hash,size}=req.source
     requireIt(typeof hash==='string'&&/^[a-f0-9]{64}$/.test(hash)&&Number.isSafeInteger(size)&&size>0&&size<=90*1024*1024,'Source 3MF incorrecte.')
     ctx.source={hash,size}
   }
 }
 const others=await db.prepare("SELECT json_extract(data,'$.part') AS piece,json_extract(data,'$.stage') AS etat,json_extract(data,'$.filament') AS filament FROM atelier_plans WHERE id<>? AND json_extract(data,'$.name')=? AND json_extract(data,'$.url')=? AND json_extract(data,'$.stage')<>'archived' ORDER BY pos LIMIT 24").bind(id,plan.name,plan.url).all()
 const data=json({...ctx,plan,projectParts:others.results,revision:p.changed})
 const res=await db.prepare("INSERT OR IGNORE INTO atelier_runs(id,item,kind,state,stamp,updated,payload) SELECT ?,?,?,'waiting',?,?,? WHERE EXISTS(SELECT 1 FROM atelier_plans WHERE id=? AND changed=?) AND NOT EXISTS(SELECT 1 FROM atelier_runs WHERE item=? AND kind=? AND "+onlyPending+") AND (SELECT COUNT(*) FROM atelier_runs WHERE "+onlyPending+")<30").bind(uid,id,req.kind,now,now,data,id,p.changed,id,req.kind).run()
 requireIt(res.meta.changes,'Ce contrôle est déjà demandé, la file est pleine ou la fiche a changé.',409)
 return {id:uid}
}
// A Studio request is an immediate desktop handoff. No command, URL or path is accepted.
async function openStudio(db,req,now){
 const id=checkId(req.id),report=checkId(req.report),request=checkId(req.request)
 const relay=await db.prepare("SELECT seen,info FROM atelier_relay WHERE id='desktop'").first()
 const pc=relay&&JSON.parse(relay.info)
 requireIt(pc?.studio&&relay.seen>now-30000&&relay.seen<=now+2000&&!pc.busy,'Reconnecte le PC ou attends la fin du contrôle.',409)
 requireIt(pc.studio.session===req.session&&pc.studio.reports.includes(report),'Le tranchage n’est plus disponible sur le PC. Relance la préparation.',409)
 const data=json({report,session:pc.studio.session,revision:req.changed})
 requireIt(Number.isSafeInteger(req.changed),stale,409)
 const res=await db.prepare(`INSERT OR IGNORE INTO atelier_runs(id,item,kind,state,stamp,updated,payload)
    SELECT ?,p.id,'studio','waiting',?,?,? FROM atelier_plans p JOIN atelier_runs r ON r.item=p.id
    WHERE p.id=? AND p.changed=? AND json_extract(p.data,'$.stage') IN ('todo','ready')
    AND r.id=? AND r.kind='prepare' AND r.state='done' AND json_extract(r.payload,'$.revision')=p.changed
    AND NOT EXISTS(SELECT 1 FROM atelier_runs WHERE item=p.id AND kind='prepare' AND id<>r.id AND stamp>=r.stamp)
    AND NOT EXISTS(SELECT 1 FROM atelier_runs WHERE state='running' OR
      (kind='studio' AND (state='waiting' OR stamp>?)))`).bind(request,now,now,data,id,req.changed,report,now-12000).run()
 requireIt(res.meta.changes,'Ouverture déjà demandée, fiche modifiée ou préparation dépassée. Actualise la file.',409)
 return {id:request}
}
export async function owner(db,req,now=Date.now()){
 if(req.op==='studio')return openStudio(db,req,now)
 if(req.op==='add')return add(db,req.plans,now)
 if(req.op==='ask')return ask(db,req,now)
 const id=checkId(req.id)
 if(req.op==='cancel'){
   const res=await db.prepare("UPDATE atelier_runs SET state='cancelled',updated=? WHERE id=? AND state='waiting'").bind(now,id).run()
   requireIt(res.meta.changes,'Le contrôle n’est plus en attente.',409)
   return {ok:true}
 }
 if(req.op==='front'){
   const res=await db.prepare('UPDATE atelier_plans SET pos=(SELECT MIN(pos)-1 FROM atelier_plans) WHERE id=?').bind(id).run()
   requireIt(res.meta.changes,stale,409);return {ok:true}
 }
 if(req.op==='edit'){
   const plan=safe(()=>normalize(req.plan))
   requireIt(Number.isSafeInteger(req.changed))
   const changed=Math.max(now,req.changed+1)
   const [res]=await db.batch([
     db.prepare('UPDATE atelier_plans SET data=?,changed=? WHERE id=? AND changed=?').bind(json(plan),changed,id,req.changed),
     db.prepare("UPDATE atelier_runs SET state='cancelled',updated=? WHERE item=? AND state='waiting' AND json_extract(payload,'$.revision')<> (SELECT changed FROM atelier_plans WHERE id=?)").bind(now,id,id)])
   requireIt(res.meta.changes,stale,409);return {ok:true}
 }
 throw new Problem('Action inconnue.')
}
export async function isRelay(token,digest){
 if(!/^[a-f0-9]{64}$/.test(digest||'')||!/^Bearer [a-f0-9]{64}$/.test(token||''))return false
 const bytes=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token.slice(7))))
 return Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('')===digest
}
const safeCount=v=>Number.isSafeInteger(v)&&v>=0&&v<1e9?v:0
// Only the specific input bound to an active preparation may be read by the PC.
export async function activeSource(db,req,now){
 const row=await db.prepare("SELECT payload FROM atelier_runs WHERE id=? AND lease=? AND kind='prepare' AND state='running' AND updated>?")
   .bind(checkId(req.id),checkId(req.lease),now-480000).first()
 const src=row&&JSON.parse(row.payload).source
 requireIt(src&&/^[0-9a-f]{64}$/.test(src.hash),'Pièce indisponible.',404)
 return src
}
export async function pcAction(db,req,now=Date.now()){
 if(req.op==='initial'){
   const known=await db.prepare("SELECT 1 AS ok FROM atelier_relay WHERE id='initialized'").first()
   if(known)return {exists:true}
   return add(db,req.plans,now,true)
 }
 if(req.op==='finish'){
   const id=checkId(req.id),lease=checkId(req.lease)
   requireIt(typeof req.result==='string'&&req.result.trim().length>0&&req.result.length<=12500)
   const usage=req.usage?json({input:safeCount(req.usage.input),output:safeCount(req.usage.output),cached:safeCount(req.usage.cached),seconds:safeCount(req.usage.seconds)}):null
   const res=await db.prepare("UPDATE atelier_runs SET state=?,updated=?,result=?,usage=CASE WHEN kind='studio' THEN NULL ELSE ? END WHERE id=? AND state='running' AND lease=?").bind(req.ok===true?'done':'failed',now,req.result.trim(),usage,id,lease).run()
   if(!res.meta.changes){
      const prior=await db.prepare("SELECT state,lease FROM atelier_runs WHERE id=?").bind(id).first()
      requireIt(prior?.lease===lease&&['done','failed'].includes(prior.state),'Ce résultat a expiré.',409)
   }
   return {ok:true}
 }
 requireIt(req.op==='poll'||req.op==='status')
 if(req.busy===true&&req.active&&req.prepare===1){
   await db.prepare("UPDATE atelier_runs SET updated=? WHERE id=? AND lease=? AND kind='prepare' AND state='running' AND updated>?")
    .bind(now,checkId(req.active.id),checkId(req.active.lease),now-480000).run()
 }
 const info=relayInfo(req,now),pc=json(info)
 const [,,,next]=await db.batch([
    db.prepare("INSERT INTO atelier_relay(id,seen,info) VALUES('desktop',?,?) ON CONFLICT(id) DO UPDATE SET seen=excluded.seen,info=excluded.info").bind(now,pc),
    db.prepare("UPDATE atelier_runs SET state='failed',updated=?,result='Le PC a été interrompu. Vérifie le bilan avant de redemander ce contrôle.' WHERE state='running' AND updated<?").bind(now,now-480000),
    db.prepare(`UPDATE atelier_runs SET state='failed',updated=?,result='Ouverture expirée. Redemande-la depuis le compte rendu.'
      WHERE kind='studio' AND state='waiting' AND (stamp<=? OR json_extract(payload,'$.session')<>?
        OR json_extract(payload,'$.report') NOT IN (SELECT value FROM json_each(?))
        OR NOT EXISTS(SELECT 1 FROM atelier_plans p WHERE p.id=item AND p.changed=json_extract(payload,'$.revision'))
        OR EXISTS(SELECT 1 FROM atelier_runs newer WHERE newer.item=atelier_runs.item AND newer.kind='prepare' AND newer.stamp>=atelier_runs.stamp))`)
        .bind(now,now-30000,info.studio?.session||'',json(info.studio?.reports||[])),
    db.prepare("SELECT id,kind,payload FROM atelier_runs WHERE state='waiting' AND (kind<>'prepare' OR ?=1) AND (kind='studio' OR ?=1) ORDER BY (kind='studio') DESC,stamp,id LIMIT 1").bind(req.prepare===1?1:0,req.installed===true?1:0)
 ])
 if(req.op==='status'||req.busy||!next.results.length)return {job:null}
 const {id,kind,payload}=next.results[0],lease=crypto.randomUUID()
 const res=await db.prepare("UPDATE atelier_runs SET state='running',lease=?,updated=? WHERE id=? AND state='waiting' AND NOT EXISTS(SELECT 1 FROM atelier_runs WHERE state='running')").bind(lease,now,id).run()
 return {job:res.meta.changes?{id,kind,lease,payload:JSON.parse(payload)}:null}
}
