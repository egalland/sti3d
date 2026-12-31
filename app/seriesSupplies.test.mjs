import test from 'node:test'
import assert from 'node:assert/strict'
import {catalogAssets,validatePrefs} from './seriesCatalog.js'
import {batch,basket,mixedBatch,scenarios} from './seriesPlan.js'
import {supplies,byShop,orderText,rateLabel,packLabel,terms} from './seriesSupplies.js'

const file=(i,ext='3mf')=>i.toString(16).padStart(64,'0')+'.'+ext
const plate=(i,grams)=>({grams,parts:[{name:'vert',color:'#005544',grams,kg:21}],seconds:1560,file:file(i)})
const offer=(price,count,store='exemple')=>({name:'Offre test',price,count,url:'https://'+store+'.example.org/article'})
const model={name:'Essai',key:'test',unit:'pièce',qty:5,pc:2,dims:'20 mm',manual:4,design:.3,ship:3,inbound:0,
  consumables:.2,price:10,switch:1,ring:1,seasonal:false,img:file(1,'webp'),one:plate(1,8),lot:plate(2,35),
  refs:[],note:'Essai',how:'Tester',attachment:{key:'glue',dose:.15}}
const other={...model,key:'second',switch:2,ring:0,one:plate(3,10),lot:plate(4,45)}
const mix={...plate(5,20),name:'Mélange',key:'mix',items:{test:1,second:1}}
const c={version:1,asOf:'2027-01-01',cutoff:'2027-02-02',event:'2027-02-10',label:'Séries',instagram:[],
  products:[model,other],mixes:[mix],offers:{switch:[offer(5,10)],ring:[offer(4,20)],glue:[offer(6,3),offer(8,20,'autre')],
    pads:[offer(3,10)],tape:[offer(3,1000)],opener:[offer(7,1)],flat:[offer(6,1)],pipettes:[offer(.6,3)]}}
const db={settings:{machine:480},spools:[],prints:[],journal:[]}
const plan=(prefs={},catalog=c)=>scenarios(catalog,db,validatePrefs(prefs,catalog))
const near=(x,y)=>assert.ok(Math.abs(x-y)<1e-8,x+' ≠ '+y)
const get=(rows,key)=>rows.find(r=>r.key===key)

test('mémoriser le fournisseur et la couleur en cas de tarifs identiques, y compris au prochain relevé',()=>{
  const first={...offer(5,10),ref:'a'.repeat(16)},other={...offer(5,10,'autre'),ref:'b'.repeat(16)}
  const data={...c,offers:{...c.offers,switch:[first,other]}}
  const saved={packing:{switch:{price:5,count:10,ref:other.ref,stock:3}}}
  const report=prefs=>supplies(data,plan(prefs,data),[{key:'switch',required:4}])
  const picked=prefs=>get(report(prefs).lines,'switch')
  assert.equal(picked().offer,first)
  assert.equal(picked(saved).offer,other)
  assert.equal(picked(saved).stock,3)
  assert.ok(orderText(report(saved),'Projet',c.asOf).includes(other.url))
  for(const patch of [{ref:'c'.repeat(16)},{ref:1},{ref:undefined},{count:2},{price:-1}])
    assert.throws(()=>plan({packing:{switch:{...saved.packing.switch,...patch}}},data))
  assert.throws(()=>plan({packing:{ring:saved.packing.switch}},data))
  other.price=6
  assert.equal(picked(saved).offer,other)
  assert.equal(picked(saved).buy,5)
  assert.match(picked(saved).warn,/tarif enregistré/)
  other.market={out:true}
  assert.match(picked(saved).warn,/rupture/)
})

test('Les achats pour une pièce, le plateau et plusieurs modèles utilisent les mêmes tarifs',()=>{
  const s=plan(),a=batch(s,s.products[0],1),b=batch(s,s.products[1],1)
  const lot=batch(s,s.products[0],5),global=basket(s,[a,b]),combo=mixedBatch(s,mix)
  assert.equal(catalogAssets(c).size,6)
  assert.equal(a.consumables,0)
  near(a.materials-a.filament,.5+.2+.3)
  near(lot.materials-lot.filament,5)
  assert.equal(global.buy,15)
  assert.equal(combo.buy,15)
  assert.deepEqual(global.supply,combo.supply)
  assert.equal(get(combo.supply,'glue').required,.3)
  assert.equal(get(combo.supply,'switch').required,3)
  const report=supplies(c,s,global.supply)
  assert.equal(report.total,global.buy)
  near(report.used,2.3)
  assert.equal(report.hardware,0)
})

test('Un ancien forfait explicite, y compris zéro, remplace la dose jusqu’au retour au lot',()=>{
  for(const consumables of [.56,0,null]){
    const s=plan({products:{test:{consumables}}}),b=batch(s,s.products[0],2)
    assert.equal(b.needs.glue,consumables==null ? .3 : 0)
    near(b.materials-b.filament,1.4+(consumables??.3)*2)
    assert.equal(b.buy,consumables==null?15:9)
  }
  const s=plan({products:{test:{dose:0}}})
  assert.equal(batch(s,s.products[0],2).buy,9)
})

test('Reste en grammes et stock initial sont déduits une seule fois après regroupement',()=>{
  for(const [stock,packs] of [[.29,1],[.3,0],[.31,0]]){
    const s=plan({packing:{glue:{stock}}})
    const t=basket(s,s.products.map(p=>batch(s,p,1)))
    const g=get(t.supply,'glue')
    assert.equal(g.packs,packs)
    near(g.left,stock+packs*3-.3)
    near(g.cost,.6)
  }
})

