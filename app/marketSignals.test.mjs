import test from 'node:test'
import assert from 'node:assert/strict'
import {matchCSV,parseTable} from './everbee.mjs'
import {saveSignals,readSignals} from './marketSignals.js'
import {follow,shopHistory,shopsOf} from './marketView.js'
import {readFileSync} from 'node:fs'

const date='2026-12-20',profiles=[{id:'56789',date},{id:'12345',date}]
const t=new Date('2026-12-20T13:00Z')
const input={date,kind:'everbee',entries:[{id:'12345',seen:date,total:32}]}
const store=()=>{
  const data=new Map([['market-v1/'+date+'.json',{items:profiles.map(p=>({...p,shop:'Maker123'}))}]])
  return {
    get:async k=>data.has(k)?{etag:'e',json:async()=>structuredClone(data.get(k))}:null,
    put:async(k,v,{onlyIf})=>{
      assert.deepEqual(onlyIf,data.has(k)?{etagMatches:'e'}:{etagDoesNotMatch:'*'})
      data.set(k,JSON.parse(v));return {}
    },
    list:async({prefix})=>({objects:[...data.keys()].filter(k=>k.startsWith(prefix)).map(key=>({key}))})
  }
}
test('CSV EverBee, virgule, guillemets, URL et zéro explicite',()=>{
  const table=parseTable('\uFEFFListing URL,Title,Mo. Sales,Total Sales\r\nhttps://www.etsy.com/fr/listing/12345/nom,"A, B\nC",0,89\r\nhttps://etsy.com/listing/56789/title,test,"1,240",9000')
  const match=matchCSV(table,profiles)
  assert.deepEqual(match.entries.map(r=>r.total),[0,1240])
})
test('CSV français, refus des conflits, arrondis et absences',()=>{
  const tab=parseTable('sep=;\nListing ID;Ventes mensuelles;Shop sales\n12345;111;804\n12345;111;804\n12345;112;804\n56789;;92\n56789;1.4k;92\n300;45;999')
  assert.deepEqual(matchCSV(tab,profiles),{entries:[],conflicts:1,duplicates:1,missing:2,untracked:1})
  assert.throws(()=>matchCSV(parseTable('Listing ID,Total Sales,Reviews\n12345,123,456'),profiles))
  assert.throws(()=>matchCSV(parseTable('Title,Monthly Sales\nNom,123'),profiles))
  assert.throws(()=>parseTable('id,mo sales\n12345,"broken'))
  assert.equal(matchCSV(parseTable('Listing ID\tEst. Mo. Sales\n12345\t12'),profiles).entries[0].total,12)
})
test('Import daté, relecture, dédoublonnage et absence d’écrasement',async()=>{
  const b=store()
  assert.equal((await saveSignals(b,input,t)).added,1)
  assert.equal((await saveSignals(b,input,t)).existing,1)
  const other=structuredClone(input)
  other.entries[0].total=658
  assert.equal((await saveSignals(b,other,t)).conflicts,1)
  assert.deepEqual(await readSignals(b),[{date,everbee:{'12345':32}}])
  for(const entry of [{id:'123'},{id:'__proto__'},{seen:'2026-02-28'},{total:-2},{total:1.55},{total:null}]){
    await assert.rejects(saveSignals(b,{...input,entries:[{...input.entries[0],...entry}]},t))
  }
  await assert.rejects(saveSignals(b,{...input,date:'2027-01-01'},t))
  await assert.rejects(saveSignals(b,{...input,kind:'shop',entries:[{...input.entries[0],shop:'Other'}]},t))
})
test('Différence sur deux dates fiables, annulations et exclusion des copies non datées',async()=>{
  const b=store()
  for(const [d,kind,total,asOf] of [['2026-12-10','index',102,'2026-12-09'],['2026-12-15','index',520,null],[date,'shop',98,null]]){
    await saveSignals(b,{date:d,kind,entries:[{id:'12345',shop:'Maker123',total,seen:date,asOf}]},t)
  }
  const history=shopHistory('MAKER123',await readSignals(b))
  assert.equal(history.delta,-4)
  assert.equal(history.span,11)
  assert.equal(history.undated.total,520)
  assert.equal(history.samples.length,2)
  assert.equal(history.indirect,true)
  const zero=shopHistory('foo',[{date,index:{'s-foo':{total:0}}}])
  assert.equal(zero.undated.total,0)
  assert.equal(zero.delta,null)
})
test('Un compteur isolé ne suffit pas pour l’annonce et un export reste à sa date',()=>{
  const items=profiles.map(({id})=>({id,uid:id,shop:'Maker123',mode:'original',options:{original:{}},spec:{}}))
  const days=[{date,items},{date:'2026-12-16',items}]
  const found=follow(days,30,[{date,shop:{'s-maker123':890}},{date:'2026-12-17',everbee:{'12345':5}},{date:'2026-12-16',shop:{'s-maker123':875}}])
  const shops=shopsOf(found)
  assert.equal(shops.length,1)
  assert.equal(shops[0].delta,15)
  assert.equal(found[0].item.monthlySales,undefined)
  assert.equal(found[1].item.monthlySales,5)
  assert.equal(found[1].item.salesDate,'2026-12-17')
  assert.equal(found[1].history.filter(r=>r.monthlySales!=null).length,1)
  assert.equal(found[1].history[1].price,undefined)
})
test('Les imports exigent une session propriétaire ou une signature valide',()=>{
  const sales=readFileSync(new URL('./api/market/sales/route.js',import.meta.url),'utf8')
  assert.match(sales,/await denied\(request\);if\(guard\)return guard/)
  const market=readFileSync(new URL('./api/market/route.js',import.meta.url),'utf8')
  assert.ok(market.indexOf('await verifyMarket(')>0&&market.indexOf('await verifyMarket(')<market.indexOf('await saveSignals('))
})

