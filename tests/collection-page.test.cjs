const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs"), path = require("node:path"), vm = require("node:vm");
const turn = () => new Promise(resolve => setImmediate(resolve));
const url = "https://makerworld.com/fr/@atelier/collections/models";
const token = "scan-17";
const source = name => fs.readFileSync(path.join(__dirname, "../extension", name), "utf8");

// Each timer fires at most once per second, as in a background tab.
function page(opts = {}) {
  const messages = [], moves = [], timers = new Map(), events = new Map();
  let now = 0, seq = 0, listener, profileReads = 0, observers = 0;
  const state = {
    owner:"atelier", count:2, loaded:2, title:"Collections", login:false,
    href:url, visibility:"hidden", ...opts
  };
  function node(text, attrs = {}) {
    return {
      innerText:text, textContent:text, childElementCount:0, closest:()=>null,
      getAttribute:k=>attrs[k] ?? null, querySelectorAll:()=>[], matches:()=>false
    };
  }
  const ownerLink = () => ({
    ...node("Collections", {href:"/fr/@"+state.owner+"/collections"}),
    closest:s=>s.startsWith("header, nav") ? {} : null
  });
  const links = () => Array.from({length:state.loaded}, (_, i) => ({
    ...node("", {href:"/fr/models/"+(state.ids?.[i] ?? i+1)+"-test", title:"Carte "+(i+1)}),
    getBoundingClientRect:()=>({bottom:(i+1)*200-ctx.scrollY})
  }));
  const root = {clientHeight:800, get scrollHeight(){return state.loaded*200;}};
  function querySelectorAll(selector) {
    if (selector.startsWith('a[title="Collections"')) return state.owner ? [ownerLink()] : [];
    if (selector === 'a[href*="/models/"]') return links();
    if (selector.startsWith('h1,h2,')) return state.count == null ? [] : [node("Modèles ("+state.count+")")];
    if (selector.includes("dialog[open]") && state.login) return [node("Se connecter")];
    return [];
  }
  const handlers = {
    addEventListener:(key,handler)=>events.set(key,handler),
    removeEventListener:(key,handler)=>{if(events.get(key)===handler) events.delete(key);}
  };
  const document = {
    ...handlers, dispatchEvent:e=>state.notified?.(e,ctx.scrollY), documentElement:root, scrollingElement:root,
    get title(){return state.title;}, get visibilityState(){return state.visibility;},
    hasFocus:()=>!!state.focused,
    body:{querySelectorAll},querySelectorAll,querySelector:()=>null
  };
  const runtime = {
    id:"test", onMessage:{addListener:fn=>{listener=fn;}},
    async sendMessage(m) {
      messages.push(m);
      if (m.op==="status") return {
        auto:state.auto!==false, ...(state.normal ? {} : {watch:{token,url,windowed:state.windowed,headOnly:state.headOnly}})
      };
      return {ok:true,runId:"manual"};
    }
  };
  const ctx=vm.createContext({Event,
    ...handlers, chrome:{runtime},document,URL,AbortController,fetch:state.fetch,
    location:{get href(){return state.href;}}, Date:{now:()=>now},
    scrollY:opts.scrollY||0, innerHeight:800,
    scrollTo:({top})=>{moves.push(top);ctx.scrollY=top;state.moved?.(top);},
    setTimeout(fn,ms){timers.set(++seq,{fn,at:now+Math.max(1000,ms)});return seq;},
    clearTimeout:id=>timers.delete(id),setInterval:()=>1,clearInterval:()=>{},
    MutationObserver:class {observe(){observers++;} disconnect(){}},
    StrateProfile:{read:async()=>{profileReads++;return {};}}
  });
  ctx.self=ctx.top=ctx.window=ctx;
  for (const name of ["extract.js","scroll.js","maker.js"]) vm.runInContext(source(name),ctx,{filename:name});
  const dispatch = (msg,id="test") => listener(msg,{id},()=>{});
  const result = () => messages.find(m=>m.op==="watched");
  async function run(steps=90) {
    await turn();
    for(let i=0;i<steps&&timers.size;i++){
      const [id,t]=[...timers].sort((a,b)=>a[1].at-b[1].at)[0];
      timers.delete(id);now=t.at;
      state.tick?.(now);
      t.fn();
      await turn();
    }
    return result();
  }
  return {state,dispatch,run,messages,moves,events,timers,
    stats:()=>({profileReads,observers,now}),ops:()=>messages.map(m=>m.op)};
}

