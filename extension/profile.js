// Called only for a dedicated model tab, after a collection import was requested.
(() => {
  "use strict";
  const X = globalThis.StrateExtract;
  const limit = 16000;
  const blocked = "MakerWorld demande une vérification ou une connexion.";
  const aborted = "Lecture interrompue.";
  const unavailable = "Aucun profil d’impression sélectionné et lisible.";
  const mismatch = "Le profil affiché ne correspond pas au profil demandé.";
  const noWeight = "MakerWorld n’a pas affiché le poids de ce profil.";
  const modelMismatch = "La page ouverte ne correspond pas au modèle demandé.";
  const clean = s => (s || "").trim().replace(/\s+/g," ");
  const visible = el => !el.closest('[hidden],[aria-hidden=true],[inert]') &&
    (!el.checkVisibility || el.checkVisibility({ visibilityProperty:true, opacityProperty:true }));
  const shown = (doc, css) => [...doc.querySelectorAll(css)].filter(visible);
  function gated(doc, href) {
    if (/\/(?:login|sign-in|signin|captcha|challenge|auth)(?:\/|$)/i.test(new URL(href).pathname)) return true;
    const warning = /^(?:just a moment|un instant|vérification de sécurité|vérifiez que vous êtes humain|verify (?:that )?you are human|checking your browser|access denied|attention required!?\s*\|\s*cloudflare|too many requests|security verification|captcha|accès refusé)(?:[.!…\s]|$)/i;
    if (warning.test(clean(doc.title)) || shown(doc, "h1, [role=alert]").some(el => warning.test(clean(el.innerText)))) return true;
    const checks = '#challenge-form, #cf-challenge-running, #challenge-stage, iframe[src*="challenges.cloudflare.com"], iframe[title*="captcha" i], [role=dialog] [data-sitekey], [role=dialog][aria-label*="captcha" i]';
    if (shown(doc, checks).some(el => !el.closest('.grecaptcha-badge'))) return true;
    const auth = /^(?:sign in|log in|connexion|se connecter|connectez-vous|login required|please log in|verification required|vérification requise|captcha)\b/i;
    return shown(doc, '[role=dialog],dialog[open],[aria-modal=true]').some(el =>
      auth.test(clean(el.getAttribute("aria-label"))) || auth.test(clean(el.innerText)));
  }
  function hover(win, card) {
    const rect = card.getBoundingClientRect();
    if (rect.top < 0 || rect.bottom > win.innerHeight) {
      card.scrollIntoView?.({ block:"center", inline:"nearest", behavior:"instant" });
    }
    const box = card.getBoundingClientRect();
    const options = { bubbles:true, cancelable:true, view:win, clientX:box.left + box.width/2, clientY:box.top + box.height/2 };
    // A standard bubbling mouseover reaches the tooltip handler on the parent.
    card.dispatchEvent(new win.MouseEvent("mouseover", options));
    if (card.isConnected) card.dispatchEvent(new win.MouseEvent("mouseenter", { ...options, bubbles:false }));
  }
  function read(doc, win, source, signal) {
    const target = X.design(source?.url);
    if (!target) return Promise.resolve({reason:modelMismatch});
    if (signal?.aborted) return Promise.resolve({reason:aborted});
    return new Promise(resolve => {
      const start = Date.now();
      let done = false, observer, timer, watchdog, hovered = 0, clicked = false;
      let active = "", stableSince = 0, estimate = "", estimateSince = 0;
      let reason = unavailable;
      function finish(result) {
        if (done) return;
        done = true;
        clearTimeout(timer);
        clearTimeout(watchdog);
        observer?.disconnect();
        signal?.removeEventListener("abort", cancel);
        win.removeEventListener("hashchange", updated);
        win.removeEventListener("popstate", updated);
        win.removeEventListener("pagehide", cancel);
        resolve(result);
      }
      const cancel = () => finish({ reason:aborted });
      function updated() {
        if (!done && !timer) timer = setTimeout(inspect, 100);
      }
      function inspect() {
        timer = 0;
        if (done) return;
        if (signal?.aborted) return cancel();
        try {
          const now = Date.now(), elapsed = now - start;
          if (elapsed >= limit) return finish({reason});
          const href = win.location.href;
          if (gated(doc, href)) return finish({ reason:blocked, blocked:true });
          const page = X.design(href);
          if (!page || page.id !== target.id) return finish({reason:modelMismatch});
          const view = X.profileView(doc, href);
          if (target.profile && ((page.profile && target.profile !== page.profile) ||
              (view && view.profileId !== target.profile))) {
            reason = mismatch;
            if (elapsed >= 2200) return finish({reason});
            return;
          }
          if (!view) {
            active = "";
            estimate = "";
            if (elapsed > 1800 && shown(doc, "h2,h3,h4,[role=heading]").some(el =>
              /^(?:print profiles?|profils? d[’']impression)\s*\(?0\)?$/i.test(clean(el.innerText))))
              return finish({reason:unavailable});
            return;
          }
          if (active !== view.key) {
            active = view.key;
            stableSince = now;
            estimate = "";
          }
          reason = noWeight;
          const card = view.card;
          if (!card.isConnected || !visible(card) || card.closest("a, button, form, [inert], [aria-disabled=true]")) return;
          if (view.tip?.values?.grams > 0) {
            const signature = JSON.stringify(view.tip.values);
            if (signature !== estimate) {
              estimate = signature;
              estimateSince = now;
            }
            // Let the filament list finish rendering. A verified summary remains useful
            // when MakerWorld shows no per-color breakdown for this profile.
            const settle = view.tip.hasFilaments && view.tip.values.parts ? 240 : 1300;
            if (now - estimateSince < settle) return;
            const item = X.model(doc, href);
            const actual = X.design(item?.url);
            if (!item || actual?.id !== target.id || item.profile !== view.profile.slice(0,160) ||
                item.title !== view.title.slice(0,240) || item.grams !== view.tip.values.grams ||
                (target.profile && actual.profile !== target.profile) ||
                (view.profileId && actual.profile !== view.profileId)) return;
            if (!item.image && source.image) {
              try {
                const cover = new URL(source.image);
                if (cover.protocol === "https:" && !cover.port && !cover.username && !cover.password &&
                    /(^|\.)(makerworld\.com|bblmw\.com|bambulab\.com)$/i.test(cover.hostname))
                  item.image = cover.origin + cover.pathname;
              } catch { /* Optional card image. */ }
            }
            return finish({item});
          }
          estimate = "";
          if (now - stableSince < 280) return;
          if (!hovered) {
            hovered = now;
            hover(win, card);
          } else if (!clicked && now - hovered >= 1400) {
            clicked = true;
            card.click();
          } else if (clicked && now - hovered >= 6100) {
            return finish({reason});
          }
        } catch {
          finish({reason:"Impossible de lire la fiche MakerWorld."});
        } finally {
          if (!done && !timer) timer = setTimeout(inspect, 225);
        }
      }
      watchdog = setTimeout(() => finish({reason}), limit);
      signal?.addEventListener("abort", cancel, {once:true});
      win.addEventListener("hashchange", updated);
      win.addEventListener("popstate", updated);
      win.addEventListener("pagehide", cancel, {once:true});
      observer = new win.MutationObserver(updated);
      observer.observe(doc.documentElement, {
        subtree:true, childList:true, characterData:true, attributes:true,
        attributeFilter:["class","aria-label","aria-hidden","alt","role","style"]
      });
      inspect();
    });
  }
  globalThis.StrateProfile = Object.freeze({ read });
})();