const seller='Maker123',start='2026-12-01'
const evidence=(id,fields={})=>({id,seen:date,shop:seller,indexed:false,source:'https://www.etsy.com/listing/'+id,...fields})
const sample=(d,a,b,store,sales,badge)=>({date:d,shop:sales==null?{}:{'s-maker123':sales},
  evidence:Object.fromEntries([['i-12345',a],['i-56789',b],['s-maker123',store],['b-12345',badge]]
    .filter(([,v])=>v!=null).map(([k,value])=>[k,{value,shop:'maker123',indexed:false}]))})
const items=['12345','56789','12345'].map((id,n)=>({id,shop:seller,uid:id+n,mode:'original',options:{original:{}},spec:{},
  reviews:45,badge:true,age:3}))
const observe=(signals,period=30)=>follow([{date,items}],period,signals).map(g=>g.demand)
test('Preuves horodatées, absence explicite du badge, zéro avis, conflit et provenance',async()=>{
  const b=store()
  const data={date,kind:'evidence',entries:[evidence('12345',{reviews:0,badge:false}),
    evidence('56789',{source:'https://www.etsy.com/shop/Maker123',shopReviews:200})]}
  assert.equal((await saveSignals(b,data,t)).added,3)
  assert.equal((await saveSignals(b,data,t)).existing,3)
  assert.equal((await saveSignals(b,{...data,entries:[evidence('12345',{reviews:1})]},t)).conflicts,1)
  assert.equal((await saveSignals(b,{...data,entries:[evidence('12345',{indexed:true,asOf:date,reviews:5})]},t)).added,1)
  const [a,c]=observe(await readSignals(b))
  assert.equal(a.badge.badge,false)
  assert.equal(a.rows[0].article,0)
  assert.equal(c.rows[0].store,200)
  assert.equal(c.badge,undefined)
  assert.equal(c.dated,false)
  for(const entry of [{reviews:null},{reviews:-1},{reviews:1.1},{reviews:'1k'},{badge:'false'},{shopReviews:0},{indexed:true},
    {indexed:true,asOf:start},{source:'https://www.etsy.com/listing/56789'},{source:'https://www.etsy.com/shop/Maker123'},
    {source:'https://www.etsy.com/shop/Other'},{source:'https://www.etsy.com.invalid/listing/12345'},{id:'43210'}]){
    await assert.rejects(saveSignals(b,{...data,entries:[evidence('12345',{reviews:2,...entry})]},t))
  }
  await assert.rejects(saveSignals(b,{date,kind:'index',entries:[evidence('12345',{total:99,source:'https://www.etsy.com/shop/Other'})]},t))
})
test('Part des avis de la boutique entière, badge qualitatif, variantes et EverBee isolés',()=>{
  const first=sample(start,22,10,140,600)
  const last=sample(date,25,11,200,700,true)
  const [a,b,c]=observe([last,first])
  assert.equal(a.period.units,5)
  assert.equal(a.period.days,19)
  assert.equal(a.period.confidence,'Indicative')
  assert.equal(a.period.concordant,true)
  assert.ok(a.period.units+b.period.units<100)
  assert.equal(c.period,a.period)
  assert.equal(observe([sample(date,25,11,200,700,false),first])[0].period.units,5)
  assert.equal(observe([last,first],7)[0].period,null)
  const [g]=follow([{date,items}],30,[{...last,everbee:{'12345':99}},first])
  assert.equal(g.item.monthlySales,99)
  assert.deepEqual(g.history.map(h=>h.reviews),[25,22])
  assert.equal(g.history[1].price,undefined)
  assert.equal(g.demand.period.units,5)
  assert.equal(g.demand.simulation.units,87.5)
})
test('Aucune attribution sur relevé unique, baisse, avis insuffisants, absence de hausse ou dates décalées',()=>{
  const first=sample(start,22,10,140,600)
  for(const end of [[25,11,200,590],[25,11,200,600],[22,11,200,700],[25,10,144,700],[21,11,200,700],
     [25,11,null,700],[null,11,200,700],[25,11,200,null],[25,11,130,700]]){
    assert.equal(observe([sample(date,...end),first])[0].period,null)
  }
  const single=observe([sample(date,25,null,235,1314)])[0]
  assert.equal(single.period,null)
  assert.equal(Math.round(single.simulation.units),140)
  const incomplete=observe([sample(date,25,null,235,1314),sample('2026-12-19',25,null,234,null)])[0]
  assert.equal(incomplete.period,null)
  assert.equal(incomplete.comparison.article,0)
  assert.equal(incomplete.comparison.store,1)
})
test('Contradiction sur une autre annonce, contrôlée avant les exclusions et sans doublon par variante',()=>{
  const first=sample(start,5,1,20,100)
  for(const last of [sample(date,12,12,30,200),sample(date,12,0,30,200),sample(date,12,31,30,200)]){
    for(const d of observe([last,first])){
      assert.equal(d.period,null)
      assert.equal(d.simulation,null)
    }
  }
  assert.equal(observe([sample(date,12,2,30,200),first])[0].period.units,70)
})
test('Index daté et compteur direct, dédoublonnés et marqués fragiles',()=>{
  const p=sample(date,25,null,200,700)
  const first=sample(start,22,null,140,null)
  const [d]=observe([{...p,index:{'s-maker123':{total:500,asOf:start}}},first])
  assert.equal(d.period.confidence,'Fragile')
  assert.equal(d.period.units,10)
  assert.equal(d.badge,undefined)
  assert.equal(d.period.concordant,false)
})
test('Un avis indexé ancien ne produit aucun nouveau point daté',()=>{
  const [g]=follow([{date,items}],30,[])
  assert.equal(g.history[0].reviews,null)
  assert.equal(g.item.reviews,45)
  assert.equal(g.demand.dated,false)
  assert.equal(g.demand.period,null)
})

