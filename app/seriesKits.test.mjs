import test from 'node:test'
import assert from 'node:assert/strict'
import {kitParts,kitDefaults,kitNeed,paintDose,paintOptions,paintSheets,requirement,parcelOptions,supplyPreset} from './seriesKits.js'
import {scenarios,batch,mixedBatch,basket,pilotBatch,stockResult,suggestion} from './seriesPlan.js'
import {forecast} from './seriesDemand.js'
import {catalogAssets,uploadAsset,validatePrefs} from './seriesCatalog.js'

const near=(x,y)=>assert.ok(Math.abs(x-y)<1e-8,x+' ≠ '+y)
const file=(n,ext='3mf')=>n.toString(16).padStart(64,'0')+'.'+ext
const plate=(n,grams)=>({grams,parts:[{name:'crème',grams,color:'#FAFAFA',kg:20}],file:file(n),seconds:900})
const make=(kit,key,i)=>({kit,key,name:key,unit:'kit',qty:3,pc:kit==='duo'?2:4,seasonal:true,
  img:file(100+i,'webp'),refs:[],switch:0,ring:0,price:30,manual:6,design:.5,inbound:.4,ship:8,parcel:250,consumables:0,
  how:'À tester',dims:'70 mm',note:'Essai',one:plate(i,10),lot:plate(i+10,29),partial:{2:plate(i+20,19)}})
const offer=(price,count)=>({name:'Exemple',price,count,url:'https://example.org/offre'})
const catalog={version:1,asOf:'2027-01-03',label:'Fête',event:'2027-02-14',cutoff:'2027-02-06',
  products:[make('duo','mini',1),make('basket','grand',2)],instagram:[],
  mixes:[{...plate(9,18),key:'panache',easter:true,name:'Découverte',items:{mini:1,grand:1}}],
  offers:{switch:[offer(8,10)],ring:[offer(2,2)],paint:[offer(60,1000),offer(24,250)],sealed:[offer(3,1)],
    brush:[offer(18,100),offer(6,10)],card:[offer(10,50)],filler:[offer(20,1000)],pots:[offer(4,48)],box:[offer(25,50)]},
  easter:{label:'Pâques',event:'2027-03-28',cutoff:'2027-03-19',tiers:[{min:2,price:2.5},{min:10,price:2}],
    post:[{max:250,home:6,relay:5},{max:500,home:8,relay:7}],benchmarks:[],pattern:file(45,'pdf'),img:file(46,'webp'),
    forms:Array.from({length:4},(_,i)=>({key:'f'+i,name:'Forme '+i,file:file(50+i,'stl')}))}}
const db={spools:[{id:'ivoire',material:'PLA Matte',price:20,total:1000,remaining:850,slot:'A1',color:'#FAFAFA'}],
  settings:{kg:25,watts:100,kwh:.2,machine:750,ams:120,accessories:0,lifetime:5000,amsLifetime:1000,maintenance:.1,
    fee:15,fixed:.6,pack:9,margin:20,labour:15,loss:10}}
const plan=prefs=>scenarios(catalog,db,prefs)
const bulk=plan({kit:{mode:'bulk'}})
const sealed=plan({})

test('Six teintes, surplus et godets utilisent des unités distinctes',()=>{
  assert.equal(paintDose(kitDefaults),2.75)
  const k={...kitDefaults,mode:'bulk'}
  assert.deepEqual(kitNeed(k,{kit:'basket'}),{sealed:0,paint:2.75,pots:6,brush:1,card:1,filler:8,box:1})
  assert.deepEqual(kitNeed(k,{}),{})
  const x=paintOptions(bulk,8,catalog.easter.tiers)
  assert.equal(x.perSet,363)
  near(x.paint.cost,22*.06)
  near(x.pots.cost,4)
  near(x.labour,.75)
  near(x.costBulk,.165+.50+.75)
  near(x.buyBulk,64)
  near(x.buyReady,24)
  near(paintOptions(bulk,9).buyBulk,68)
  assert.equal(paintOptions(bulk,363).paint.packs,1)
  assert.equal(paintOptions(bulk,364).paint.packs,2)
})

