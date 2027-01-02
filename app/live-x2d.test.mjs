import {test} from 'node:test'
import assert from 'node:assert/strict'
import {machine,relayInfo,liveInventory,normalizeSlot} from './live-x2d.js'
import {checkStock} from './atelier-data.js'
const at='2026-12-26T20:45:10+00:00',now=Date.parse(at)
const msg={installed:true,telemetry:'listening',code:'never-to-cloud',live:{at,name:'dossier/mon plateau?code=never-to-cloud',serial:'never-to-cloud',ip:'never-to-cloud',percent:34,remainingMin:80,nozzle:202,bed:55,phase:'RUNNING',layer:65,layers:201,
  trays:[{slot:'AMS 1 · 2',material:'PLA',color:'#872187',remainingPct:50,uid:'never-to-cloud',at},{slot:'Externe',material:'PETG',at}]}}
test('Le suivi ne contient ni adresse, ni code, ni chemin, ni identifiant de puce',()=>{
 const next=relayInfo(msg,now)
 assert.ok(!JSON.stringify(next).includes('never-to-cloud'))
 assert.equal(next.live.name,'mon plateau')
 const s=machine({seen:now,...next},now+12000)
 assert.equal(s.short,'En impression · 34 %')
 assert.equal(s.current.layer,65)
 assert.equal(s.current.remainingMin,80)
 assert.equal(liveInventory(s.current).trays.length,2)
})
test('Signal perdu, PC éteint, session de la machine en attente et échec du site',()=>{
 const pc={seen:now,...relayInfo(msg,now)}
 assert.equal(machine(pc,now+71000).mode,'away')
 assert.equal(machine(pc,now+71000).current,null)
 assert.equal(machine({...pc,seen:now+94000},now+94000).mode,'waiting')
 assert.equal(machine(pc,now,true).current,null)
 assert.equal(relayInfo({...msg,telemetry:'auth_error'},now).live,null)
 assert.equal(relayInfo({...msg,telemetry:'unpaired'},now).live,null)
 assert.equal(machine(null,now).current,null)
 assert.equal(relayInfo(msg,now+100000).telemetry,'waiting')
})
test('Les mesures périmées, les états au repos et les pourcentages aberrants sont filtrés',()=>{
 const d=relayInfo({...msg,live:{...msg.live,phase:'IDLE',bed:999,nozzle:-1,name:'ancien',trays:[{slot:'Externe',at:new Date(now-300001).toISOString()}]}},now).live
 assert.equal(d.name,'')
 assert.equal(d.percent,null)
 assert.equal(d.remainingMin,null)
 assert.equal(d.bed,null)
 assert.equal(d.nozzle,null)
 assert.equal(d.trays.length,0)
})
test('Une incompatibilité récente est visible dans la file et le stock ne change pas',()=>{
 const db={spools:[]}
 const plan={filament:'PLA bleu',slot:'Ext'}
 const row={...msg.live.trays[1],at:new Date().toISOString()}
 assert.equal(normalizeSlot('AMS 1 · 2'),'A2')
 assert.equal(normalizeSlot('Externe'),'Ext')
 assert.match(checkStock(plan,db,{trays:[row]}).warning,/autre matière/)
 assert.equal(checkStock(plan,db,{trays:[{...row,at:'2000-02-01T10:00:00Z'}]}).warning,'')
 assert.equal(db.spools.length,0)
})

test('Profils X2D · seules les références de format connu et les permissions explicites passent',()=>{
 const ref='a6'.repeat(16)
 function tray(fields){
   const live={at,trays:[{slot:'AMS 1 · 3',at,uid:'private',tray_uuid:'private',...fields}]}
   const pc=relayInfo({...msg,live},now)
   assert.ok(!JSON.stringify(pc).includes('private'))
   return machine({...pc,seen:now},now).current.trays[0]
 }
 const named=tray({tagRef:ref,profileId:'GFA00',writable:true})
 assert.equal(named.tagRef,ref)
 assert.equal(named.profileId,'GFA00')
 assert.equal(named.writable,false)
 assert.equal(tray({profileId:'P1ab234f',writable:true}).profileId,'P1ab234f')
 assert.equal(tray({writable:true}).writable,true)
 for(const profileId of ['GFA0','gfa00','GFA000','P1ab234ff','P1ab234z',5,['GFA00']])
   assert.equal(tray({profileId}).profileId,null)
 for(const tagRef of [ref.toUpperCase(),ref+'1',ref.slice(1),'0'.repeat(32),['a'.repeat(32)]]){
   const result=tray({tagRef,writable:true})
   assert.equal(result.tagRef,null)
   assert.equal(result.writable,false)
 }
 for(const writable of [1,'true',false,undefined])assert.equal(tray({writable}).writable,false)
})