test('Outils souhaités et pipettes complètent la liste une fois, sans modifier la rentabilité',()=>{
  const s=plan({packing:{opener:{target:1,stock:1},flat:{target:1},pipettes:{target:6,stock:1}}})
  const base=plan(),v=batch(s,s.products[0],10),r=supplies(c,s,v.supply)
  assert.deepEqual(v,batch(base,base.products[0],10))
  assert.equal(get(r.lines,'opener').buy,0)
  assert.equal(get(r.lines,'pipettes').packs,2)
  near(r.hardware,7.2)
  near(r.total,22.2)
  near(r.used,10)
  assert.equal(get(r.lines,'flat').tool,true)
  const none=supplies(c,s,[])
  assert.equal(none.consumables,0)
  near(none.total,7.2)
})

test('Un changement de conditionnement recalcule la part consommée, les achats et le fournisseur',()=>{
  const s=plan({packing:{glue:{count:20,price:8},switch:{stock:2},ring:{count:10,price:1}}})
  const v=mixedBatch(s,mix),r=supplies(c,s,v.supply)
  assert.equal(r.total,14)
  near(r.used,1.5+.1+.12)
  const g=byShop(r.orders)
  assert.equal(g.length,3)
  assert.equal(g.find(x=>x.shop==='autre.example.org').total,8)
  const t=orderText(r,'Essai','01/01/2027')
  assert.match(t,/autre\.example\.org\/article/)
  assert.match(t,/Tarif personnel/)
  assert.ok(!t.includes('undefined'))
})

test('Ancien catalogue sans outils, ancien forfait et absence de besoins',()=>{
  const {attachment,...p}=model
  const old={...c,products:[p],mixes:[],offers:{switch:c.offers.switch,ring:c.offers.ring}}
  const s=plan({},old)
  assert.equal(catalogAssets(old).size,3)
  assert.equal(batch(s,s.products[0],1).consumables,.2)
  assert.equal(supplies(old,s,[]).lines.length,2)
  assert.throws(()=>validatePrefs({packing:{opener:{target:1}}},old))
  assert.throws(()=>validatePrefs({products:{test:{dose:2}}},old))
})

test('Les doses, les unités et les clés de réglages sont bornées et validées',()=>{
  const pads={...c,products:[{...model,attachment:{key:'pads',dose:1}},other]}
  validatePrefs({products:{test:{dose:0}},packing:{glue:{stock:1.75},tape:{stock:.25}}},c)
  for(const prefs of [{packing:{ring:{stock:.2}}},{packing:{switch:{target:1}}},{packing:{glue:{price:Infinity}}},
    {packing:{opener:{target:-1}}},{packing:{flat:{stock:1.1}}},{packing:{glue:{stock:-1}}},
    {packing:{tape:{count:0}}},{packing:{pipettes:{target:10001}}},{products:{test:{dose:-5}}},
    {packing:JSON.parse('{"__proto__":{"price":9}}')}]){
    assert.throws(()=>validatePrefs(prefs,c))
  }
  assert.throws(()=>validatePrefs({products:{test:{dose:.1}}},pads))
  for(const attachment of [{key:'pads',dose:.2},{key:'opener',dose:1},{key:'switch',dose:3},{key:'toString',dose:1}]){
    assert.throws(()=>catalogAssets({...c,products:[{...model,attachment},other]}))
  }
  assert.throws(()=>catalogAssets({...c,offers:{...c.offers,opener:[{...offer(3,1),url:'javascript:alert(1)'}]}}))
})

test('L’affichage de la peinture divise bien par six teintes et le ruban par mètre',()=>{
  assert.equal(packLabel('ring',10),'10 anneaux')
  assert.equal(rateLabel('paint',.06),'10,00 € / L')
  assert.equal(rateLabel('tape',.0036),'0,36 € / m')
  assert.equal(packLabel('paint',250),'6 × 250 ml')
  assert.equal(packLabel('tape',1000),'10 m')
  assert.equal(terms('Porte-clés'),terms('  porte cles  '))
})

test('Une offre moins chère dépend du nombre réel de lots à commander et reste facultative',()=>{
  const s=plan(),small=supplies(c,s,batch(s,s.products[0],1).supply)
  assert.equal(get(small.lines,'glue').cheaper,null)
  const order=supplies(c,s,batch(s,s.products[0],21).supply)
  assert.equal(get(order.lines,'glue').cheaper.buy,8)
  assert.equal(get(order.lines,'glue').buy,12)
  const have=plan({packing:{glue:{stock:.15}}})
  const adjusted=supplies(c,have,batch(have,have.products[0],21).supply)
  assert.equal(get(adjusted.lines,'glue').cheaper,null)
  assert.equal(get(adjusted.lines,'glue').buy,6)
})

test('Un palier ne s’applique jamais automatiquement à une commande trop petite',()=>{
  const c2={...c,easter:{tiers:[{min:1,price:3},{min:2,price:2.5},{min:8,price:2}]},offers:{sealed:[offer(3,1)]}}
  const packed={price:3,stock:1,count:1,rate:3}
  const report=(n,v={})=>supplies(c2,{packing:{sealed:{...packed,...v}}},[{key:'sealed',required:n}])
  assert.equal(report(2).lines[0].cheaper,null)
  assert.equal(report(3).lines[0].cheaper.buy,5)
  assert.equal(report(3).total,6)
  assert.match(report(3,{price:2,rate:2}).lines[0].warn,/8 palettes/)
  assert.equal(report(9,{price:2,rate:2}).lines[0].warn,'')
})