const datesRecord=(extra={})=>({id:'12345',seen:date,shop:seller,source:'https://www.etsy.com/listing/12345/product',
  status:'partial',asOf:date,total:32,dates:['2026-11-20','2026-11-21',date,date],...extra})
test('Dates de publication sur 30 jours inclusifs sans inventer des commandes, même si la vue des compteurs est plus courte',async()=>{
  const b=store()
  const entry=datesRecord({shopDates:[date,'2026-12-03'],ratio:{sales:3000,ratings:500,rounded:true},name:'ignored',text:'ignored'})
  const input={date,kind:'reviewDates',entries:[entry]}
  assert.equal((await saveSignals(b,input,t)).added,1)
  assert.equal((await saveSignals(b,input,t)).existing,1)
  const signals=await readSignals(b)
  assert.equal(JSON.stringify(signals).includes('ignored'),false)
  const groups=follow([{date,items}],7,signals)
  const w=groups[0].demand.window
  assert.equal(w.from,'2026-11-21')
  assert.equal(w.dated,5)
  assert.equal(w.count,4)
  assert.equal(w.days[0].n,2)
  assert.equal(w.scenario.units,24)
  assert.equal(w.complete,false)
  assert.equal(groups[0].item.monthlySales,undefined)
  assert.equal(groups[0].demand.period,null)
  assert.equal(groups[0].shop.latest,undefined)
  assert.equal(groups[1].demand.window,null)
  assert.deepEqual(groups[2].demand.window,w)
})
test('Les mêmes avis ne se cumulent pas avec les relectures, les compteurs exacts priment sur les arrondis',async()=>{
  const b=store()
  const save=(d,r)=>saveSignals(b,{date:d,kind:'reviewDates',entries:[datesRecord({asOf:d,...r})]},t)
  await save('2026-12-17',{dates:['2026-12-15','2026-12-16']})
  await save(date,{dates:['2026-12-16',date],ratio:{sales:3000,ratings:500,rounded:true}})
  const signals=await readSignals(b)
  Object.assign(signals[0],sample(date,32,1,100,500))
  const [g]=observe(signals)
  assert.equal(g.window.count,3)
  assert.equal(g.window.scenario.units,15)
  assert.equal(g.window.scenario.rounded,false)
  const [later]=observe([{date:'2027-01-16'},...signals],0)
  assert.equal(later.window.count,1)
})
test('Aucune conversion en vente sans avis récent, même en cas de couverture complète',async()=>{
  for(const [status,total] of [['missing',null],['partial',55],['complete',0]]){
    const b=store()
    await saveSignals(b,{date,kind:'reviewDates',entries:[datesRecord({status,total,dates:[]})]},t)
    const w=observe(await readSignals(b))[0].window
    assert.equal(w.complete,status==='complete')
    assert.equal(w.scenario,null)
  }
})
test('Dates invérifiables, nombre contradictoire, mauvais vendeur et faux historique complet refusés',async()=>{
  const b=store()
  for(const row of [{dates:['2026-12-21']},{shopDates:['2026-11-31']},{dates:[null]},{asOf:start},{status:'complete'},
    {status:'missing'},{total:2},{shop:'Other'},{source:'https://www.etsy.com/listing/56789/product'},
    {ratio:{sales:30,ratings:0,rounded:false}},{ratio:{sales:200,ratings:500,rounded:false}}]){
    await assert.rejects(saveSignals(b,{date,kind:'reviewDates',entries:[datesRecord(row)]},t))
  }
})
