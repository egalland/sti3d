import test from 'node:test'
import assert from 'node:assert/strict'
import {priceTargets,pricedCatalog,priceHistory,survey} from './seriesPrices.js'
import {parisDay} from './market.js'
import {compareOffers,costLabel,supplyPage,tile} from './inventory.js'
import {supplies} from './seriesSupplies.js'
const day='2026-03-16',next='2026-03-17'
const offer=(ref,price=6,count=3,url='https://example.org/article')=>({ref:ref.repeat(16),price,count,url,name:'Test'})
const catalog={asOf:day,offers:{switch:[offer('a'),offer('b',14,14)],sealed:[offer('c',4,1)]},
  baskets:{checked:day,stores:[{name:'Exemple'}],offers:[{...offer('d',2,5,'https://example.org/b'),store:0,key:'switch'}]},
  easter:{tiers:[{min:1,price:4},{min:4,price:3,ref:'e'.repeat(16)}]}}
const update=(status,price,ref='a',method='site')=>({ref:ref.repeat(16),status,method,...(price===undefined?{}:{price})})
const record=(before,...items)=>priceHistory(catalog,before,{date:next,items},next)

test('une nouvelle offre commence le jour de son premier relevé sans modifier les précédentes',()=>{
  const early=offer('a'),late={...offer('f'),checked:next}
  const c={asOf:day,offers:{switch:[early,late]}}
  assert.equal(priceTargets(c).get(late.ref).baseDate,next)
  const h=priceHistory(c,null,{date:day,items:[update('ok',4)]},day)
  assert.throws(()=>priceHistory(c,h,{date:day,items:[update('ok',3,'f')]},day))
  const now=priceHistory(c,h,{date:next,items:[update('ok',4.2,'f')]},next)
  const priced=pricedCatalog(c,now,next)
  assert.deepEqual(priced.offers.switch.map(o=>o.market.history),[[{day,price:4}],[{day:next,price:4.2}]])
  assert.equal(priced.monitor.changes,0)
  assert.throws(()=>priceTargets({asOf:day,offers:{switch:[{...late,checked:'incorrect'}]}}))
})

