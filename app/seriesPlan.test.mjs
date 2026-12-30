import test from 'node:test'
import assert from 'node:assert/strict'
import {benchmark,forecast,seriesEvidence} from './seriesDemand.js'
import {batch,basket,mixedBatch,runs,scenarios,shopping,stockResult,suggestion} from './seriesPlan.js'
import {catalogAssets,uploadAsset,storeCatalog,validatePrefs} from './seriesCatalog.js'
import {verifyMarket} from './market.js'

const today='2027-01-09'
const color='#EE3355'
const file=(letter,ext='3mf')=>letter.repeat(64)+'.'+ext
const plate=(g,s,letter)=>({grams:g,seconds:s,parts:[{name:'rose',color,kg:25,grams:g}],file:file(letter)})
const p={key:'essai',name:'Bouton',note:'Sans inscription',how:'Tester',dims:'30 mm',unit:'bouton',pc:3,qty:4,seasonal:true,
  one:plate(10,3600,'a'),lot:plate(36,7200,'b'),partial:{2:plate(19,5400,'c')},img:file('d','webp'),refs:[
    {id:'1201',indirect:false,label:'Un bouton'},{id:'1202',indirect:true,label:'Forme voisine'}],
  switch:1,ring:1,design:1,manual:6,price:20,consumables:.25,inbound:.5,ship:3}
const offer=(price,count)=>({name:'Offre test',price,count,url:'https://example.org/offre'})
const mix={...plate(19,5500,'f'),key:'deux',name:'Deux boutons',items:{essai:2}}
const catalog={version:1,asOf:today,event:'2027-02-14',label:'Fête',cutoff:'2027-02-07',products:[p],mixes:[mix],instagram:[],
  offers:{switch:[offer(8,10)],ring:[offer(2,4)]}}
const db={spools:[{id:'rose',material:'PLA Matte',color,total:1000,remaining:100,price:20,slot:'A1'}],
  settings:{kg:40,watts:100,kwh:.25,machine:500,ams:100,accessories:0,lifetime:5000,amsLifetime:1000,maintenance:.1,
  fee:12,fixed:.5,pack:.5,margin:25,labour:20,loss:10}}
const plan=scenarios(catalog,db)
const product=plan.products[0]
const evidence={rows:{1201:{units:40,shop:'A',method:'estimate'},1202:{units:200,shop:'B'}}}
const near=(x,y)=>assert.ok(Math.abs(x-y)<1e-8,x+' ≠ '+y)

