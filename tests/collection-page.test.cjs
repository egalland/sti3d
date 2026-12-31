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
    ...node("", {href:"/fr/models/"+(i+1)+"-test", title:"Carte "+(i+1)}),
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
    ...handlers, documentElement:root, scrollingElement:root,
    get title(){return state.title;}, get visibilityState(){return state.visibility;},
    body:{querySelectorAll},querySelectorAll,querySelector:()=>null
  };
  const runtime = {
    id:"test", onMessage:{addListener:fn=>{listener=fn;}},
    async sendMessage(m) {
      messages.push(m);
      if (m.op==="status") return {
        auto:state.auto!==false, ...(state.normal ? {} : {watch:{token,url}})
      };
      return {ok:true,runId:"manual"};
    }
  };
  const ctx=vm.createContext({
    ...handlers, chrome:{runtime},document,URL,AbortController,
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
  const normal=page({normal:true,visibility:"visible"});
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
