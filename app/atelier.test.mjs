import {test} from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {list,owner,pcAction,isRelay,activeSource} from './api/atelier/core.js'
import {checkStock} from './atelier-data.js'
import {jobPrompt,normalize} from './atelier.js'

function database(){
 const sql=new DatabaseSync(':memory:')
 sql.exec(readFileSync(new URL('../drizzle/0001_flashy_stingray.sql',import.meta.url),'utf8'))
 return {prepare(s){
  const stmt=sql.prepare(s)
  return {args:[],bind(...args){this.args=args;return this},first(){return stmt.get(...this.args)},
   all(){return {results:stmt.all(...this.args)}},run(){return {meta:stmt.run(...this.args)}}}
 },batch(q){
  sql.exec('BEGIN')
  try{const r=q.map(s=>{const out=s.all();return {...out,meta:sql.prepare('SELECT changes() AS changes').get()}});sql.exec('COMMIT');return r}
  catch(e){sql.exec('ROLLBACK');throw e}
 }}
}
const plan={name:'Boîte',part:'Base',file:'dossier/test.3mf',url:'https://makerworld.com/fr/models/321?utm_source=a#profileId-13'}
const init={op:'initial',plans:[plan,{...plan,part:'Charnière'},{...plan,part:'Couvercle'}]}
const ask={op:'ask',id:'start-2',changed:1000,kind:'check',request:'unique'}
const poll={op:'poll',installed:true,telemetry:'unpaired'}
test('Reprise unique, parties associées, pas de double envoi ou de double comptage',async()=>{
 const db=database()
 await pcAction(db,init,1000)
 assert.equal((await list(db)).runs.length,0)
 await owner(db,{...ask,request:crypto.randomUUID()},1000)
 assert.equal((await pcAction(db,init,2000)).exists,true)
 assert.equal((await list(db)).runs[0].state,'waiting')
 await assert.rejects(owner(db,ask),/déjà demandé/)
 assert.equal((await pcAction(db,{...poll,installed:false},3000)).job,null)
 assert.equal((await pcAction(db,{...poll,op:'status'},4000)).job,null)
 const {job}=await pcAction(db,poll,9000000)
 assert.equal(job.payload.plan.file,'test.3mf')
 assert.equal(job.payload.projectParts.length,2)
 assert.equal((await pcAction(db,poll,9000020)).job,null)
 const done={op:'finish',id:job.id,lease:job.lease,ok:true,usage:{input:120,output:25,cached:40},result:'à vérifier'}
 await assert.rejects(pcAction(db,{...done,lease:'wrong'}))
 await pcAction(db,done)
 await pcAction(db,{...done,result:'autre'})
 const rows=await list(db)
 assert.equal(rows.runs[0].result,'à vérifier')
 assert.equal(rows.totals.runs,1)
 assert.equal(rows.totals.input,120)
 assert.equal(rows.totals.cached,40)
 assert.equal(rows.runs[0].lease,undefined)
 assert.equal(rows.plans.length,3)
})
test('Modifier la fiche annule les contrôles obsolètes et bloque une ancienne version',async()=>{
 const db=database()
 await pcAction(db,init,1000)
 assert.equal((await list(db)).runs.length,0)
 await owner(db,{...ask,request:crypto.randomUUID()},1000)
 const edit={op:'edit',id:ask.id,changed:1000,plan:{...plan,part:'Bleu'}}
 await owner(db,edit,2000)
 await assert.rejects(owner(db,edit,3000),/changé/)
 assert.equal((await list(db)).runs[0].state,'cancelled')
 assert.equal((await pcAction(db,poll)).job,null)
 await owner(db,{...ask,changed:2000})
 await owner(db,{op:'cancel',id:ask.request})
 assert.equal((await pcAction(db,poll)).job,null)
 await owner(db,{op:'front',id:ask.id})
 assert.equal((await list(db)).plans[0].part,'Bleu')
})
test('Une coupure après enlèvement ne relance pas une analyse déjà démarrée',async()=>{
 const db=database()
 await pcAction(db,init,1000)
 assert.equal((await list(db)).runs.length,0)
 await owner(db,{...ask,request:crypto.randomUUID()},1000)
 assert.ok((await pcAction(db,poll,1050)).job)
 assert.equal((await pcAction(db,poll,500000)).job,null)
 assert.equal((await list(db)).runs[0].state,'failed')
})
test('Validation des liens, des quantités, des questions, des opérations et de la clé',async()=>{
 const db=database()
 assert.throws(()=>normalize({...plan,url:'https://makerworld.com.example/models/2'}))
 assert.throws(()=>normalize({...plan,grams:-1}))
 assert.equal(normalize(plan).url,'https://makerworld.com/fr/models/321#profileId-13')
 assert.match(jobPrompt(plan),/sans envoyer/)
 assert.match(jobPrompt(plan),/sans poser de question/)
 await pcAction(db,init,1000)
 assert.equal((await list(db)).runs.length,0)
 await owner(db,{...ask,request:crypto.randomUUID()},1000)
 await assert.rejects(owner(db,{...ask,kind:'ask',question:' '}))
 await assert.rejects(owner(db,{op:'poll'}))
 await assert.rejects(pcAction(db,{op:'edit'}))
 const key='1'.repeat(64),digest=createHash('sha256').update(key).digest('hex')
 assert.ok(await isRelay('Bearer '+key,digest))
 assert.ok(!await isRelay(key,digest))
 assert.ok(!await isRelay('Bearer '+key,undefined))
})
test('Un écart de matière ou de quantité ne change pas le stock',()=>{
 const db={spools:[{id:'a',slot:'A4',material:'PETG',remaining:1}]}
 const a={filament:'PLA bleu mat',slot:'A4',grams:5}
 assert.match(checkStock(a,db).warning,/Matière/)
 assert.match(checkStock({...a,filament:'PETG'},db).warning,/suffira/)
 assert.equal(db.spools[0].remaining,1)
})
test('Préparation autonome réservée au relais compatible et à la pièce de cette demande',async()=>{
 const db=database()
 const {ids}=await owner(db,{op:'add',plans:[plan]},1000)
 const source={hash:'b'.repeat(64),size:1024}
 const job={...ask,id:ids[0],kind:'prepare',request:'preparer',source}
 await assert.rejects(owner(db,{...job,source:{...source,hash:'invalid'}}))
 await owner(db,job,1100)
 await assert.rejects(owner(db,{...job,request:'doublon'}),/déjà demandé/)
 assert.equal((await pcAction(db,poll,1200)).job,null)
 assert.equal((await pcAction(db,{...poll,prepare:1,installed:false},1300)).job,null)
 assert.equal((await list(db)).runs[0].state,'waiting')
 const capable={...poll,prepare:1}
 const {job:work}=await pcAction(db,capable,1500)
 const key={id:work.id,lease:work.lease}
 assert.equal(work.kind,'prepare')
 assert.deepEqual(work.payload.source,source)
 assert.equal((await pcAction(db,capable,1600)).job,null)
 await assert.rejects(activeSource(db,{...key,lease:'autre'},1600))
 assert.deepEqual(await activeSource(db,key,1600),source)
 await pcAction(db,{...capable,op:'status',busy:true,active:key},400000)
 assert.deepEqual(await activeSource(db,key,510000),source)
 const done={op:'finish',...key,ok:true,result:'Tranchage simulé',usage:{input:120,output:14,seconds:12}}
 await pcAction(db,done,550000)
 await pcAction(db,done,560000)
 await assert.rejects(activeSource(db,key,560001))
 const state=await list(db)
 assert.equal(state.runs[0].state,'done')
 assert.equal(state.totals.runs,1)
 assert.equal(state.plans[0].stage,'todo')
 assert.equal(state.runs[0].lease,undefined)
 assert.doesNotMatch(JSON.stringify(state.runs),/bbbbbbbbbbbbbbb/)
})
test('Impossible de lancer physiquement ou de préparer une fiche en cours ou terminée',async()=>{
 for(const stage of ['printing','done','verify','archived']){
   const db=database()
   const {ids}=await owner(db,{op:'add',plans:[{...plan,stage}]},1000)
   for(const kind of ['prepare','launch'])await assert.rejects(owner(db,{...ask,id:ids[0],kind}))
 }
})
test('La demande en attente se périme si la fiche change',async()=>{
 const db=database()
 const {ids}=await owner(db,{op:'add',plans:[plan]},1000)
 await owner(db,{...ask,id:ids[0],kind:'prepare'})
 await owner(db,{op:'edit',id:ids[0],changed:1000,plan:{...plan,file:'autre.3mf'}},1100)
 assert.equal((await pcAction(db,{...poll,prepare:1},1101)).job,null)
 assert.equal((await list(db)).runs[0].state,'cancelled')
})
