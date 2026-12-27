import test from 'node:test'
import assert from 'node:assert/strict'
import {parisDay,validDay,makeReport,combineReports,marketContext,saveReport,marketHistory,marketPhoto,verifyMarket} from './market.js'
import {follow,ordered,summary} from './marketView.js'
const when=new Date('2026-12-19T23:30:00Z')
const date='2026-12-20'
const db={settings:{machine:800,ams:200,labour:5,shipping:2},spools:[
  {id:'a',slot:'A3',material:'PLA',color:'#000000',remaining:300,total:1000,price:20},
  {id:'b',slot:'Ext',material:'PLA',color:'#FFFFFF',remaining:600,total:1000,price:22},
  {id:'c',incoming:true,material:'PLA',color:'#000000',remaining:1000,total:1000,price:20}],
  models:[],journal:[{id:'p',status:'printing',estimatedG:235.75,studioParts:[['PLA',230.25,'A3'],['PLA',5.50,'Ext']]}]}
const item={id:'124',price:18,signal:'Badge',title:'Un test',scenario:{material:'PLA',grams:100,minutes:120}}
const day=(extra={},otherDb=db)=>makeReport({date,items:[{...item,...extra}]},otherDb,when)
test('Paris, dates invalides et interdiction de réécrire les jours passés',()=>{
  assert.equal(parisDay(when),date)
  assert.equal(validDay('2026-02-29'),false)
  assert.throws(()=>makeReport({date:'2026-12-19',items:[item]},db,when))
  assert.throws(()=>makeReport({date,items:[item,item]},db,when))
})
test('Les photos sont limitées au CDN Etsy et les liens aux fiches produit',()=>{
  assert.equal(marketPhoto('https://i.etsystatic.com.evil.org/1/a.jpg'),null)
  assert.equal(marketPhoto('https://i.etsystatic.com/1/r/il/18_x.jpg'),'https://i.etsystatic.com/1/r/il/18_x.jpg')
  for(const entry of [{id:'0'},{makerworld:'https://example.com'},{image:'javascript:abc'},{monthlySales:30},{monthlySales:12,salesType:'observed'},{price:-1}])
    assert.throws(()=>day(entry))
  assert.equal(day({monthlySales:0,salesType:'estimate',salesSource:'test'}).items[0].monthlySales,0)
})
test('Pas de débit réel ou de double débit, arrivages exclus, calcul sur le blanc',()=>{
  const original=JSON.stringify(db)
  const r=day().items[0]
  assert.equal(JSON.stringify(db),original)
  assert.equal(r.mode,'white')
  assert.equal(r.options.black.status,'missing')
  assert.equal(r.options.white.status,'ok')
  assert.equal(r.held,235.75)
  assert.equal(marketContext(db).stock.length,2)
  assert.equal(day({}, {...db,journal:[{...db.journal[0],stockStatus:'debited'}]}).items[0].held,0)
  assert.equal(day({}, {...db,journal:[{status:'printing'}]}).items[0].options.white.status,'unknown')
})
test('Tarifs existants, frais par vente et coûts de l’atelier ne sont comptés qu’une fois',()=>{
  const {options,assumptions}=day().items[0]
  const c=options.white.calc
  assert.equal(assumptions.settings.labour,5)
  assert.equal(assumptions.settings.shipping,2)
  assert.ok(Math.abs(c.cost-(c.equipment+c.electricity+c.filament+c.fees+7.6))<1e-7)
  assert.ok(Math.abs(c.net+c.cost-18)<1e-8)
  assert.ok(c.net>0&&c.suggested>c.breakEven)
  assert.equal(day({scenario:{}}).items[0].options.original.calc,undefined)
  assert.equal(day({price:null}).items[0].options.white.calc,undefined)
})
test('Modèle de la collection, poids et durée du profil de référence',()=>{
  const mod={id:'m',name:'Modèle',versions:[{id:'a',meta:{s:123,g:54,material:'PLA'}}]}
  const r=day({modelId:'m'},{...db,models:[mod]}).items[0]
  assert.equal(r.spec.grams,54)
  assert.equal(r.spec.seconds,123)
  assert.throws(()=>day({modelId:'absent'}))
})
test('Une ligne par variante et par jour avec conservation des relevés des jours précédents',async()=>{
  const bucket=new Map()
  const storage={
    get:async k=>bucket.get(k),
    put:async(k,v,{onlyIf})=>{
      const prev=bucket.get(k)
      if(prev?onlyIf.etagMatches!==prev.etag:onlyIf.etagDoesNotMatch!=='*')return null
      const result={etag:crypto.randomUUID(),json:async()=>JSON.parse(v)}
      bucket.set(k,result);return result
    },
    list:async()=>({objects:[...bucket.keys()].map(key=>({key}))})
  }
  for(let n=1;n<20;n++)await saveReport(storage,{...day(),date:'2026-12-'+String(n).padStart(2,'0')})
  await saveReport(storage,day({key:'blue',price:1}))
  await saveReport(storage,day())
  await saveReport(storage,day({price:20}))
  const page=await marketHistory(storage),older=await marketHistory(storage,page.more)
  assert.equal(page.days.length,14)
  assert.equal(older.days.length,6)
  assert.equal(older.more,null)
  assert.equal(page.days[0].items.length,2)
  const list=ordered(follow(page.days,7),'price')
  assert.equal(list[0].samples.length,7)
  assert.equal(list[0].delta,2)
  assert.deepEqual(summary(list),{median:10.5,count:2,positive:1,costed:2,volume:0,stock:2,badges:0})
  assert.throws(()=>combineReports(page.days[0],page.days[1]))
})
test('Signature locale, corps modifié, absence, expiration',async()=>{
  const key=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify'])
  const pub=Buffer.from(await crypto.subtle.exportKey('spki',key.publicKey)).toString('base64')
  const time=Math.floor(Date.now()/1000),body=Buffer.from(JSON.stringify({time,action:'save'}))
  const sig=Buffer.from(await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},key.privateKey,body)).toString('base64')
  assert.equal((await verifyMarket(body,sig,pub)).action,'save')
  assert.equal(await verifyMarket(body,sig,null),null)
  assert.equal(await verifyMarket(body,'',pub),null)
  assert.equal(await verifyMarket(body,sig,pub,(time+181)*1000),null)
  assert.equal(await verifyMarket(Buffer.from('other'),sig,pub),null)
})