test("L’onglet dédié attend le propriétaire et les cartes puis lit une longue liste sans profils", async()=>{
  const h=page({owner:"",loaded:0,count:600});
  h.state.tick=ms=>{
    if(ms===2000) h.state.owner="atelier";
    if(ms===9000) h.state.loaded=30;
  };
  h.state.moved=top=>{
    if(top+800>=h.state.loaded*200) h.state.loaded=Math.min(600,h.state.loaded+30);
  };
  h.dispatch({op:"settings",auto:true});
  const r=await h.run();
  assert.deepEqual(h.ops(),["status","watched"]);
  assert.equal(h.messages[0].readerReady,true);
  assert.equal(r.token,token);
  assert.equal(r.complete,true);
  assert.equal(r.reason,"");
  assert.equal(r.items.length,600);
  assert.equal(r.items.at(-1).title,"Carte 600");
  assert.ok(h.stats().now<75000);
  assert.equal(h.stats().observers,0);
  assert.equal(h.stats().profileReads,0);
  assert.equal(h.timers.size,0);
});

test("Ni connexion, ni challenge, ni redirection, ni propriétaire ambigu ne transmettent de fiche",async()=>{
  for(const opts of [{login:true},{title:"Just a moment..."},{owner:"autre"},{owner:""},
    {href:url+"?page=2"},{href:"https://makerworld.com/login"}]){
    const h=page(opts),r=await h.run();
    assert.deepEqual(h.ops(),["status","watched"]);
    assert.equal(r.items.length,0);
    assert.equal(r.complete,false);
    assert.ok(r.reason);
    assert.deepEqual(h.moves,[]);
  }
});

test("Un changement d’identité, une connexion ou une navigation en cours invalident même le début de la liste",async()=>{
  for(const change of [{owner:"autre"},{owner:""},{login:true},{href:url+"#other"}]){
    const h=page({count:20,loaded:10});
    h.state.tick=()=>Object.assign(h.state,change);
    const r=await h.run();
    assert.equal(r.items.length,0);
    assert.equal(r.complete,false);
    assert.deepEqual(h.moves,[1200]);
  }
});

test("Une liste incomplète identifiée reste exploitable, avec un motif fixe et un délai borné",async()=>{
  for (const count of [null,9,999]) {
    const h=page({count,loaded:8});
    if(count===999) h.state.moved=()=>{h.state.loaded+=2;};
    const r=await h.run();
    assert.equal(r.complete,false);
    assert.ok(r.items.length>=8);
    assert.ok(r.reason);
    assert.ok(h.stats().now<=75000);
    if(count===999) assert.match(r.reason,/Délai/);
  }
});

test("Annuler n’envoie rien et ne replace jamais l’onglet repris par l’utilisateur",async()=>{
  for(const when of ["startup","reading","visible","disabled"]) {
    const h=page({count:100,loaded:10});
    if(when!=="startup") await turn();
    const before=h.moves.slice();
    if(when==="visible") {
      h.state.visibility="visible";
      h.events.get("visibilitychange")();
    } else if(when==="disabled") h.dispatch({op:"settings",auto:false});
    else h.dispatch({op:"cancelWatch",token});
    h.dispatch({op:"settings",auto:true});
    await h.run();
    assert.deepEqual(h.ops(),["status"]);
    assert.deepEqual(h.moves,before);
    assert.equal(h.timers.size,0);
    assert.equal(h.stats().observers,0);
  }
});

test("Un autre jeton ne peut pas interrompre le scan et aucun profil n’est ouvert",async()=>{
  const h=page();
  await turn();
  h.dispatch({op:"cancelWatch",token:"autre"});
  h.dispatch({op:"cancelWatch",token},"étranger");
  h.dispatch({op:"read",token,card:{}});
  h.dispatch({op:"settings",auto:true});
  assert.equal((await h.run()).complete,true);
  assert.equal(h.stats().profileReads,0);
  assert.deepEqual(h.ops(),["status","watched"]);
});