test('Le budget tient compte des paliers et des achats par lots successifs',()=>{
  const x=paintOptions(bulk,1,catalog.easter.tiers)
  const decisions=Array.from({length:999},(_,j)=>{
    const n=j+1,unit=n>=10?2:n>=2?2.5:3
    return n*unit>60*Math.ceil(2.75*n/1000)+4*Math.ceil(n/8)+n*.75
  })
  assert.equal(x.first,decisions.indexOf(true)+1)
  assert.equal(x.steady,decisions.lastIndexOf(false)+2)
  assert.equal(paintOptions(plan({kit:{minutes:60}}),1).first,null)
  assert.equal(paintOptions(plan({kit:{minutes:60}}),1).steady,null)
  const item=requirement({count:50,stock:4,price:8,rate:.16},54.00000000001)
  assert.equal(item.left,0)
  assert.equal(item.packs,1)
})

test('Les fournitures mutualisées et le carton ne sont débités qu’une fois',()=>{
  const [a,b]=bulk.products.map(p=>batch(bulk,p,3))
  const together=basket(bulk,[a,b])
  const line=k=>together.supply.find(x=>x.key===k)
  assert.equal(line('paint').packs,1)
  near(line('paint').required,16.5)
  assert.equal(line('pots').required,36)
  assert.equal(line('card').required,3)
  assert.equal(line('box').required,6)
  assert.equal(line('filler').required,24)
  near(together.buy,60+4+18+10+20+25)
  near(b.pack,3*(.5+.35))
  near(b.materials,b.filament+3*(.165+.5+.18+.2+.16))
  near(b.filling,9)
  near(b.labour,(6+3)*3*.25)
  near(stockResult(b,0).net,-b.upfront)
  near(stockResult(b,3).net,b.net)
  near(together.net,a.net+b.net)
  assert.equal(b.grams,29)
  assert.equal(b.pieces,12)
})

test('Le plateau panaché consomme ses propres mesures et les deux types de kits',()=>{
  const x=mixedBatch(sealed,catalog.mixes[0])
  assert.equal(x.n,2);assert.equal(x.pieces,6);assert.equal(x.grams,18)
  assert.equal(x.needs.sealed,2);assert.equal(x.needs.pots,0);assert.equal(x.needs.brush,2)
  assert.equal(x.needs.filler,8);assert.equal(x.filling,0)
  const prefs={packing:{paint:{stock:20},brush:{stock:2},pots:{stock:12},sealed:{stock:1}}}
  const y=mixedBatch(plan({...prefs,kit:{mode:'bulk'}}),catalog.mixes[0])
  near(y.buy,55)
  near(y.supply.find(t=>t.key==='paint').left,14.5)
  const original=JSON.stringify(sealed)
  const pilot=pilotBatch(catalog,sealed)
  near(pilot.ready.buy,5+6+10+20+25)
  near(pilot.bulk.buy,24+4+6+10+20+25)
  near(pilotBatch(catalog,plan(prefs)).palette,3)
  assert.equal(JSON.stringify(sealed),original)
  assert.equal(pilotBatch({...catalog,easter:null},sealed),null)
  assert.deepEqual(supplyPreset(catalog,1),{paint:{price:24,count:250},brush:{price:6,count:10}})
})

test('Les paliers postaux suivent le poids de chaque colis et préservent un port libre',()=>{
  const rates=values=>plan({products:{mini:values}}).products[0].ship
  assert.equal(rates({parcel:250}),6)
  assert.equal(rates({parcel:251}),8)
  assert.equal(rates({parcel:251,postMode:'relay'}),7)
  assert.equal(rates({parcel:251,ship:2,postMode:'custom'}),2)
  assert.equal(parcelOptions(catalog,{parcel:501,kit:'duo'}).length,0)
  assert.equal(batch(sealed,sealed.products[0],3).shipping,18)
})

test('La campagne de mars ne prend pas la date de février et reste sans conseil faute de données',()=>{
  const p=bulk.products[0],today='2027-03-01'
  const f=suggestion(bulk,p,null,today)
  assert.equal(f.days,19);assert.equal(f.estimate,null);assert.equal(f.amount,0)
  assert.equal(forecast({...p,kit:null},null,bulk.settings,{},today).days,0)
  assert.equal(suggestion(bulk,{...p,target:10},null,today).amount,1)
  assert.equal(suggestion(bulk,{...p,target:10,stock:2,validated:true},null,today).amount,3)
  assert.equal(suggestion(bulk,{...p,target:10,validated:true},null,'2027-03-20').amount,0)
})

