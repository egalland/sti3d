// Isolated world. Never forward commands from the site to arbitrary extensions or tabs.
(() => {
  "use strict";
  if (location.origin !== "https://strate.example.invalid" || self !== top) return;
  const post = data => window.postMessage(data, location.origin);
  const installed = () => post({ type:"strate.mw.installed.v1", version:chrome.runtime.getManifest().version });
  let ready = false, waiting = false, active = null, timer;
  async function drain() {
    if (!ready || waiting || active) return;
    waiting = true;
    try {
      const result = await chrome.runtime.sendMessage({ op:"take" });
      if (result?.watch) post({type:"strate.mw.watch.v1",watch:result.watch});
      if (result?.run) post({type:"strate.mw.progress.v1",run:result.run});
      if (!result?.batch) return;
      const { id, items } = result.batch;
      active = { id, items };
      post({ type:"strate.mw.push.v1", id, items });
      timer = setTimeout(() => finish({ id, ok:false }), 75000);
    } catch { /* The next heartbeat can resume after a worker restart. */ }
    finally { waiting = false; }
  }
  async function finish(data) {
    if (!active || active.id !== data.id) return;
    clearTimeout(timer);
    active = null;
    waiting = true;
    try {
      await chrome.runtime.sendMessage({
        op:"ack", id:data.id, ok:data.ok === true, added:data.added, updated:data.updated,
        targets:Array.isArray(data.targets) ? data.targets.slice(0,60) : []
      });
    } catch { /* Unacknowledged items remain in local storage. */ }
    finally { waiting = false; }
    if (data.ok === true) void drain();
  }
  window.addEventListener("message", event => {
    if (event.origin !== location.origin || event.source !== window) return;
    const data = event.data;
    if(data?.type==="strate.bambu.read.v1" && /^[a-f0-9-]{36}$/.test(data.requestId)){
      const {requestId,nonce,proof,since}=data;
      const previewed=Array.isArray(data.previewed)?data.previewed.slice(-4096).filter(id=>typeof id==="string"&&/^[a-f0-9]{32}$/.test(id)):undefined;
      chrome.runtime.sendMessage({op:"bambuHistory",nonce,proof,since,previewed}).then(result=>{
        post({type:"strate.bambu.result.v1",requestId,result});
      }).catch(()=>post({type:"strate.bambu.result.v1",requestId,result:{ok:false,error:"extension"}}));
      return;
    }
    if (data?.type === "strate.mw.ready.v1") {
      ready = true;
      installed();
      void drain();
    } else if (data?.type === "strate.mw.ack.v1" && typeof data.ok === "boolean") {
      void finish(data);
    }
  });
  chrome.runtime.onMessage.addListener((message, sender, reply) => {
    if (sender.id !== chrome.runtime.id) return;
    if (message?.op === "safe-refresh") {
      // Ne pas faire perdre une saisie lors du rechargement du module.
      const clear=!waiting&&!active&&!document.querySelector('[role=dialog],form,textarea,[contenteditable=true],input[type=file]');
      reply(clear && ["#journal","#printer"].includes(location.hash) ? location.href : null);
      return;
    }
    if (message?.op === "progress") {
      if (ready) post({type:"strate.mw.progress.v1",run:message.run});
      reply(true);
      return;
    }
    if (message?.op !== "drain") return;
    reply(ready);
    void drain();
  });
  installed();
  window.addEventListener("load", () => {
    installed();
    // Only the authenticated app signals readiness after it has loaded the vault.
    // The sign-in page can stay open indefinitely without receiving collection data.
  }, { once:true });
  setInterval(drain, 15000);
})();
