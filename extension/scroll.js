// Invoked by the manual collection action only. No listener or polling on load.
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

  function blocked(doc) {
    const challenge = /^(?:just a moment|un instant|attention required|security verification|vérification de sécurité|verify (?:that )?you are human|vérifiez que vous êtes humain|captcha|access denied|accès refusé)/i;
    if (challenge.test(doc.title?.trim())) return true;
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

  async function collect(doc, win, signal, progress) {
    const X = globalThis.StrateExtract, url = win.location.href;
    const denied = reason => ({items:[], complete:false, reason});
    if (!X?.isCollection(url)) return denied("Ouvre une collection MakerWorld.");
    const found = new Map(), started = Date.now(), positions = new Map();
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
    let expected = null, notified, idleSince = started, previousTop = -1, matched = false;
    try {
      while (true) {
        if (signal?.aborted) return denied("Import annulé.");
        if (!same()) return denied("La page a changé pendant l’import.");
        if (blocked(doc)) return denied("MakerWorld demande une vérification. Termine-la avant de relancer l’import.");
        if (Date.now() - started >= LIMIT) return finish("Délai atteint. La collection peut être incomplète.");
        const total = count(doc, url);
        if (total !== null && expected !== null && total !== expected && expected > 0)
          return denied("Le nombre de modèles a changé. Relance l’import sur la collection voulue.");
        if (total !== null) expected = total;

        const before = found.size;
        const items = X.collection(doc, win.location.href);
        const links = [...(content(doc)?.querySelectorAll('a[href*="/models/"]') || [])];
        const ids = new Set(items.map(item => modelId(item?.url)));
        const valid = new Set();
        const cards = links.filter(a => {
          const id = a.getAttribute("href").match(/\/models\/([1-9]\d*)(?:[-/?#]|$)/i)?.[1];
          if (!id || !ids.has(id) || a.closest(outside + ",nav,header") || !shown(a)) return false;
          valid.add(id);
          return true;
        });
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
        if (signal?.aborted || !same()) continue;
        if (expected !== null && expected > 0 && found.size > expected)
          return denied("Le nombre de cartes dépasse le compteur de la collection. Vérifie la page avant de réessayer.");
        // Confirm on a second rendering, including an initially empty tab.
        if (expected === found.size && (expected > 0 || Date.now() - started >= 1800)) {
          if (matched) return finish();
          matched = true;
          await wait(win, 280, signal);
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
        if (Date.now() - idleSince >= IDLE) {
          return finish(!found.size ? "Aucun modèle chargé sur cette page." : expected === null
            ? "Le nombre total de modèles n’est pas indiqué. Seules les cartes chargées sont disponibles."
            : "Le chargement s’est arrêté avant la fin de la collection.");
        }
        const next = initial && current > 1 ? 0 : Math.min(end, current + Math.max(1, Math.floor(height * .8)));
        const moving = Math.abs(next - current) > 1;
        if (moving) move(el, next);
        await wait(win, Math.min(moving ? 280 : 450, Math.max(0, LIMIT - (Date.now() - started))), signal);
      }
    } catch {
      return denied("Lecture de la collection interrompue. Vérifie la page puis réessaie.");
    } finally {
      // Do not move the next page if MakerWorld has already navigated away.
      if (same()) for (const [el, pos] of [...positions].reverse()) {
        try { if (top(el) !== pos.y) move(el, pos.y); } catch { /* Detached virtual list. */ }
      }
    }
  }
  globalThis.StrateScroll = Object.freeze({collect});
})();