test('Les limites des paramètres et le catalogue sont contrôlés côté serveur',async()=>{
  validatePrefs({settings:{easterCutoff:'2027-03-15'},products:{mini:{parcel:275,postMode:'home'}},kit:kitDefaults},catalog)
  assert.equal(catalogAssets(catalog).size,15)
  for(const kit of [{mode:'plein'},{dose:3.01},{dose:0},{grass:-1},{minutes:NaN},{protection:-3},{other:true}]){
    assert.throws(()=>validatePrefs({kit},catalog))
  }
  for(const bad of [{settings:{easterCutoff:'2027-03-29'}},{products:{grand:{parcel:501}}},{packing:{paint:{count:0}}}]){
    assert.throws(()=>validatePrefs(bad,catalog))
  }
  for(const key of kitParts)assert.throws(()=>catalogAssets({...catalog,offers:{...catalog.offers,[key]:[]}}))
  assert.throws(()=>catalogAssets({...catalog,easter:{...catalog.easter,pattern:file(85,'webp')}}))
  assert.throws(()=>catalogAssets({...catalog,mixes:[{...catalog.mixes[0],easter:false}]}))
  assert.throws(()=>catalogAssets({...catalog,instagram:[{label:'Inspiration',from:'saved',note:'Exemple',url:'https://autre.example/photo/'}]}))
  await assert.rejects(()=>uploadAsset({},{name:file(45,'pdf'),content:btoa('<html>')}))
})

