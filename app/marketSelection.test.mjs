import test from 'node:test'
import assert from 'node:assert/strict'
import {makeReport} from './market.js'
import {follow} from './marketView.js'
import {assess,deliveredTest,postage,productTags,shortlist} from './marketSelection.js'

const date='2027-01-19',now=new Date(date+'T15:00:00Z')
const db={settings:{machine:600,ams:120,margin:30},spools:[
  {id:'a',slot:'A1',material:'PLA',color:'#101010',remaining:850,total:1000,price:20},
],models:[],journal:[]}
const sample={title:'Socle à personnaliser',price:30,shippingFrance:8,id:'1234',signal:'Test',shop:'BoutiqueExemple',
  category:'Saint-Valentin · Décorations',scenario:{material:'PLA',grams:40,minutes:60,x2d:true,parts:[{color:'#101010',grams:40}]}}
const report=(change={},data=db)=>makeReport({date,items:[{...sample,...change}]},data,now)
const group=(change={},data=db)=>follow([report(change,data)],30,[{date,reviewDates:{
  '1234':{shop:'boutiqueexemple',dates:[date],status:'partial'}
}}])[0]
const pick=g=>assess(g,date).trial
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-7,a+' ≠ '+b)

test('Événement séparé du produit, accents, tags explicites et références anciennes',()=>{
  const read=item=>{const t=productTags(item);return [t.family,...t.events.map(e=>e.id)]}
  assert.deepEqual(read(sample),['Décoration','saint-valentin'])
  assert.deepEqual(read({category:'Saint Valentin · Double lecture'}),['Doubles prénoms','saint-valentin'])
  assert.deepEqual(read({category:'Cuisine',title:'Moule de NOEL'}),['Cuisine','noel'])
  assert.deepEqual(read({category:'Noël',title:'Sapin'}),['Autres','noel'])
  assert.deepEqual(read({category:'Maison',title:'Deux cœurs'}),['Maison'])
  assert.deepEqual(read({category:'Lecture',title:'Cadeau de fête des Mères'}),['Lecture','meres'])
  const item=report({category:'Bureau',events:['noel','mariage','noel']}).items[0]
  assert.deepEqual(item.events,['noel','mariage'])
  assert.deepEqual(read(item),['Bureau','noel','mariage'])
  for(const events of ['meres',['non-attribué'],[{}]])assert.throws(()=>report({events}),/Événement/)
})
test('Noël reste consultable hors saison et revient avant le Noël suivant',()=>{
  const g=group({category:'Noël'})
  assert.deepEqual(pick(g).reasons,['Hors saison'])
  for(const [end,selected] of [['2027-11-03',true],['2027-12-26',false]]){
    const t=assess({...g,item:{...g.item,date:end},demand:{window:{days:[{date:end,n:1}]}}},end)
    assert.equal(t.trial.selected,selected)
    assert.equal(t.events[0].id,'noel')
  }
  assert.equal(pick(group({events:['noel','anniversaire']})).selected,true)
})
test('Un badge, une hausse boutique et une simulation cumulée ne déclenchent pas une sélection',()=>{
  const g=group({bestsellerAtIndex:true})
  const onlyShop={...g,shop:{delta:600},demand:{badge:{badge:true},simulation:{units:200},window:{scenario:{units:90}}}}
  assert.equal(pick(onlyShop).selected,false)
  assert.equal(pick(g).selected,true)
  const before=JSON.stringify(g)
  const t=pick(g)
  assert.equal(t.signal.level,1)
  assert.equal(pick({...g,latest:false}).selected,false)
  assert.equal(JSON.stringify(g),before)
})
test('Signal récent de la fiche et fenêtre inclusive, sans projection sur un mois',()=>{
  const g=group()
  const check=(demand,item={})=>pick({...g,demand,item:{...g.item,...item}}).signal.level
  assert.equal(check({window:{days:[{n:2,date:'2026-12-21'}]}}),1)
  assert.equal(check({window:{days:[{n:1,date:'2026-12-20'}]}}),0)
  assert.equal(check({window:{days:[{n:5,date:'2027-01-20'}]}}),0)
  assert.equal(check({comparison:{from:'2027-01-01',to:date,article:4,store:3}}),0)
  assert.equal(check({period:{from:'2027-01-12',to:date,units:2,days:7,confidence:'Fragile'}}),3)
  assert.equal(check({},{salesDate:date,monthlySales:30,salesType:'estimate'}),4)
  assert.equal(check({},{salesDate:date,monthlySales:30,salesType:'observed'}),5)
  assert.equal(check(g.demand,{salesDate:date,monthlySales:0,salesType:'observed'}),0)
  assert.equal(check({},{salesDate:'2025-01-01',monthlySales:30,salesType:'estimate'}),0)
})
test('Pas de sélection si profil, coûts, droits ou filament font obstacle',()=>{
  const g=group()
  for(const change of [{scenario:{}},{scenario:{...sample.scenario,x2d:null}},{scenario:{...sample.scenario,x2d:false}},
    {shippingFrance:null},{price:2},{rights:'CC BY-NC-SA'},{rights:'Réservé à un usage personnel'},{rights:'Vente non autorisée'}]){
    assert.equal(pick(group(change)).selected,false,JSON.stringify(change))
  }
  assert.equal(pick(group({},{...db,settings:{machine:null}})).selected,false)
  assert.equal(pick(group({},{...db,spools:[]})).selected,false)
  assert.equal(pick(group({},{...db,settings:{...db.settings,margin:84}})).selected,false)
  assert.equal(pick(group({scenario:{...sample.scenario,minutes:640}})).selected,false)
  const data={...db,journal:[{status:'printing'}]}
  const p=group({},data)
  assert.equal(pick(p).pending,true)
  assert.equal(pick(p).selected,true)
  assert.equal(p.available,false)
  const o=p.item.options[p.item.mode]
  delete o.pending
  assert.equal(pick(p).selected,true)
  o.reason='Poids inconnu'
  assert.equal(pick(p).selected,false)
  assert.equal(pick(g).stock,'ok')
})
test('Une seule variante par fiche, signaux multiples et stock confirmé en priorité',()=>{
  const a=group()
  const b=group({key:'grand',price:45})
  const c=group({price:40},{...db,journal:[{status:'printing'}]})
  c.item.id='1235';c.item.uid='1235-standard'
  const d=group()
  d.item.id='1236';d.item.uid='1236-standard'
  d.demand.window.days.push({n:1,date:'2027-01-15'})
  const rows=[a,b,c,d].map(row=>assess(row,date))
  assert.deepEqual(shortlist(rows).map(r=>r.item.uid),['1236-standard','1234-grand','1235-standard'])
  assert.equal(rows[0].item.uid,'1234-standard')
})
test('Port plafonné, poids par unité, frais sur le total et absence de double comptage',()=>{
  const {item:i,calc}=group({shippingFrance:75})
  const before=JSON.stringify(i)
  const t=deliveredTest(i)
  assert.equal(t.compare,105)
  close(t.price,35.79)
  close(t.cost,calc.cost-1.5+5.79+5.79*.1164)
  close(t.hour,t.net*.95)
  const free=deliveredTest({...i,shippingFrance:0})
  close(free.cost,calc.cost-1.5+5.79)
  close(free.price,30)
  const edit=deliveredTest(i,i.mode,{price:29.9,port:7.99,extra:3.75})
  close(edit.net,29.9-(calc.cost-1.5+7.99+3.75-.1*.1164))
  assert.equal(deliveredTest(i,i.mode,{price:0}),null)
  assert.equal(deliveredTest(i,i.mode,{port:NaN}),null)
  assert.ok(deliveredTest(i,i.mode,{price:t.target}).rate>=30)
  assert.ok(deliveredTest(i,i.mode,{price:t.target-.01}).rate<30)
  assert.equal(postage({...i,spec:{grams:300},batch:2}).price,5.79)
  assert.equal(postage({...i,spec:{grams:302},batch:2}).price,7.99)
  assert.equal(postage({...i,spec:{grams:2000}}),null)
  assert.equal(JSON.stringify(i),before)
})