test("Un onglet ordinaire conserve la collecte automatique sur place et l’import manuel",async()=>{
  const normal=page({normal:true,count:10,visibility:"visible"});
  await normal.run();
  assert.deepEqual(normal.ops(),["status","own","queue"]);
  assert.equal(normal.messages.at(-1).manual,false);
  const manual=page({normal:true,visibility:"visible",auto:false,count:8,loaded:6,owner:"autre"});
  manual.state.moved=()=>{manual.state.loaded=8;};
  await turn();
  manual.dispatch({op:"manual"});
  await manual.run();
  assert.equal(manual.messages.at(-1).op,"collected");
  assert.equal(manual.messages.at(-1).complete,true);
  assert.equal(manual.messages.at(-1).items.length,8);
  assert.deepEqual(manual.moves,[400,0]);
});

test("Liste à défilement différé, le dernier groupe est chargé sans peinture ni prise de focus",async()=>{
  const h=page({count:67,loaded:20});
  const stages=[];
  h.state.notified=(event,position)=>{
    assert.equal(event.type,"scroll");
    assert.equal(event.bubbles,true);
    if(position+800>=h.state.loaded*200){
      stages.push(h.state.loaded);
      h.state.loaded=Math.min(67,h.state.loaded+20);
    }
  };
  const result=await h.run();
  assert.ok(result.complete);
  assert.deepEqual(stages,[20,40,60]);
  assert.equal(result.items.length,67);
});

test("Début de liste masqué, deux lectures identiques suffisent sans défilement",async()=>{
  for (const loaded of [20,32]) {
    let scrolls=0;
    const h=page({headOnly:true,count:67,loaded,notified:()=>scrolls++});
    const r=await h.run();
    assert.deepEqual(h.ops(),["status","watched"]);
    assert.equal(r.token,token);
    assert.equal(r.complete,false);
    assert.equal(r.head,true);
    assert.equal(r.expected,67);
    assert.equal(r.items.length,loaded);
    assert.equal(r.reason,"");
    assert.equal(h.stats().now,1000);
    assert.deepEqual(h.moves,[]);
    assert.equal(scrolls,0);
  }
});

test("Le contrôle rapide confirme aussi les listes intégralement chargées, même vides",async()=>{
  for (const count of [0,5,20,27]) {
    const h=page({headOnly:true,count,loaded:count});
    const r=await h.run();
    assert.equal(r.complete,true);
    assert.equal(r.head,undefined);
    assert.equal(r.items.length,count);
    assert.ok(h.stats().now>=1000);
    assert.deepEqual(h.moves,[]);
  }
});

test("Le contrôle rapide exige les mêmes identifiants et le compteur sur deux rendus de suite",async()=>{
  const h=page({headOnly:true,count:67,loaded:20});
  h.state.tick=ms=>{
    if(ms===1000) h.state.ids=[99];
    if(ms===2000) h.state.count=null;
    if(ms===3000) h.state.count=67;
  };
  const r=await h.run();
  assert.equal(h.stats().now,4000);
  assert.equal(r.head,true);
  assert.equal(r.items.length,20);
  assert.match(r.items[0].url,/models\/99-test/);
  assert.deepEqual(h.moves,[]);
});

test("Sans compteur, sans vingt cartes uniques ou loin du haut, seul le résultat partiel est transmis",async()=>{
  for(const opts of [{count:null},{loaded:19},{ids:[2]},{scrollY:40}]){
    const h=page({headOnly:true,count:67,loaded:20,...opts});
    const r=await h.run();
    assert.equal(r.complete,false);
    assert.equal(r.head,undefined);
    assert.ok(r.reason);
    assert.ok(r.items.length>=19);
    assert.deepEqual(h.moves,[]);
  }
});

