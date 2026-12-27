import {test} from 'node:test'
import assert from 'node:assert/strict'
import {validate} from './backup.js'
import {reconcile} from './studioImport.js'
import {estimateStock} from './stockJournal.js'

// Données fictives importées par le même chemin que les relevés Studio.
function fixture() {
  const date = '2025-02-11'
  const raw = {models:[], spools:[], prints:[], journal:[], settings:{kg:22,kwh:.2,watts:110}}
  const job = (time, parts, status='success') =>
    [date+'T'+time, '1', status, parts, 'a'.repeat(64), 100, 'Cube '+time, '10min']
  return reconcile(raw, '', {
    version:1, at:date+'T20:00:00Z',
    spools:['PLA Basic','PLA Matte','PETG','PLA','PLA'].map((material,i)=>
      [['A1','A2','A3','A4','Ext'][i], 'Test', material, 'Gris', '#aaaaaa']),
    records:[
      job('11:00', [['PLA',.20,'A1']]),
      job('10:00', [['PLA',.10,'A1'],['PLA',4.12,'ext']]),
      job('12:00', [['PLA',2.45,'A2']]),
      job('13:00', [['PETG',10.01,'A3']]),
      job('14:00', [['PLA',.90,'A4']]),
      job('15:00', [['PLA',500,'A1']], 'cancelled'),
      job('16:00', [['PLA',125,'A1']], 'printing'),
    ]
  })
}

const row = (db,time) => db.journal.find(r=>r.time===time)
const spool = (db,slot) => db.spools.find(s=>s.slot===slot)
function refused(db) {
  const original = structuredClone(db)
  assert.equal(estimateStock(db), null)
  assert.deepEqual(db, original)
}

test('Une seule déduction par tâche et par bobine, y compris pour le support externe', () => {
  const db = fixture()
  const original = structuredClone(db)
  const {db:next, count, used} = estimateStock(db)
  assert.deepEqual(db, original)
  assert.equal(count, 5)
  assert.equal(used, 17.78)
  assert.ok(validate(next))
  assert.deepEqual(next.journal, db.journal)
  assert.deepEqual(next.settings, db.settings)
  assert.equal(next.spools.length, 5)
  const expected = [
    ['A1',999.70,[['10:00',-.1],['11:00',-.2]]],
    ['A2',997.55,[['12:00',-2.45]]],
    ['A3',989.99,[['13:00',-10.01]]],
    ['A4',999.10,[['14:00',-.9]]],
    ['Ext',995.88,[['10:00',-4.12]]]
  ]
  for (const [slot,remaining,moves] of expected) {
    const s = spool(next,slot)
    assert.equal(s.id, spool(db,slot).id)
    assert.ok(!s.unweighed)
    assert.equal(s.total,1000)
    assert.equal(s.remaining,remaining)
    assert.equal(s.history[0].delta,1000)
    assert.equal(s.history.length,1+moves.length)
    for (const [time,delta] of moves) {
      const id = row(db,time).id
      assert.deepEqual(s.history.slice(1).filter(h=>h.journalId===id).map(h=>h.delta),[delta])
    }
  }
  refused(next)
  refused(JSON.parse(JSON.stringify(next)))
})

test('Les prévisions, échecs, annulations, lignes sans détail et impressions du catalogue restent hors calcul', () => {
  const db = fixture()
  row(db,'11:00').forecastOnly = true
  row(db,'12:00').status = 'failed'
  delete row(db,'13:00').studioParts
  row(db,'15:00').forecastOnly = false
  row(db,'16:00').forecastOnly = false
  db.models = [{id:'m',name:'Cube',category:'Démo',source:'Personnel',status:'success',
    tags:[],history:[],photos:[],versions:[{id:'v',label:'V1',meta:{},files:[]}]}]
  db.prints = [{...row(db,'11:00'),id:'catalogue',modelId:'m',versionId:'v',qty:1,forecastOnly:false}]
  assert.ok(validate(db))
  const {db:next, count, used} = estimateStock(db)
  assert.deepEqual([count,used],[2,5.12])
  assert.deepEqual(next.prints,db.prints)
  assert.deepEqual(next.models,db.models)
  for (const slot of ['A2','A3']) {
    assert.equal(spool(next,slot).remaining,1000)
    assert.equal(spool(next,slot).history.length,1)
  }
  refused({...db,journal:db.journal.filter(r=>!['10:00','14:00'].includes(r.time))})
})

test('Un poids déjà renseigné empêche toute réinitialisation des cinq bobines', () => {
  const db = fixture()
  Object.assign(spool(db,'A4'),{unweighed:false, total:1000, remaining:0})
  refused(db)
})

test('Une seule incompatibilité de matière, de position ou de somme invalide le calcul entier', () => {
  for (const change of [
    db => {spool(db,'A3').material='PLA'},
    db => {row(db,'10:00').studioParts[1][2]='A9'},
    db => {row(db,'10:00').estimatedG=4.23}
  ]) {
    const db = fixture()
    change(db)
    refused(db)
  }
})

test('La limite de 1 kg est cumulative par bobine et accepte le dernier centigramme', () => {
  const db = fixture()
  const second = row(db,'11:00')
  second.estimatedG = second.studioParts[0][1] = 999.90
  const result = estimateStock(db)
  assert.equal(spool(result.db,'A1').remaining,0)
  assert.equal(result.used,1017.48)
  second.estimatedG = second.studioParts[0][1] = 999.91
  refused(db)
})
