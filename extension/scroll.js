// Collect a manual selection or the personal list in a worker-owned tab.
(() => {
  "use strict";
  const LIMIT = 55000, IDLE = 5500;
  const hidden = '[hidden],[inert],[aria-hidden=true]';
  const outside = 'aside,footer,[role=dialog],[role=complementary],[class*="sidebar" i],[class*="recommend" i],[class*="related" i],[class*="suggest" i]';
  const shown = el => !el.closest(hidden) && el.style?.display !== "none" && el.style?.visibility !== "hidden" &&
    (!el.checkVisibility || el.checkVisibility({visibilityProperty:true, opacityProperty:true}));
  const label = el => (el?.innerText || el?.textContent || "").replace(/\s+/g," ").trim();
  const content = doc => doc.querySelector("main,[role=main]") || doc.body;
  const modelId = url => /^https:\/\/makerworld\.com\/(?:[a-z]{2}(?:-[a-z]{2,4})?\/)?models\/([1-9]\d*)(?:-[^/?#\\\s]+)?\/?(?:#profileId-[1-9]\d*)?$/i.exec(url)?.[1];

  // Requests originate in the paired MakerWorld page. No tokens, raw responses,
  // author details or account IDs are sent to the extension worker or to STI3D.
  async function personalList(win,signal,head,total,current) {
    const origin="https://makerworld.com";
    const numeric=n=>(typeof n==="string"||Number.isSafeInteger(n))&&/^[1-9]\d{0,17}$/.test(n);
    const valid=()=>!signal?.aborted&&current();
    async function read(path,label) {
      if(!valid())throw Error("Lecture arrêtée.");
      const abort=new AbortController(),cancel=()=>abort.abort();
      signal?.addEventListener("abort",cancel,{once:true});
      const limit=win.setTimeout(cancel,10000);
      try {
        const response=await win.fetch(origin+"/api/v1/"+path,{method:"GET",credentials:"same-origin",
          mode:"same-origin",redirect:"error",cache:"no-store",referrerPolicy:"no-referrer",
          headers:{Accept:"application/json"},signal:abort.signal});
        if(!response.ok)throw Error(label+" indisponible ("+response.status+").");
        if(!response.headers.get("content-type")?.includes("json")||Number(response.headers.get("content-length"))>5000000)
          throw Error(label+" non reconnu.");
        const data=await response.json();
        if(!valid()||!data)throw Error("Lecture interrompue.");
        return data.data??data;
      } finally {
        win.clearTimeout(limit);
        signal?.removeEventListener("abort",cancel);
      }
    }
    const profile=await read("user-service/my/profile","Profil MakerWorld");
    const uid=profile.uid??profile.userId??profile.user?.uid??profile.id;
    if(!numeric(uid))throw Error("Compte MakerWorld non identifié.");
    const cards=new Map(),size=20;
    for(let offset=0;offset<total&&offset<2000;offset+=size) {
      const result=await read("design-service/favorites/designs/"+uid+"?offset="+offset+"&limit="+size,"Liste MakerWorld");
      const rows=Array.isArray(result)?result:result.designs??result.items??result.list??result.hits??result.favorites;
      if(!Array.isArray(rows)||!rows.length||rows.length>size)throw Error("Format de liste MakerWorld non reconnu.");
      if(result.total!=null&&Number(result.total)!==total)throw Error("Compteur MakerWorld différent de celui de la page.");
      for(const row of rows) {
        const item=row?.design??row?.model??row;
        const id=item?.designId??item?.id;
        const title=typeof item?.title==="string"?item.title.replace(/\s+/g," ").trim().slice(0,220):"";
        if(!numeric(id)||!title||cards.has(String(id)))throw Error("Carte MakerWorld incomplète ou répétée.");
        const card={url:origin+"/en/models/"+id,title};
        const cover=item.cover??item.coverUrl??item.image;
        if(typeof cover==="string") {
          try{
            const u=new URL(cover);
            if(u.protocol==="https:"&&!u.port&&!u.username&&!u.password&&
               /(^|\.)(makerworld\.com|bblmw\.com|bambulab\.com)$/i.test(u.hostname))card.image=u.origin+u.pathname;
          }catch{/* Cover is optional. */}
        }
        cards.set(String(id),head.get(String(id))||card);
      }
      if(offset===0&&[...head.keys()].slice(0,Math.min(20,head.size)).some(id=>!cards.has(id)))
        throw Error("Les nouveautés et les cartes visibles ne correspondent pas.");
      if(cards.size>=total||rows.length<size)break;
    }
    if(!valid()||cards.size!==total||[...head.keys()].some(id=>!cards.has(id)))
      throw Error("La liste et les cartes affichées diffèrent.");
    return [...head.values(),...[...cards.entries()].filter(([id])=>!head.has(id)).map(([,card])=>card)];
  }

  function blocked(doc, watch) {
    const challenge = /^(?:just a moment|un instant|attention required|security verification|vérification de sécurité|verify (?:that )?you are human|vérifiez que vous êtes humain|captcha|access denied|accès refusé|checking your browser|too many requests)/i;
    if (challenge.test(doc.title?.trim())) return true;
    if (watch) {
      const login = /^(?:sign[ -]?in|log[ -]?in|connexion|se connecter|connectez-vous|please (?:log|sign) in|verification required|vérification requise)\b/i;
      if (login.test(doc.title?.trim())) return true;
      const gates = '#cf-challenge-running,#challenge-stage,[role=dialog] [data-sitekey],input[type=password]';
      if ([...doc.querySelectorAll(gates)].some(shown)) return true;
      for (const el of doc.querySelectorAll('h1,[role=dialog],dialog[open],[aria-modal=true],[role=alert]')) {
        if (shown(el) && [label(el),el.getAttribute("aria-label")].some(s => login.test(s) || challenge.test(s))) return true;
      }
    }
    return [...doc.querySelectorAll('h1,[role=alert],#challenge-form,#challenge-running,iframe[src*="challenges.cloudflare.com"],iframe[title*="captcha" i]')]
      .some(el => shown(el) && (el.matches('iframe,#challenge-form,#challenge-running') || challenge.test(label(el))));
  }

  // Ignore counts of folders, followers, likes and rounded labels such as 1.2K.
  function count(doc, url) {
    const page = new URL(url);
    const path = page.pathname.replace(/\/$/, "");
    const values = new Set();
    const selectors = 'h1,h2,[role=heading],[role=tab],[role=tablist] > *,[class*="tab" i],a[href*="/collections/models"],[class*="count" i],main button,main span,main > div,main > p';
    for (const el of doc.querySelectorAll(selectors)) {
      if (el.closest(outside + ',article,[role=listitem],[aria-selected=false],[aria-current=false]') ||
          el.closest("nav") && !el.closest('[role=tab],a[href*="/collections/models"]')) continue;
      const link = el.closest("a[href]");
      if (link) {
        try {
          const target = new URL(link.getAttribute("href"), url);
          if (target.origin !== page.origin || target.pathname.replace(/\/$/, "") !== path) continue;
        } catch { continue; }
      }
      if (el.childElementCount > 6 || (el.textContent || "").length > 80) continue;
      const match = label(el).normalize("NFKC").match(/^(?:mod[eè]les?|models?)\s*\(\s*([\d, .]+)\s*\)$|^([\d, .]+)\s+(?:mod[eè]les?|models?)$/i);
      if (!match || !shown(el)) continue;
      const number = (match[1] || match[2]).trim();
      if (!/^(?:\d{1,7}|\d{1,3}(?:[ ,.]\d{3}){1,2})$/.test(number)) continue;
      values.add(Number(number.replace(/\D/g, "")));
    }
    return values.size === 1 ? values.values().next().value : null;
  }

  function viewport(doc, win, links) {
    const root = doc.scrollingElement || doc.documentElement || doc.body;
    // Prefer a vertical pane enclosing the cards, never a menu or carousel.
    for (let el = links[0]?.parentElement; el && el !== root && el !== doc.body; el = el.parentElement) {
      if (el.clientHeight > 80 && el.scrollHeight > el.clientHeight + 1 &&
          /^(auto|scroll|overlay)$/.test(win.getComputedStyle?.(el)?.overflowY) && links.every(a => el.contains(a))) {
        return el;
      }
    }
    return root;
  }

  function wait(win, ms, signal) {
    return new Promise(resolve => {
      let timer;
      function stop() {
        win.clearTimeout(timer);
        signal?.removeEventListener("abort", stop);
        resolve();
      }
      if (signal?.aborted) return resolve();
      timer = win.setTimeout(stop, ms);
      signal?.addEventListener("abort", stop, {once:true});
    });
  }

  async function collect(doc, win, signal, progress, watch) {
    const X = globalThis.StrateExtract, url = win.location.href;
    const denied = reason => ({items:[], complete:false, reason});
    if (!X?.isCollection(url)) return denied("Ouvre une collection MakerWorld.");
    const found = new Map(), started = Date.now(), positions = new Map();
    const deadline = watch ? watch.deadline : started + LIMIT;
    const pause = ms => wait(win, Math.min(ms, Math.max(0, deadline - Date.now())), signal);
    const finish = (reason = "") => ({items:[...found.values()], complete:!reason, reason});
    const same = () => win.location.href === url && (!win.document || win.document === doc);
    const isPage = el => el === (doc.scrollingElement || doc.documentElement || doc.body);
    const top = el => isPage(el) ? win.scrollY ?? el.scrollTop : el.scrollTop;
    function move(el, y) {
      const x = positions.get(el).x;
      if (isPage(el)) win.scrollTo({top:y, left:x, behavior:"instant"});
      else if (el.scrollTo) el.scrollTo({top:y, left:x, behavior:"instant"});
      else el.scrollTop = y;
    }
    let expected = null, notified, idleSince = started, previousTop = -1, matched = false, identified = false;
    let previousHead = null;
    const headOnly = watch?.headOnly === true;
    const unknown = "La collection personnelle n’a pas pu être confirmée.";
    try {
      while (true) {
        if (signal?.aborted || watch?.taken?.()) return denied("Import annulé.");
        if (!same() || (watch && watch.url !== url)) return denied("La page a changé pendant l’import.");
        if (blocked(doc, watch)) return denied(watch ? "MakerWorld demande une vérification ou une connexion." :
          "MakerWorld demande une vérification. Termine-la avant de relancer l’import.");
        if (watch && !X.isOwnCollection(doc, url)) {
          if (identified || X.ownCollectionURL(doc, url) || Date.now() >= Math.min(deadline,started+16000)) return denied(unknown);
          await pause(350);
          continue;
        }
        identified = true;
        if (Date.now() >= deadline) return finish("Délai atteint. La collection peut être incomplète.");
        const total = count(doc, url);
        if (total !== null && expected !== null && total !== expected && expected > 0)
          return denied("Le nombre de modèles a changé. Relance l’import sur la collection voulue.");
        if (total !== null) expected = total;

        const before = found.size;
        const items = X.collection(doc, win.location.href);
        // The account menu can render well before the first page of cards.
        if (watch && !found.size && !items.length && Date.now() - started < 18000) {
          // A cold page renders a temporary "Models (0)" before the list.
          // Wait for the response, not just a pair of placeholder frames.
          previousHead = null;
          idleSince = Date.now();
          await pause(450);
          continue;
        }
        const links = [...(content(doc)?.querySelectorAll('a[href*="/models/"]') || [])];
        const ids = new Set(items.map(item => modelId(item?.url)));
        const valid = new Set();
        const cards = links.filter(a => {
          const id = a.getAttribute("href").match(/\/models\/([1-9]\d*)(?:[-/?#]|$)/i)?.[1];
          if (!id || !ids.has(id) || a.closest(outside + ",nav,header") || !shown(a)) return false;
          valid.add(id);
          return true;
        });
        // A head check compares two independent sets of rendered cards. A
        // cumulative union could reach 20 just because the page rearranged.
        if (headOnly) found.clear();
        for (const item of items) {
          const id = modelId(item?.url);
          if (!id || (links.length && !valid.has(id))) continue;
          const prior = found.get(id);
          if (!prior) found.set(id, {...item});
          else if (!prior.image && item.image) prior.image = item.image;
        }
        const key = found.size + "/" + expected;
        if (key !== notified) {
          progress?.(found.size, expected);
          notified = key;
        }
        if (signal?.aborted || watch?.taken?.() || !same()) continue;
        if (expected !== null && expected > 0 && found.size > expected)
          return denied("Le nombre de cartes dépasse le compteur de la collection. Vérifie la page avant de réessayer.");
        if (headOnly) {
          const atTop = Math.abs(win.scrollY || 0) <= 1 && Math.abs(top(viewport(doc,win,cards)) || 0) <= 1;
          const ready = atTop && Number.isSafeInteger(total) && found.size >= Math.min(20,total) &&
            found.size <= total && (total > 0 || Date.now() - started >= 1800);
          const snapshot = ready ? total + ":" + [...found.keys()].join(",") : null;
          if (snapshot && snapshot === previousHead) {
            if (found.size === total) return finish();
            let reason="";
            if (win.fetch && new URL(url).origin==="https://makerworld.com") {
              const current=()=>same()&&!watch.taken?.()&&!blocked(doc,watch)&&X.isOwnCollection(doc,url)&&
                count(doc,url)===total&&Date.now()<deadline;
              try {
                const items=await personalList(win,signal,found,total,current);
                if(current())return {items,complete:true,reason:"",source:"service"};
                return denied(unknown);
              }catch(e) {
                if(!current())return denied(unknown);
                reason=/^(Profil MakerWorld|Liste MakerWorld|Compte MakerWorld|Carte MakerWorld|Format de liste MakerWorld|Les nouveautés|La liste et|Compteur MakerWorld)/.test(e.message)?
                  e.message.slice(0,100):"Service MakerWorld indisponible.";
                if(/\((401|403|429)\)/.test(reason))return finish(reason);
              }
            }
            return {items:[...found.values()],complete:false,head:true,expected:total,reason};
          }
          previousHead = snapshot;
          if (before !== found.size) idleSince = Date.now();
          if (Date.now() - idleSince >= 16000) return finish(!found.size ? "Aucun modèle chargé sur cette page." :
            total === null ? "Le nombre total de modèles n’est pas indiqué. Seules les cartes chargées sont disponibles." :
            "Le début de la collection n’a pas pu être confirmé. Nouvelle tentative au prochain passage.");
          await pause(450);
          continue;
        }
        // Confirm on a second rendering, including an initially empty tab.
        if (expected === found.size && (expected > 0 || Date.now() - started >= 1800)) {
          if (matched) return finish();
          matched = true;
          await pause(280);
          continue;
        }
        matched = false;
        const el = viewport(doc, win, cards);
        const height = isPage(el) ? win.innerHeight || el.clientHeight : el.clientHeight;
        const current = top(el) || 0;
        const end = Math.max(0, el.scrollHeight - height);
        const initial = !positions.has(el);
        if (initial) positions.set(el, {x:isPage(el) ? win.scrollX || 0 : el.scrollLeft || 0, y:current});
        if (initial || before !== found.size || current !== previousTop) idleSince = Date.now();
        previousTop = current;
        const idle = Date.now() - idleSince;
        if (idle >= (watch ? 16000 : IDLE)) {
          return finish(!found.size ? "Aucun modèle chargé sur cette page." : expected === null
            ? "Le nombre total de modèles n’est pas indiqué. Seules les cartes chargées sont disponibles."
            : found.size+" cartes lues sur "+expected+". Nouvelle tentative au prochain passage.");
        }
        let step = Math.max(1, Math.floor(height * .8));
        if (watch && cards.length) {
          // Hidden tabs can have one timer tick per second. Advance to the
          // last rendered row, never past unmounted rows of a virtual list.
          const edge = isPage(el) ? 0 : el.getBoundingClientRect?.().top;
          const last = cards.at(-1).getBoundingClientRect?.().bottom;
          if (Number.isFinite(last - edge)) step = Math.max(step, Math.floor(last - edge - height * .25));
        }
        const next = initial && current > 1 ? 0 : Math.min(end, current + step);
        const moving = Math.abs(next - current) > 1;
        if (moving) move(el, next);
        // A hidden Chromium document can defer scroll notifications until its
        // next paint. Notify the infinite list at its real scroll position.
        // Never synthesize a click or scroll an ordinary user tab.
        if (watch && !signal?.aborted && same() && doc.visibilityState==="hidden" &&
            (moving || idle>=2000 && idle%3000<1000)) {
          const target = isPage(el) ? doc : el;
          if (target.dispatchEvent && win.Event) target.dispatchEvent(new win.Event("scroll",{bubbles:true}));
        }
        await pause(moving ? 280 : 450);
      }
    } catch {
      return denied("Lecture de la collection interrompue. Vérifie la page puis réessaie.");
    } finally {
      // Do not move the next page if MakerWorld has already navigated away.
      if (!watch && same()) for (const [el, pos] of [...positions].reverse()) {
        try { if (top(el) !== pos.y) move(el, pos.y); } catch { /* Detached virtual list. */ }
      }
    }
  }
  globalThis.StrateScroll = Object.freeze({collect, count});
})();
