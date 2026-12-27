import test from 'node:test'
import assert from 'node:assert/strict'
import {mergeMaker,makerLink,readMaker,modelSpec,makerTargets} from './maker.js'
const base={models:[],journal:[{id:'p'}],spools:[{id:'a',remaining:1}]}
const card={url:'https://www.makerworld.com/en/models/52-box?ref=me',title:'Box',image:'https://makerworld.bblmw.com/makerworld/design/test.png?utm=ad'}
const item={...card,url:'https://makerworld.com/fr/models/52-boite#profileId-5',grams:40,seconds:60,material:'PLA',parts:[{material:'PLA',color:'#ffffff',grams:40}]}
test('Filtre des champs et domaines',()=>{
  for(const u of ['http://makerworld.com/models/3','https://makerworld.com.example.org/models/4','https://user@makerworld.com/models/5','https://makerworld.com/en/collections/1','javascript:alert(1)'])assert.equal(makerLink(u),null)
  const data=readMaker({...card,evil:1,grams:-10,seconds:'120',image:'https://unknown.example/makerworld/a.jpg'})
  assert.deepEqual(data,{id:'52',url:'https://makerworld.com/en/models/52-box',title:'Box'})
  assert.equal(readMaker(card).image,'https://makerworld.bblmw.com/makerworld/design/test.png')
  assert.throws(()=>mergeMaker(base,Array(61).fill(card)))
  assert.throws(()=>mergeMaker(base,[card,{url:'xxx'}]))
})
test('Import unique, répétable, sans effet sur les bobines',()=>{
  const {db,added}=mergeMaker(base,[card,item,card])
  assert.equal(added,1)
  assert.equal(db.models[0].mw.profileId,'5')
  assert.equal(db.models[0].versions[0].meta.g,40)
  assert.equal(mergeMaker(db,[card]).db,db)
  assert.equal(mergeMaker(db,[item]).db,db)
  assert.equal(db.spools,base.spools)
  assert.equal(db.journal,base.journal)
  assert.equal(base.models.length,0)
})
test('Fiche existante, conservation des fichiers et des ajustements',()=>{
  const v={meta:{g:21,s:100,material:'PETG',colors:['#ffffff']},files:[{name:'a.3mf'}],label:'Projet'}
  const m={makerworld:card.url,name:'Moi',status:'archived',versions:[v],etsy:[{}]}
  const {db,updated}=mergeMaker({models:[m]},[item])
  const x=db.models[0]
  assert.equal(updated,1)
  assert.equal(x.name,'Moi')
  assert.equal(x.status,'archived')
  assert.equal(x.etsy,m.etsy)
  assert.equal(x.versions[0],v)
  assert.equal(modelSpec(x,v).parts[0].grams,21)
  assert.equal(modelSpec(x,{...v,plan:{grams:25}}).grams,25)
})
test('Ne pas emprunter du poids à un autre profil',()=>{
  const {db}=mergeMaker(base,[item])
  const next=mergeMaker(db,[{url:item.url.replace('-5','-6'),profile:'other',seconds:120}]).db.models[0]
  const spec=modelSpec(next,next.versions[0])
  assert.equal(spec.grams,null)
  assert.equal(spec.seconds,120)
  assert.deepEqual(spec.parts,[])
})
test('Répartition issue du trancheur, pas de déduction sur un total incomplet',()=>{
  const plateDetails=[{filaments:[{g:2,color:'#123456',material:'PLA'}]},{filaments:[{g:3,color:'#666666',material:'PLA'}]}]
  const spec=g=>modelSpec({mw:item},{meta:{g,plateDetails,material:'PLA'}})
  assert.deepEqual(spec(5).parts.map(p=>p.grams),[2,3])
  assert.deepEqual(spec(6).parts,[])
  assert.equal(spec(6).seconds,null)
})