test("Une fenêtre dédiée visible sans focus peut lire la collection entière",async()=>{
  const h=page({windowed:true,visibility:"visible",count:67,loaded:20});
  h.state.moved=()=>{h.state.loaded=Math.min(67,h.state.loaded+20);};
  await turn();
  h.events.get("pointerdown")({isTrusted:false});
  h.events.get("keydown")({isTrusted:false});
  const r=await h.run();
  assert.equal(r.complete,true);
  assert.equal(r.items.length,67);
  assert.deepEqual(h.ops(),["status","watched"]);
  assert.equal(h.moves.length,3);
  assert.equal(h.events.size,0);
});

test("La reprise de la fenêtre dédiée annule immédiatement la lecture sans restaurer la position",async()=>{
  for(const action of ["initial","hasFocus","focus","keydown","pointerdown","worker"]){
    const h=page({windowed:true,visibility:"visible",count:67,loaded:20,focused:action==="initial"});
    await turn();
    const before=h.moves.slice();
    assert.equal(before.length,action==="initial"?0:1);
    if(action==="hasFocus") h.state.focused=true;
    else if(action==="worker") h.dispatch({op:"cancelWatch",token});
    else if(action!=="initial") h.events.get(action)({isTrusted:true});
    await h.run();
    assert.deepEqual(h.ops(),["status"]);
    assert.deepEqual(h.moves,before);
    assert.equal(h.events.size,0);
    assert.equal(h.timers.size,0);
  }
});

test("Un zéro provisoire au chargement ne remplace jamais le dernier inventaire",async()=>{
  for (const headOnly of [true,false]){
    const h=page({headOnly,count:0,loaded:0});
    h.state.tick=ms=>{if(ms===10000){h.state.count=67;h.state.loaded=20;}};
    h.state.moved=()=>{h.state.loaded=Math.min(67,h.state.loaded+20);};
    const r=await h.run();
    assert.equal(r.items.length,headOnly?20:67);
    assert.ok(h.stats().now>=10000);
  }
});

test("Une liste déjà affichée en entier établit le point de comparaison sans déplacer la page",async()=>{
  const h=page({normal:true,visibility:"visible",count:67,loaded:67});
  await h.run();
  assert.deepEqual(h.ops(),["status","own","observed"]);
  assert.equal(h.messages.at(-1).items.length,67);
  assert.deepEqual(h.moves,[]);
});

test("Service personnel paginé, cohérence des cartes, titres, confidentialité et refus d’une liste étrangère",async()=>{
  for(const mode of ["ok","other","duplicate","login","noid","limited"]){
    const paths=[];
    const h=page({headOnly:true,count:67,loaded:20,fetch:async(url,params)=>{
      assert.equal(params.credentials,"same-origin");
      assert.equal(params.mode,"same-origin");assert.equal(params.redirect,"error");
      assert.equal(params.method,"GET");assert.equal(new URL(url).origin,"https://makerworld.com");
      paths.push(url);
      const profile=url.endsWith("/my/profile");
      const offset=Number(new URL(url).searchParams.get("offset"));
      const status=mode==="login"?401:mode==="limited"?429:200;
      return {ok:status===200,status,headers:{get:key=>key==="content-type"?"application/json":null},
        json:async()=>profile?{uid:mode==="noid"?"":"987654",name:"private test"}:
          {total:67,designs:Array.from({length:Math.min(20,67-offset)},(_,i)=>({
            id:mode==="duplicate"?1:offset+i+(mode==="other"?2:1),title:"Test "+i,author:"private test",
            cover:"https://cdn.bblmw.com/ok.png?private"
          }))}};
    }});
    const result=await h.run();
    assert.equal(result.complete,mode==="ok");
    assert.equal(result.items.length,mode==="ok"?67:20);
    assert.ok(!JSON.stringify(result).includes("private"));
    assert.ok(!JSON.stringify(result).includes("987654"));
    if(mode==="ok"){
      assert.equal(paths.length,5);assert.equal(result.source,"service");
      assert.equal(result.items[66].image,"https://cdn.bblmw.com/ok.png");
    }
    if(["login","limited"].includes(mode))assert.equal(paths.length,1);
  }
});
