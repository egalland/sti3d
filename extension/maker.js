(() => {
  "use strict";
  if (self !== top) return;
  const X = globalThis.StrateExtract;
  const initialURL = location.href, deadline = Date.now() + 73000;
  const send = msg => chrome.runtime.sendMessage(msg);
  let collector, reader;
  let starting = true, requestedAuto, watch, cancelledToken;
  async function watchCollection({token,url,windowed,headOnly}) {
    const controller = new AbortController();
    controller.token = token;
    watch = controller;
    const cancel = () => controller.abort();
    const taken = () => {
      if (windowed === true ? document.hasFocus() : document.visibilityState === "visible") cancel();
      return controller.signal.aborted;
    };
    const interaction = event => { if (event.isTrusted) cancel(); };
    document.addEventListener("visibilitychange", taken);
    window.addEventListener("pagehide", cancel);
    if (windowed === true) {
      window.addEventListener("focus", cancel);
      window.addEventListener("keydown", interaction, true);
      window.addEventListener("pointerdown", interaction, true);
    }
    try {
      if (taken()) return;
      const rejected = {items:[],complete:false,reason:"La collection personnelle n’a pas pu être confirmée."};
      let result = rejected;
      try {
        if (initialURL === url && location.href === url && X.isCollection(url)) {
          result = await StrateScroll.collect(document, window, controller.signal, undefined,
            {url,deadline,taken,headOnly:headOnly === true});
          if (taken()) return;
          if (location.href !== url || !X.isOwnCollection(document, url)) result = rejected;
        }
      } catch { result = rejected; }
      if (!taken()) await send({op:"watched",token,...result});
    } finally {
      document.removeEventListener("visibilitychange", taken);
      window.removeEventListener("pagehide", cancel);
      window.removeEventListener("focus", cancel);
      window.removeEventListener("keydown", interaction, true);
      window.removeEventListener("pointerdown", interaction, true);
      controller.abort();
    }
  }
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
        if (!response?.ok) return;
        lastOwner = own;
      }
      if (!auto || !own || url !== location.href || X.ownCollectionURL(document,url)!==own) return;
      let items = [];
      if (X.isOwnCollection(document, url)) {
        const cards = X.collection(document, url);
        const total = StrateScroll.count(document,url);
        items = cards.filter(item => !visited.has(item.url));
        // A collection already displayed by its owner can also establish the
        // baseline. Never scroll this tab or include filtered/partial lists.
        if (items.length && own === url && cards.length === total && document.visibilityState === "visible") {
          const result = await send({op:"observed", owner:own, items:cards, expected:total});
          if (result?.ok && previous === location.href) cards.forEach(item=>visited.add(item.url));
          return;
        }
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
      const result = await send({ op:"queue", manual:false, owner:own, items });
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
    if (msg?.op === "cancelWatch" && msg.token) {
      if (starting) cancelledToken = msg.token;
      if (watch?.token === msg.token) watch.abort();
      reply(true);
      return;
    }
    if (msg?.op === "read" && msg.token && msg.card) {
      if (!watch && !starting) readOne(msg);
      reply(true);
      return;
    }
    if (msg?.op === "stop") {
      if (collector && collector.run === msg.run) collector.abort();
      if (reader && reader.token === msg.token) reader.abort();
      reply(true);
      return;
    }
    if (msg?.op === "settings") {
      reply(true);
      if (starting) requestedAuto = msg.auto;
      else if (!watch) configure(msg.auto);
      else if (!msg.auto) watch.abort();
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
      if (starting || (watch && !watch.signal.aborted)) {
        reply({ok:false,error:"Lecture de la page en cours. Réessaie dans un instant."});
        return;
      }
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
  function start(state) {
    starting = false;
    if (state?.watch) {
      // This tab never starts the ordinary collection observer, even on a
      // settings broadcast or if cancellation arrived before the status reply.
      if (state.auto === true && requestedAuto !== false && state.watch.token && state.watch.token !== cancelledToken)
        void watchCollection(state.watch).catch(()=>{});
      else { watch = new AbortController(); watch.abort(); }
      return;
    }
    X.observeProfile(document, window);
    configure(requestedAuto ?? state?.auto);
    if (state?.read) readOne(state.read);
  }
  send({ op:"status", readerReady:true }).then(start, () => start(null));
})();