test('Les vrais tranchages remplacent la multiplication du poids unitaire',()=>{
  const one=batch(plan,product,1),lot=batch(plan,product,4)
  assert.equal(one.grams,10);assert.equal(lot.grams,36);assert.equal(lot.pieces,12);assert.equal(lot.cycles,1)
  near(lot.filament,.72);near(lot.power,.05);near(lot.equipment,.60)
  near(lot.wastage,(.72+.05+.60)/9)
  near(lot.hardware,5.2);near(lot.materials,.72+5.2+1)
  assert.equal(lot.buy,10);assert.equal(lot.supply[0].left,6)
  assert.deepEqual([lot.assembly,lot.wrap],[12,12]);near(lot.labour,8)
  const investment=(.72+.05+.6)/.9+5.2+1+2+4+4
  near(lot.upfront,investment)
  near(lot.net,80*.88-investment-12-2-2-4)
  near(lot.net,lot.revenue-lot.cost)
  near(lot.cost/4,lot.unitCost)
  assert.equal(lot.minPrice,Math.ceil(((investment+20)/4)/.88*100)/100)
  assert.ok(lot.targetPrice>lot.minPrice)
})
test('Le dernier lancement utilise le tranchage partiel disponible, sinon des unités entières',()=>{
  const b=batch(plan,product,6)
  assert.equal(b.grams,55);assert.equal(b.seconds,12600);assert.equal(b.remainder,2)
  assert.equal(b.cycles,2);assert.equal(b.partial.file,p.partial[2].file)
  const r=runs(product,7)
  assert.deepEqual([r.cycles,r.plates,r.single],[4,1,3])
  assert.equal(batch(plan,product,7).grams,66)
  for(const n of [0,-1,.1,Infinity,1000])assert.throws(()=>batch(plan,product,n))
})
test('Les invendus gardent leurs coûts engagés et aucun port sortant',()=>{
  const b=batch(plan,product,4)
  near(stockResult(b,0).net,-b.upfront);near(stockResult(b,4).net,b.net)
  near(stockResult(b,2).net,b.spread*2-b.upfront)
  assert.ok(stockResult(b,b.required).net>=0)
  assert.ok(stockResult(b,b.required-1).net<0)
  const bad=batch(plan,{...product,price:.01},4)
  assert.equal(bad.required,null);assert.ok(bad.net<0)
})
test('Les achats sont mutualisés entre références et le stock existant ne vaut pas zéro',()=>{
  const total=basket(plan,[batch(plan,product,4),batch(plan,product,2)])
  assert.equal(total.n,6);assert.equal(total.pieces,18);assert.equal(total.buy,12)
  const pack=scenarios(catalog,db,{packing:{switch:{stock:5}}}).packing
  const [s]=shopping(pack,{switch:4})
  assert.equal(s.buy,0);assert.equal(s.left,1);near(s.cost,3.2)
  const [t]=shopping(pack,{switch:16})
  assert.equal(t.packs,2);assert.equal(t.buy,16);assert.equal(t.left,9)
  const v=mixedBatch(plan,mix)
  assert.equal(v.n,2);assert.equal(v.pieces,6);assert.equal(v.seconds,5500);near(v.materials,.38+2.6+.5)
})
test('Une réservation d’impression retire seulement le solde non encore débité, sans modifier la bobine',()=>{
  const copy=structuredClone(db)
  copy.journal=[{status:'printing',stockStatus:'pending',estimatedG:95,id:'p1',studioParts:[['PLA',95,'A1']]}]
  const low=scenarios(catalog,copy)
  assert.equal(batch(low,product,1).status,'missing')
  assert.equal(suggestion(low,product,evidence,today).amount,0)
  copy.spools[0].history=[{journalId:'p1',delta:-10}]
  assert.equal(batch(scenarios(catalog,copy),product,1).status,'ok')
  assert.equal(copy.spools[0].remaining,100)
  copy.journal[0].studioParts=[]
  assert.equal(batch(scenarios(catalog,copy),product,1).status,'unknown')
})
test('Pas de conseil en l’absence de coût machine ou si la marge est négative',()=>{
  const missing=scenarios(catalog,{...db,settings:{...db.settings,machine:null}})
  assert.equal(suggestion(missing,product,evidence,today).amount,0)
  assert.equal(suggestion(plan,{...product,price:1},evidence,today).amount,0)
})
test('Le repère ignore les variantes et les fiches indirectes si un signal proche est présent',()=>{
  assert.equal(benchmark(p,evidence).units,40)
  const many={...p,refs:[{id:'1'},{id:'1'},{id:'2'},{id:'3'},{id:'4'}]}
  const rows={1:{shop:'A',units:3},2:{shop:'a',units:9},3:{shop:'B',units:10},4:{shop:'C',units:21}}
  const bench=benchmark(many,{rows})
  assert.equal(bench.sellers,3);assert.equal(bench.units,10)
  assert.equal(benchmark(p,{rows:{1202:{shop:'A',units:4}}}).indirect,true)
  assert.equal(benchmark(p,{rows:{}}).units,null)
  assert.equal(benchmark(p,{rows:{1201:{units:0},1202:{units:99}}}).units,0)
})
test('Le conseil respecte Paris, le dernier jour inclus, la part, le stock et le test initial',()=>{
  const f=forecast(product,evidence,plan.settings,product,today)
  assert.deepEqual([f.days,f.estimate,f.goal,f.gap],[30,8,4,4])
  assert.equal(suggestion(plan,product,evidence,today).amount,1)
  assert.equal(suggestion(plan,{...product,stock:1},evidence,today).amount,0)
  assert.equal(suggestion(plan,{...product,validated:true,stock:1},evidence,today).amount,3)
  assert.equal(suggestion(plan,{...product,validated:true,target:12},null,today).amount,6)
  assert.equal(suggestion(plan,product,null,today).amount,0)
  assert.equal(suggestion(plan,{...product,target:0},evidence,today).amount,0)
  assert.equal(suggestion(plan,{...product,target:4},evidence,'2027-02-08').amount,0)
  assert.equal(suggestion(plan,{...product,seasonal:false},evidence,'2027-02-08').days,30)
  assert.equal(suggestion(plan,product,evidence,catalog.cutoff).days,1)
  assert.equal(suggestion(plan,{...product,validated:true},{rows:{1201:{units:600,shop:'A'}}},today).amount,4)
})
test('La fenêtre déplace les avis avec le jour courant et ne convertit aucun compteur social',()=>{
  const sample={id:'1201',shop:'Labo',title:'Bouton',mode:'basic',options:{basic:{status:'ok'}},spec:{}}
  const items=[{...sample,uid:'first'},{...sample,uid:'variant'}]
  const days=[{date:today,items}]
  const dated={shop:'labo',status:'partial',asOf:today,dates:['2026-12-10','2026-12-11',today],ratio:{sales:120,ratings:30}}
  const signals=[{date:today,reviewDates:{1201:dated}}]
  const regular=seriesEvidence(catalog,days,signals,today)
  assert.deepEqual(Object.keys(regular.rows),['1201'])
  assert.equal(regular.rows[1201].count,2);assert.equal(regular.rows[1201].units,8)
  assert.equal(seriesEvidence(catalog,days,signals,'2027-01-10').rows[1201].units,4)
  assert.deepEqual(seriesEvidence(catalog,days,signals,'2027-03-19').rows,{})
  const social={...catalog,instagram:[{label:'Likes',views:100000}]}
  assert.equal(seriesEvidence(social,days,[],today).rows[1201].units,null)
  const exp=[{date:today,everbee:{1201:7}},...signals]
  assert.equal(seriesEvidence(catalog,days,exp,today).rows[1201].units,7)
  items[0].salesType='observed';items[0].monthlySales=0
  assert.equal(seriesEvidence(catalog,days,exp,today).rows[1201].units,0)
})
test('Les réglages privés rejettent les identifiants, montants et dates invalides',()=>{
  validatePrefs({products:{essai:{quantity:null,stock:0,validated:false}}},catalog)
  for(const bad of [{stock:{}},{settings:{fee:100}},{settings:{loss:100}},{settings:{cutoff:'2027-02-29'}},
    {products:{toString:{}}},{products:{essai:{price:-5}}},{products:{essai:{quantity:1.2}}},
    {products:{essai:{file:'forged'}}},{packing:{switch:{count:0}}}])assert.throws(()=>validatePrefs(bad,catalog))
  assert.equal(catalogAssets(catalog).size,5)
  for(const change of [{img:'../x.webp'},{lot:{...p.lot,grams:1}},{partial:{4:p.one}},{key:'../../'}])
    assert.throws(()=>catalogAssets({...catalog,products:[{...p,...change}]}))
  assert.throws(()=>catalogAssets({...catalog,instagram:[{url:'https://example.org/',label:'A',note:'B'}]}))
})
test('Le manifeste est publié en une seule écriture après vérification de toutes les pièces',async()=>{
  const written=[]
  const bucket={put:async k=>written.push(k),list:async()=>({objects:[]}),get:async()=>null}
  await assert.rejects(()=>storeCatalog(bucket,catalog))
  assert.equal(written.length,0)
  bucket.list=async({prefix})=>({objects:[...catalogAssets(catalog).keys()].map(key=>({key:prefix+key}))})
  await storeCatalog(bucket,catalog)
  assert.deepEqual(written,['series-v1/catalog.json'])
  await assert.rejects(()=>uploadAsset(bucket,{name:file('a'),content:btoa('wrong')}))
  await assert.rejects(()=>uploadAsset(bucket,{name:file('a'),content:btoa('PK\u0003\u0004')}))
})
test('Les commandes du poste de veille et celles du catalogue ne sont pas interchangeables',async()=>{
  const algo={name:'ECDSA',namedCurve:'P-256'}
  const pair=await crypto.subtle.generateKey(algo,true,['sign','verify'])
  const base64=a=>btoa(String.fromCharCode(...new Uint8Array(a)))
  const pub=base64(await crypto.subtle.exportKey('spki',pair.publicKey))
  const now=Date.now()
  for(const action of ['history','seriesManifest','seriesAsset','seriesCheck']){
    const bytes=new TextEncoder().encode(JSON.stringify({action,time:Math.floor(now/1000)}))
    const sig=base64(await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},pair.privateKey,bytes))
    const mode=action==='history'?'market':'series'
    assert.equal((await verifyMarket(bytes,sig,pub,now,mode)).action,action)
    assert.equal(await verifyMarket(bytes,sig,pub,now,mode==='market'?'series':'market'),null)
    assert.equal(await verifyMarket(bytes,sig,pub,now+181000,mode),null)
  }
})
