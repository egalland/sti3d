import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {gzipSync} from 'node:zlib'
import {readFileSync} from 'node:fs'
import {validate,exportBackup,importBackup} from './backup.js'
import {parseCSV,mergeRows,summary,entry,figure} from './journal.js'
import {storeSpool,storePrint} from './stock.js'
import {reconcile,studioUpdate} from './studioImport.js'

const csv='date;heure;machine;plateau;duree_affichee;statut;titre\n2025-03-02;10:10;A;1;2h;En cours;Cube'
const old={settings:{kg:20,kwh:.2,watts:110},spools:[],models:[],prints:[],journal:parseCSV(csv)}
const hash=createHash('sha256').update('abc').digest('hex')
const snap={version:1,at:'2025-03-02T18:00:00Z',spools:[['A1','Test','PLA','Gris','#aabbcc']],
 records:[['2025-03-02T10:10','1','success',[['PLA',0.17,'A1'],['PETG',8.2,'ext']],hash,3,'','2.3h'],
 ['2025-03-02T13:00','2','cancelled',[['PLA',25,'A1']],hash,3,'Cube','10min'],
 ['2025-03-02T15:00','2','printing',[['PLA',25,'A1']],hash,3,'Cube','2h',7212]]}
test('Reprise unique, succès multi-filament et prévisions séparées',async()=>{
 const db=await studioUpdate(old,csv,gzipSync(JSON.stringify(snap)).toString('base64'))
 assert.equal(db.journal.length,3)
 assert.equal(reconcile(db,csv,snap),db)
 assert.equal(mergeRows(db,parseCSV(csv)).skipped,1)
 const t=summary(db.journal,db.settings)
 assert.deepEqual([t.success,t.active,t.cancelled,t.estimates.total],[1,1,1,8.37])
 for(const row of db.journal) {
   assert.equal(entry(row).preview.hash,hash)
   if(row.status!=='success')assert.equal(figure(row,db.settings).filamentCost,null)
 }
 assert.equal(db.spools[0].remaining,null)
 assert.equal(db.spools[0].total,null)
 assert.deepEqual(db.spools[0].history,[])
 const file=await exportBackup(db,{read:async()=>new Blob(['abc'])})
 let written=0
 const restored=await importBackup(file,{write:async()=>{written++}})
 assert.equal(written,1)
 assert.equal(restored.journal[0].preview.seed,undefined)
 assert.equal(restored.journal[0].preview.hash,hash)
 assert.deepEqual(restored.spools,db.spools)
})
test('Les corrections, supprimées ou manuelles, et les stocks ne sont pas écrasés',()=>{
 const db=reconcile(old,csv,snap)
 const source={...old,spools:db.spools,journal:[{...old.journal[0],edited:true,g:4.15,estimatedG:2}]}
 const updated=reconcile(source,csv,snap)
 assert.equal(updated.spools,source.spools)
 assert.equal(updated.settings,old.settings)
 assert.equal(updated.journal.at(-1).g,4.15)
 assert.equal(updated.journal.at(-1).estimatedG,2)
 assert.equal(reconcile({...old,journal:[]},csv,snap).journal.length,2)
})
test('Une bobine sans pesée est modifiable mais exclue des débits et des fausses entrées',()=>{
 let db=reconcile(old,csv,snap)
 const s=db.spools[0]
 assert.throws(()=>storePrint(db,{qty:1,name:'Test',date:'2025-03-02',status:'success',rows:[{spoolId:s.id,g:5}]}),/poids restant/)
 db=storeSpool(db,{...s,colorName:'Perle'})
 assert.equal(db.spools[0].history.length,0)
 assert.throws(()=>storeSpool(db,{...s,id:null}),/occupé/)
 db=storeSpool(db,{...db.spools[0],total:1000,remaining:300})
 assert.equal(db.spools[0].history[0].delta,300)
 assert.equal(db.spools[0].remaining,300)
 assert.ok(validate(db))
})
test('Les grilles et panneaux de statistiques ne recouvrent jamais le stock',()=>{
 const names=file=>new Set([...readFileSync(new URL(file,import.meta.url),'utf8').matchAll(/\.(st-[a-z-]+)/g)].map(m=>m[1]))
 const stock=names('./stock.css')
 assert.deepEqual([...names('./stats.css')].filter(k=>stock.has(k)),[])
})