test('distinguer les conditionnements et les paliers, sans exposer de stock',()=>{
  const targets=priceTargets({...catalog,stock:{private:true}})
  assert.equal(targets.size,5)
  assert.equal(targets.get('e'.repeat(16)).min,4)
  assert(!JSON.stringify([...targets.values()]).includes('private'))
  assert.throws(()=>priceTargets({...catalog,offers:{...catalog.offers,switch:[offer('a'),offer('a')]}}))
  assert.equal(priceTargets({offers:{x:[{price:2}]},asOf:day}).size,0)
})
test('un échec laisse visibles le dernier prix et sa date, sans fausse actualisation',()=>{
  const observed=record(null,update('blocked'),update('review',undefined,'c'))
  const c=pricedCatalog(catalog,observed,next),o=c.offers.switch[0]
  assert.equal(o.price,6);assert.equal(o.market.day,day);assert.equal(o.market.checked,next)
  assert.equal(c.monitor.ok,0);assert.equal(c.monitor.blocked,1);assert.equal(c.monitor.review,1)
  assert(!catalog.offers.switch[0].market)
})
test('fusionner un jour de Paris sans écraser un succès ni une relecture manuelle',()=>{
  let h=record(null,update('ok',5.50),update('ok',2.75,'e'))
  h=record(h,update('blocked'),update('ok',6.25,'d'))
  h=record(h,update('ok',5.33,'a','manual'))
  h=record(h,update('ok',5.5))
  const c=pricedCatalog(catalog,h,next)
  assert.equal(h.records['a'.repeat(16)].length,1)
  assert.equal(c.offers.switch[0].price,5.33);assert.equal(c.baskets.offers[0].price,6.25)
  assert.equal(c.easter.tiers[1].price,2.75)
  assert.equal(c.monitor.changes,3);assert.equal(c.offers.switch[0].market.history.length,2)
  assert.equal(catalog.baskets.offers[0].price,2)
})
test('ignorer une rupture jusqu’à une nouvelle confirmation, même en cas d’accès limité le lendemain',()=>{
  let h=record(null,update('out',undefined,'d'))
  const tomorrow='2026-03-18'
  h=priceHistory(catalog,h,{date:tomorrow,items:[update('blocked',undefined,'d')]},tomorrow)
  const c=pricedCatalog(catalog,h,tomorrow)
  const suppliesFor=cat=>supplies(cat,{packing:{switch:{price:10,count:2,rate:5,stock:4}}},[]).lines[0]
  const x=suppliesFor(c)
  assert.equal(x.stock,4);assert.equal(x.price,10)
  const comparison=compareOffers(c,x)
  assert.equal(comparison.rows.length,3);assert.equal(comparison.best.rate,1)
  assert.equal(comparison.discounts[0].real,true)
  const recovered=pricedCatalog(catalog,priceHistory(catalog,h,{date:tomorrow,items:[update('ok',1.8,'d')]},tomorrow),tomorrow)
  assert.equal(compareOffers(recovered,suppliesFor(recovered)).best.price,1.8)
})
test('distinguer le meilleur prix relevé du meilleur prix confirmé à la date de Paris',()=>{
  const h=record(null,update('ok',14,'b'),update('review',undefined,'d'))
  const c=pricedCatalog(catalog,h,next)
  const x=supplies(c,{packing:{switch:{price:10,count:2,rate:5,stock:4}}},[]).lines[0]
  const {rows,best,confirmed}=compareOffers(c,x)
  assert.equal(rows.length,3)
  assert.equal(best.rate,.4)
  assert.equal(confirmed.rate,1)
  assert.equal(confirmed.ref,'b'.repeat(16))
  assert.equal(compareOffers(c,x,'2026-03-18').confirmed,undefined)
  assert.equal(x.price,10)
  assert.equal(x.stock,4)
})
test('une rupture ne peut pas être recommandée, même si le dernier prix est le plus bas',()=>{
  const c=pricedCatalog(catalog,record(null,update('out',undefined,'d'),update('ok',14,'b')),next)
  const x=supplies(c,{packing:{switch:{price:10,count:2,rate:5,stock:4}}},[]).lines[0]
  const {best,confirmed}=compareOffers(c,x)
  assert.equal(confirmed,best)
  assert.equal(confirmed.ref,'b'.repeat(16))
})
test('les montants, références, date et données privées ne sont pas modifiables arbitrairement',()=>{
  for(const a of [update('ok',0),update('ok',1.333),update('ok',-2),update('ok',2,'f'),update('out',3),
    update('ok',1,'a','other'),{...update('ok',2),stock:3},update('fake'),update('ok','2')])assert.throws(()=>record(null,a))
  assert.throws(()=>record(null,update('review'),update('blocked')))
  assert.throws(()=>priceHistory(catalog,null,{date:day,items:[update('ok',2)]},next))
  assert.throws(()=>record(null))
})
test('le relevé signé vérifie les conflits de versions et la portée des données',async()=>{
  const bucket={get:async()=>null,put:async()=>null}
  const targets=await survey(bucket,catalog)
  assert.equal(targets.targets.length,5)
  await assert.rejects(()=>survey(bucket,catalog,{date:parisDay(),items:[update('ok',2.5)]}),/modifié/)
})
test('liens de navigation, prix au litre ou au mètre, et photos du catalogue',()=>{
  assert.equal(supplyPage('?panier=atelier'),'basket')
  assert.equal(supplyPage('?panier=serie'),'basket')
  assert.equal(supplyPage('?vue=plan'),'plan')
  assert.equal(supplyPage(''),'stock')
  assert.deepEqual(costLabel('paint',.06),['10,00 €','L'])
  assert.deepEqual(costLabel('ribbon',.0008),['0,08 €','m'])
  assert.deepEqual(costLabel('switch',.2995),['0,2995 €','switch'])
  const atlas={inventory:{atlas:'a',extra:'b'}}
  assert.equal(tile(atlas,'switch').backgroundPosition,'0% 0%')
  assert.equal(tile(atlas,'pipettes').backgroundPosition,'100% 100%')
  assert.equal(tile(atlas,'compact').backgroundImage,tile(atlas,'gift').backgroundImage)
  assert.equal(tile({},'switch'),null)
})
