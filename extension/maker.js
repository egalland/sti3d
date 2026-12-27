(() => {
  "use strict";
  if (self !== top) return;
  const X = globalThis.StrateExtract;
  X.observeProfile(document, window);
  const send = msg => chrome.runtime.sendMessage(msg);
  let collector, reader;
  async function importCollection() {
    if (collector) return { ok:false, error:"Une collecte est déjà en cours." };
    const controller = new AbortController();
    collector = controller;
    try {
      const start = await send({op:"collect"});
      if (!start?.ok) return start;
      const run = start.runId;
      controller.run = run;
      // The collection tab, not the popup, stays alive while more cards appear.
      void StrateScroll.collect(document, window, controller.signal, (count, expected) => {
        void send({op:"scanning",run,count,expected}).catch(()=>{});
      }).then(({items,complete,reason}) =>
        send({op:"collected",run,items,complete,reason}),
        () => send({op:"collected",run,items:[],complete:false,reason:"Lecture interrompue. Relance la collecte."})
      ).catch(()=>{}).finally(()=>{ if (collector === controller) collector=null; });
      return start;
    } finally { if (!controller.run) collector=null; }
  }
  function readOne(msg) {
    if (reader?.token === msg.token) return;
    reader?.abort();
    const controller = new AbortController();
    reader = controller;
    controller.token = msg.token;
    void StrateProfile.read(document, window, msg.card, controller.signal)
      .catch(()=>({reason:"Lecture impossible."}))
      .then(result=>!controller.signal.aborted && send({op:"profile",token:msg.token,result}))
      .catch(()=>{});
  }
  let auto = false, previous = "", saved = null, visited = new Set(), observer;
  let timeout, poll, scanBusy = false, rerun = false, gesture = 0, lastOwner = "";
  const selection = () => {
    const url = location.href;
    if (X.isCollection(url)) return { kind:"collection", items:X.collection(document, url) };
    const item = X.model(document, url);
    return item ? { kind:"model", items:[item] } : { kind:"none", items:[] };
  };
  function recordClick(event) {
    if (!auto || !event.isTrusted) return;
    const target = event.target?.closest?.('button,[role=button],[role=checkbox],label,[role=menuitem],[class*="collect" i],[class*="bookmark" i]');
    if (!target || target.closest('[class*="recommend" i],[class*="related" i],nav,footer')) return;
    const label = [target.title, target.getAttribute("aria-label"), target.textContent?.slice(0,100),
      target.getAttribute("class"), target.querySelector("svg")?.getAttribute("data-testid")].join(" ");
    if (/collect|bookmark|favori|save|enregistr/i.test(label) || target.closest(".design-detail-header")) gesture = Date.now();
  }
  function confirmed() {
    const notices = document.querySelectorAll('[role=status],[role=alert],.MuiSnackbar-root,[class*="toast" i]');
    return [...notices].some(el => !el.closest('[hidden],[aria-hidden=true]') &&
      /^(?:added to (?:the |your )?collection|saved to (?:the |your )?collection|ajouté (?:à (?:la |votre )?collection|aux collections)|enregistré dans (?:la |votre )?collection)\b/i.test(el.innerText?.trim() || ""));
  }
  function schedule() {
    if (auto && !timeout) timeout = setTimeout(() => { timeout = 0; void scan(); }, 600);
  }
  async function scan() {
    if (!auto || collector) return;
    if (scanBusy) { rerun = true; return; }
    scanBusy = true;
    const url = location.href;
    try {
      if (previous !== url) {
        visited = new Set();
        saved = null;
        gesture = 0;
        previous = url;
      }
      const own = X.ownCollectionURL(document, url);
      if (own && own !== lastOwner) {
        const response = await send({ op:"own", url:own });
        if (response?.ok) lastOwner = own;
      }
      if (!auto || url !== location.href) return;
      let items = [];
      if (X.isOwnCollection(document, url)) {
        items = X.collection(document, url).filter(item => !visited.has(item.url));
      } else if (!X.isCollection(url)) {
        const current = X.saved(document, url);
        const justClicked = Date.now() - gesture < 15000;
        if (justClicked && ((current === true && saved !== true) || confirmed())) {
          const item = X.model(document, url);
          if (item && !visited.has(item.url)) items = [item];
        }
        if (!items.length && current !== null) saved = current;
      }
      if (!items.length) return;
      const result = await send({ op:"queue", manual:false, items });
      if (result?.ok && previous === location.href) {
        items.forEach(item => visited.add(item.url));
        gesture = 0;
        saved = true;
      }
    } catch { /* Retry on the next page update. */ }
    finally {
      scanBusy = false;
      if (rerun) { rerun = false; schedule(); }
    }
  }
  function configure(enabled) {
    auto = enabled === true;
    observer?.disconnect();
    clearInterval(poll);
    clearTimeout(timeout);
    timeout = 0;
    previous = "";
    lastOwner = "";
    document.removeEventListener("click", recordClick, true);
    if (!auto) return;
    document.addEventListener("click", recordClick, true);
    observer = new MutationObserver(schedule);
    observer.observe(document.documentElement, {
      subtree:true, childList:true, attributes:true,
      attributeFilter:["aria-pressed","aria-checked","aria-label","data-collected","data-saved","href","title"]
    });
    poll = setInterval(schedule, 12000);
    void scan();
  }
  chrome.runtime.onMessage.addListener((msg, sender, reply) => {
    if (sender.id !== chrome.runtime.id) return;
    if (msg?.op === "read" && msg.token && msg.card) {
      readOne(msg);
      reply(true);
      return;
    }
    if (msg?.op === "stop") {
      if (collector?.run === msg.run) collector.abort();
      if (reader?.token === msg.token) reader.abort();
      reply(true);
      return;
    }
    if (msg?.op === "settings") {
      reply(true);
      configure(msg.auto);
      return;
    }
    if (msg?.op === "inspect") {
      const { kind, items } = selection();
      reply({ kind, count:items.length, title:kind === "model" ? items[0].title : "",
        estimate:kind === "model" ? items[0] : null,
        own:X.isOwnCollection(document, location.href), ownUrl:X.ownCollectionURL(document, location.href) });
      return;
    }
    if (msg?.op === "manual") {
      if (X.isCollection(location.href)) {
        importCollection().then(reply,()=>reply({ok:false,error:"Relance l’import de cette collection."}));
        return true;
      }
      const { items } = selection();
      if (!items.length) { reply({ ok:false, error:"Aucun modèle chargé sur cette page." }); return; }
      send({ op:"queue", items, manual:true }).then(reply, () => reply({ok:false, error:"Envoi interrompu. Réessaie."}));
      return true;
    }
  });
  send({ op:"status", readerReady:true }).then(state => {
    configure(state?.auto);
    if (state?.read) readOne(state.read);
  }, () => {});
})();