test('les cartes à peindre sont groupées par quatre pour chaque coffret',()=>{
  for(const [n,sheets,extra] of [[0,0,0],[1,1,3],[3,1,1],[4,1,0],[5,2,3],[8,2,0],[10,3,2],[999,250,1]]){
    assert.deepEqual(paintSheets(n),{sheets,extra})
  }
  for(const bad of [null,NaN,-1,'3',2.2])assert.throws(()=>paintSheets(bad))
})
test('un coffret en volume utilise le calendrier de sa fête et une seule caisse extérieure',()=>{
  const mini={...make('gift','coffret',7),pc:2,occasion:'valentine',parcel:490,
    forms:['chat','bol'].map((key,i)=>({key,name:'Objet',file:file(70+i,'stl'),mm:[33,32,41]})),
    packed:file(81,'webp'),compact:file(82,'webp')}
  const c={...catalog,products:[...catalog.products,mini],offers:{...catalog.offers,
    gift:[offer(2,1)],compact:[offer(12,10)],outer:[offer(10,10)],ribbon:[offer(4,1000)]},
    inventory:{atlas:file(86,'webp'),extra:file(87,'webp')},
    boxFreight:{compact:{count:10,fee:2,url:'https://example.org/frais'},gift:{count:2,fee:3,url:'https://example.org/port'}}}
  const a=scenarios(c,db,{kit:{mode:'bulk'}})
  const p=a.products.at(-1),v=batch(a,p,3)
  assert.equal(p.ship,8);near(p.inbound,.60)
  assert.equal(v.needs.compact,3);assert.equal(v.needs.gift,0);assert.equal(v.needs.box,0)
  assert.equal(v.needs.outer,3);assert.equal(v.needs.ribbon,420);assert.equal(v.needs.filler,45)
  assert.equal(v.needs.pots,18);assert.equal(v.needs.brush,3);assert.equal(v.needs.paint,8.25)
  near(v.pack,3*(1+a.kit.protection))
  near(v.hardware,v.supply.reduce((s,x)=>s+x.cost,0)-3)
  assert.equal(forecast(p,null,a.settings,p,'2027-02-13').days,0)
  const alt={kit:{boxMode:'gift',crinkle:8,ribbon:120},packing:{gift:{stock:1}}}
  const b=scenarios(c,db,alt)
  const u=batch(b,b.products.at(-1),2)
  near(b.products.at(-1).inbound,1.90)
  assert.equal(u.needs.gift,2);assert.equal(u.needs.compact,0);assert.equal(u.needs.sealed,2)
  assert.equal(u.supply.find(x=>x.key==='gift').packs,1)
  assert.equal(u.needs.ribbon,240);assert.equal(u.needs.filler,16)
  assert.equal(validatePrefs(alt,c),alt)
  assert.throws(()=>validatePrefs({kit:{boxMode:'nope'}},c))
  assert.equal(catalogAssets(c).get(mini.forms[1].file),'bol.stl')
  const compact={file:file(91,'pdf'),height:44,sealed:file(99,'webp'),packedNote:'Palette à part',fillNote:'Pots dans la boîte'}
  const a4={...mini,fitting:{compact,gift:{file:file(92,'pdf'),height:46}}}
  const other={...mini,key:'essai',name:'Autre coffret',occasion:'easter',one:plate(96,10),lot:plate(97,29)}
  const giftTrial={...plate(98,20),products:[mini.key,other.key]}
  const both={...c,products:[...catalog.products,a4,other],giftTrial}
  const assets=catalogAssets(both)
  const mix={name:'Menthe',recipe:'Du blanc et du vert.',color:'#9FCA92'}
  const card={preview:file(109,'webp'),file:file(110,'pdf'),tip:'Tester sur une petite zone.',mixes:[mix,{...mix,name:'Jade'}]}
  const withCard=paintCard=>({...c,products:[...catalog.products,{...mini,paintCard}]})
  const printable=catalogAssets(withCard(card))
  assert.equal(printable.size,catalogAssets(c).size+2)
  assert.equal(printable.get(card.file),'coffret-cartes-peinture-a4.pdf')
  assert.equal(printable.get(card.preview),'coffret-peint.webp')
  assert.deepEqual(kitNeed(kitDefaults,mini),kitNeed(kitDefaults,{...mini,paintCard:card}))
  for(const change of [{file:file(111,'webp')},{file:'../kit.pdf'},{preview:'https://example.org/a.webp'},
    {tip:''},{mixes:[mix]},{mixes:[mix,mix,mix]},{mixes:[mix,{...mix,color:'red'}]},{mixes:[mix,{...mix,recipe:''}]}]){
    assert.throws(()=>catalogAssets(withCard({...card,...change})))
  }
  assert.throws(()=>catalogAssets(withCard(null)))
  assert.throws(()=>catalogAssets({...c,products:c.products.map(p=>p.kit==='gift'?p:{...p,paintCard:card})}))
  assert.equal(assets.get(compact.file),'coffret-calage-rectangle-a4.pdf')
  assert.equal(assets.get(compact.sealed),'coffret-rectangle-palette.webp')
  for(const invalid of [{sealed:file(11,'stl')},{packedNote:''},{fillNote:'x'.repeat(221)}]){
    const fitting={compact:{...compact,...invalid}}
    assert.throws(()=>catalogAssets({...c,products:[...catalog.products,{...mini,fitting}]}))
  }
  assert.throws(()=>catalogAssets({...c,products:[...catalog.products,{...mini,sampleRibbon:'1234567890abcdef'}]}))
  assert.equal(assets.get(a4.fitting.gift.file),'coffret-calage-carre-a4.pdf')
  assert.equal(assets.get(giftTrial.file),'essai-coffrets.3mf')
  for(const fitting of [{},null,{compact:{...compact,height:0}},{compact:{...compact,file:file(91,'webp')}},{bad:compact}]){
    assert.throws(()=>catalogAssets({...c,products:[...catalog.products,{...mini,fitting}]}))
  }
  for(const bad of [{products:[mini.key,mini.key]},{products:[mini.key,'missing']},{grams:30},
    {products:[mini.key,catalog.products[0].key]},{file:mini.one.file},{file:file(98,'pdf')}]){
    assert.throws(()=>catalogAssets({...both,giftTrial:{...giftTrial,...bad}}))
  }
  assert.throws(()=>catalogAssets({...c,products:[...catalog.products,{...mini,forms:[mini.forms[0]]}]}))
  assert.throws(()=>catalogAssets({...c,products:[...catalog.products,{...mini,occasion:'inconnu'}]}))
  assert.throws(()=>catalogAssets({...c,inventory:{atlas:file(66,'pdf'),extra:file(65,'webp')}}))
})
