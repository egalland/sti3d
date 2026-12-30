import test from 'node:test'
import assert from 'node:assert/strict'
import {basketKeys,basketNeeds,basketRoutes,basketText,compareBaskets} from './seriesBaskets.js'
import {checkBaskets} from './seriesCatalog.js'

const basis={glue:.25,pads:1,paint:2.5,tape:20,filler:5}
const stores=['Local','Seconde','Import'].map((name,id)=>({
  name,domain:'s'+id+'.example.org',terms:'Livraison standard',shipping:id?2:0,freeFrom:id?10:0,import:id===2
}))
function offer(key,store=0,price=2,props={}){
  return {key,store,name:'Lot '+key,seller:'Test',price,count:100,
    url:'https://'+stores[store].domain+'/'+key,...key==='card'?{paper:'white'}:{},...props}
}
function fixture(){
  return {checked:'2026-02-01',basis,stores,offers:basketKeys.filter(k=>k!=='brush')
    .map(k=>offer(k,0,2,k==='pots'?{brushes:10}:{}))}
}
test('Lot combiné, port et outils comptés une seule fois',()=>{
  const d=fixture()
  checkBaskets(d)
  const [r]=basketRoutes(d)
  assert.equal(r.total,(basketKeys.length-1)*200)
  assert.equal(r.hardware,800)
  assert.equal(r.kits,5) // Un mètre de ruban permet cinq montages.
  assert.equal(r.paintSets,40)
  assert.equal(r.clickers,100)
  assert.equal(r.plates,100)
  assert.equal(r.items.filter(o=>o.key==='brush').length,0)
  assert.deepEqual(basketNeeds(basis,10),{switch:10,ring:10,pots:60,brush:10,box:10,card:10,
    glue:2.5,pads:10,paint:25,tape:200,filler:50,opener:1,flat:1,cutter:1,pipettes:6})
})
test('Les minima imposent la couverture de chaque type par un seul lot',()=>{
  const d=fixture()
  assert.deepEqual(basketRoutes(d,{units:10}),[])
  d.offers.push(offer('tape',0,3,{count:200}))
  assert.equal(basketRoutes(d,{units:10})[0].kits,10)
  d.offers=d.offers.filter(o=>o.key!=='flat')
  assert.deepEqual(basketRoutes(d),[])
  assert.throws(()=>checkBaskets(d))
})
test('Le franchissement exact du seuil peut faire gagner un lot plus cher',()=>{
  const d=fixture()
  d.offers=d.offers.filter(o=>o.key!=='switch'&&o.key!=='ring')
  d.offers.push(offer('switch',1,5),offer('ring',1,4.99),offer('ring',1,5))
  const [r]=basketRoutes(d)
  assert.equal(r.groups[1].shipping,0)
  assert.equal(r.groups[1].subtotal,1000)
  d.offers.pop()
  const [v]=basketRoutes(d)
  assert.equal(v.groups[1].shipping,200)
  assert.equal(v.total-r.total,199)
  assert.equal(v.groups[0].shipping,0)
})
test('Lots étrangers non classés sans montant final, seuil et saisie en centimes',()=>{
  const d=fixture()
  d.offers.push(offer('flat',2,1.15))
  const routes=basketRoutes(d)
  const {rows,choice}=compareBaskets(routes)
  assert.equal(choice.id,'0')
  assert.equal(rows[1].final,null)
  assert.equal(rows[1].threshold,200)
  for(const raw of ['','-1','abc','0','1.235','2e1']){
    assert.equal(compareBaskets(routes,{'0-2':raw}).rows[1].final,null)
  }
  assert.equal(compareBaskets(routes,{'0-2':'2,00'}).choice.id,'0')
  const cheaper=compareBaskets(routes,{'0-2':'1,99'}).choice
  assert.equal(cheaper.id,'0-2')
  assert.equal(cheaper.final,choice.final-1)
  assert.match(basketText(d,cheaper,{}),/saisi, tous frais compris/)
  assert.match(basketText(d,rows[1],{}),/avant frais d’importation/)
  assert.doesNotMatch(basketText(d,choice,{}),/avant frais d’importation/)
})
test('Le choix du format exclut les lots incompatibles, les pinceaux restent couverts',()=>{
  const d=fixture()
  d.offers.push(offer('pots',0,.3),offer('brush',0,.5),offer('brush',0,.9,{short:true}),
    offer('paint',0,8,{count:500}),offer('card',0,3,{paper:'kraft'}))
  const [a]=basketRoutes(d)
  assert.equal(a.items.find(o=>o.key==='brush').price,.5)
  const [b]=basketRoutes(d,{brush:'bundle'})
  assert.equal(b.items.find(o=>o.key==='pots').brushes,10)
  assert.equal(b.items.length,a.items.length-1)
  const [c]=basketRoutes(d,{volume:500,paper:'kraft',brush:'short'})
  assert.equal(c.items.find(o=>o.key==='brush').short,true)
  assert.equal(c.items.find(o=>o.key==='card').paper,'kraft')
  assert.equal(c.paintML,500)
  assert.equal(c.total-a.total,740)
})
test('Le troisième site reste facultatif et son devis ne remplace jamais celui de deux sites',()=>{
  const d=fixture()
  d.offers.push(offer('flat',2,1.15),offer('cutter',1,1))
  const routes=basketRoutes(d),quotes={'0-1-2':'1.94'}
  assert.equal(compareBaskets(routes,quotes).rows.length,3)
  const result=compareBaskets(routes,quotes,3)
  assert.equal(result.rows.length,4)
  assert.equal(result.rows.find(r=>r.id==='0-2').quote,null)
  assert.equal(result.rows.find(r=>r.id==='0-1-2').quote,194)
})
test('Refus des adresses détournées, des paliers ambigus et des quantités impossibles',()=>{
  for(const change of [
    d=>d.offers[0].url='https://s0.example.org.attacker.invalid/a',
    d=>d.offers[0].url+='?secret=x',
    d=>d.offers[0].price=2.001,
    d=>d.offers[0].count=-1,
    d=>d.offers[0].brushes=2,
    d=>d.offers[0].store=9,
    d=>d.stores[1].import=true,
    d=>d.stores[0].shipping=4,
    d=>d.stores[1].domain=d.stores[0].domain,
    d=>d.basis.paint=0
  ]){
    const d=structuredClone(fixture())
    change(d)
    assert.throws(()=>checkBaskets(d))
  }
})
