// Pure queue transitions. The lease survives suspension of the MV3 worker.
(() => {
  "use strict";
  const origin = "https://strate.example.invalid";
  const maker = value => /^https:\/\/(?:www\.)?makerworld\.com\//i.test(String(value));
  const ownList = value => typeof value === "string" && /^https:\/\/makerworld\.com\/(?:[a-z]{2}(?:-[a-z]{2,4})?\/)?@[A-Za-z0-9._-]+\/collections\/models$/i.test(value);
  const initial = () => ({ auto: false, own: "", pending: [], last: null, blockedUntil: 0 });
  const clean = (s, n) => typeof s === "string" ? s.trim().slice(0, n) : "";
  const weight = n => Number.isFinite(n) && n > 0 && n < 1e6;
  function normalize(value) {
    if (!value || typeof value !== "object") return null;
    const url = clean(value.url, 1024);
    const match = url.match(/^https:\/\/makerworld\.com\/(?:[a-z]{2}(?:-[a-z]{2,4})?\/)?models\/([1-9]\d{0,17})(?:-[^\s/?#\\]+)?(?:#profileId-[1-9]\d{0,17})?$/i);
    const title = clean(value.title, 220);
    if (!match || !title) return null;
    const item = { url, title };
    if (value.batch === true) item.batch = true;
    if (weight(value.grams)) item.grams = value.grams;
    if (Number.isSafeInteger(value.plates) && value.plates >= 1 && value.plates <= 1000) item.plates = value.plates;
    if (typeof value.x2d === "boolean") item.x2d = value.x2d;
    if (Number.isSafeInteger(value.seconds) && value.seconds > 0 && value.seconds < 31536000) item.seconds = value.seconds;
    for (const [k, max] of [["material",48],["profile",160],["license",180]]) {
      const field = clean(value[k], max);
      if (field) item[k] = field;
    }
    if (Array.isArray(value.parts) && value.parts.length && value.parts.length <= 64 && item.grams) {
      const parts = value.parts.map(p => ({
        material:clean(p?.material,48), color:clean(p?.color,40), grams:p?.grams
      }));
      if (parts.every(p => p.material && p.color && weight(p.grams)) &&
          Math.abs(parts.reduce((sum,p) => sum + p.grams, 0) - item.grams) <= 0.02) item.parts = parts;
    }
    if (typeof value.image === "string" && value.image.length <= 2048) {
      try {
        const image = new URL(value.image);
        if (image.protocol === "https:" && !image.username && !image.password && !image.port &&
            /(^|\.)(makerworld\.com|bblmw\.com|bambulab\.com)$/i.test(image.hostname))
          item.image = image.origin + image.pathname;
      } catch { /* Optional cover. */ }
    }
    return { key: match[1], item };
  }
  function enqueue(state, values) {
    const pending = new Map(state.pending.map(row => [row.key, row]));
    const count = new Set();
    for (const value of values) {
      const entry = normalize(value);
      if (!entry) continue;
      const { key, item } = entry;
      count.add(key);
      const prior = pending.get(key)?.item;
      // Do not mix weights/time/parts between different print profiles.
      if (prior) {
        if (item.batch && !prior.batch && (prior.profile || prior.grams || prior.seconds || prior.material || prior.url.includes("#profileId-"))) continue;
        const sameProfile = prior.url === item.url && prior.profile === item.profile;
        const summary = !item.profile && !item.grams && !item.seconds;
        if (sameProfile || summary) entry.item = { ...prior, ...item, url: summary ? prior.url : item.url };
        else for (const k of ["image","license"]) if (!item[k] && prior[k]) item[k] = prior[k];
        if (item.grams && item.grams !== prior.grams && !item.parts) delete entry.item.parts;
        if (!item.batch && !summary) delete entry.item.batch;
        if (JSON.stringify(prior) === JSON.stringify(entry.item)) continue;
      }
      pending.set(key, { ...entry, rev: crypto.randomUUID() });
    }
    state.pending = [...pending.values()];
    return count.size;
  }
  function take(state, tabId, now) {
    if (state.lease?.expires > now || state.blockedUntil > now || !state.pending.length) return null;
    const batch = state.pending.slice(0, 60);
    const id = crypto.randomUUID();
    state.lease = { id, tabId, expires: now + 90000, revs: batch.map(e => e.rev) };
    return { id, items: batch.map(e => e.item) };
  }
  function ack(state, tabId, message, now) {
    const lease = state.lease;
    if (!lease || lease.id !== message.id || lease.tabId !== tabId) return false;
    delete state.lease;
    const valid = n => Number.isInteger(n) && n >= 0 && n <= lease.revs.length;
    if (message.ok === true && valid(message.added) && valid(message.updated)) {
      const sent = new Set(lease.revs);
      state.pending = state.pending.filter(e => !sent.has(e.rev));
      state.last = { added: message.added, updated: message.updated, at: now };
      state.blockedUntil = 0;
      state.error = "";
    } else {
      state.blockedUntil = now + 30000;
      state.error = "Strate n’a pas confirmé le transfert. Les modèles restent en attente.";
    }
    return true;
  }
  globalThis.StrateQueue = Object.freeze({ origin, maker, ownList, initial, normalize, enqueue, take, ack });
})();