test('Relais limité aux identifiants demandés et aux ancres numériques des liens enregistrés',()=>{
  const db={models:[
    {makerworld:item.url,name:'Cube',mw:{profileId:'9'},etsy:[{price:10}]},
    {makerworld:'https://makerworld.com/models/53?profileId=10',mw:{profileId:'10'}},
    {makerworld:'https://makerworld.com/models/54#profileId-11&ref=a'},
    {makerworld:'https://makerworld.com/models/55#profileId-01'},
    {makerworld:'https://makerworld.com/models/56#other#profileId-12'},
    {makerworld:'https://makerworld.com.example.org/models/57#profileId-13'},
    {makerworld:'https://makerworld.com/models/58#profileId-14'}
  ]}
  assert.deepEqual(makerTargets(db,['53','52','54','55','56','57','59','52']),[
    {id:'53'},{id:'52',profileId:'5'},{id:'54'},{id:'55'},{id:'56'},{id:'57'},{id:'59'},{id:'52',profileId:'5'}])
  assert.deepEqual(makerTargets(db,[]),[])
  assert.equal(makerTargets(db,Array(60).fill('52')).length,60)
  for(const list of [null,'52',[52],['52','3.1'],['0'],['01'],['1'.repeat(19)],new Array(1),Array(61).fill('52')])
    assert.throws(()=>makerTargets(db,list))
  const duplicate={models:[{makerworld:item.url},{makerworld:item.url.replace('-5','-9')}]}
  assert.deepEqual(makerTargets(duplicate,['52']),[{id:'52'}])
})
test('Le marqueur de collection ne circule que pour le booléen true, sans persistance',()=>{
  const batch={...item,batch:true}
  assert.equal(readMaker(batch).batch,true)
  for(const value of [false,null,1,'true'])assert.ok(!('batch' in readMaker({...item,batch:value})))
  const {db}=mergeMaker(base,[readMaker(batch)])
  assert.ok(!('batch' in db.models[0].mw))
  assert.equal(mergeMaker(db,[batch]).db,db)
  assert.deepEqual(makerTargets(db,['52']),[{id:'52',profileId:'5'}])
})
test('La collection complète le profil choisi sans le remplacer, même si plusieurs profils arrivent',()=>{
  const {db}=mergeMaker(base,[{...card,url:item.url,profile:'Standard',grams:40,x2d:false}])
  const wrong={...item,url:item.url.replace('-5','-8'),batch:true,profile:'Rapide',grams:10,seconds:12,x2d:true}
  assert.equal(mergeMaker(db,[wrong]).db,db)
  assert.equal(mergeMaker(db,[{...wrong,url:card.url}]).db,db)
  const same={...item,batch:true,url:item.url.replace('/fr/','/en/'),profile:'Renommé',x2d:true}
  for(const rows of [[wrong,same],[same,wrong]]){
    const result=mergeMaker(db,rows)
    const model=result.db.models[0]
    assert.equal(result.updated,1)
    assert.equal(model.makerworld,item.url)
    assert.equal(model.mw.profile,'Standard')
    assert.equal(model.mw.x2d,false)
    assert.equal(model.versions[0].meta.s,60)
    assert.deepEqual(model.versions[0].meta.colors,['#FFFFFF'])
    assert.equal(mergeMaker(result.db,rows).db,result.db)
  }
  const explicit=mergeMaker(db,[{...wrong,batch:false}]).db.models[0]
  assert.equal(explicit.mw.profileId,'8')
  assert.equal(explicit.mw.grams,10)
})
test('Profil nommé sans ancre et ajustements manuels restent prioritaires',()=>{
  const {db}=mergeMaker(base,[{...card,profile:'Fin',grams:9}])
  const other={...item,batch:true,profile:'Large'}
  assert.equal(mergeMaker(db,[other]).db,db)
  const same=mergeMaker(db,[{...other,profile:'Fin',grams:9}]).db.models[0]
  assert.equal(same.mw.profileId,'5')
  assert.equal(same.mw.grams,9)
  assert.equal(same.mw.seconds,60)
  assert.equal(same.mw.parts,undefined)
  const empty=mergeMaker(base,[card]).db.models[0]
  const plan={grams:8,seconds:32}
  for(const model of [{...empty,plan},{...empty,versions:[{...empty.versions[0],plan}]}]){
    const saved={models:[model]}
    assert.equal(mergeMaker(saved,[other]).db,saved)
    assert.equal(modelSpec(model,model.versions[0]).grams,8)
  }
})
test('Une version locale avec contenu garde son poids, ses fichiers et ses autres données',()=>{
  const {db}=mergeMaker(base,[card])
  const initial=db.models[0]
  for(const version of [
    {files:[],meta:{g:21,s:43,material:'PETG'}},
    {...initial.versions[0],meta:{...initial.versions[0].meta,g:21}},
    {...initial.versions[0],files:[{name:'test.3mf'}],meta:{g:21}}
  ]){
    const model={...initial,versions:[version],etsy:[{}]}
    const source={models:[model]}
    const result=mergeMaker(source,[{...item,batch:true,license:'Exemple'}])
    const restored=result.db.models[0]
    assert.equal(restored.versions[0],version)
    assert.equal(modelSpec(restored,version).grams,21)
    assert.equal(restored.etsy,model.etsy)
    assert.equal(restored.makerworld,initial.makerworld)
    assert.equal(restored.mw.grams,undefined)
    assert.equal(restored.mw.license,'Exemple')
  }
})
test('Lien seul et plan manuel avec profil explicite : compléter le bon profil, conserver le plan',()=>{
  const version={files:[],meta:{},plan:{grams:3}}
  const model={makerworld:item.url,versions:[version]}
  const source={models:[model]}
  const other={url:item.url.replace('-5','-3'),grams:25,batch:true}
  assert.equal(mergeMaker(source,[other]).db,source)
  const row=mergeMaker(source,[{...item,batch:true}]).db.models[0]
  assert.equal(row.mw.grams,40)
  assert.equal(row.versions[0],version)
  assert.equal(modelSpec(row,version).grams,3)
})
