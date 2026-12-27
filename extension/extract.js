// Content script MakerWorld. Read only the rendered model, never app state or account data.
(() => {
  "use strict";
  const clean = (s, max = 240) => String(s || "").replace(/\s+/g, " ").trim().slice(0, max);
  const attr = (el, key) => el?.getAttribute(key) || "";
  const text = (el, max) => clean(el?.innerText || el?.textContent, max);
  const omit = 'nav, footer, [hidden], [aria-hidden=true], [inert], [role=dialog], [class*="recommend" i], [class*="related" i], [class*="suggest" i], [class*="comment" i], [data-testid*="recommend" i], [data-testid*="related" i]';
  const visible = el => !el.closest(omit) && el.style?.display !== "none" && el.style?.visibility !== "hidden"
    && (!el.checkVisibility || el.checkVisibility({ visibilityProperty: true, opacityProperty: true }));
  const all = (root, selector) => [...(root?.querySelectorAll(selector) || [])].filter(visible);
  const first = (root, selector) => all(root, selector)[0];
  const main = doc => first(doc, 'main, [role=main]') || doc.body;
  const locale = /^\/[a-z]{2}(?:-[a-z]{2,4})?\//i;
  function site(value, base) {
    try {
      const u = new URL(value, base);
      return u.protocol === "https:" && /^(?:www\.)?makerworld\.com$/i.test(u.hostname)
        && !u.username && !u.password && !u.port ? u : null;
    } catch { return null; }
  }
  function isCollection(url) {
    const u = site(url);
    if (!u) return false;
    const path = u.pathname.replace(locale, "/");
    return /^\/(?:@[^/]+\/)?collections\/[1-9]\d*(?:-[^/]+)?\/?$/i.test(path)
      || /^\/@[^/]+\/collections\/models\/?$/i.test(path);
  }
  const ownerOf = u => u?.pathname.replace(locale, "/").match(/^\/(@[A-Za-z0-9._-]+)\/collections(?:\/models)?\/?$/i)?.[1];
  function ownCollectionURL(doc, url) {
    if (!site(url)) return "";
    const links = [...doc.querySelectorAll('a[title="Collections" i][href]')]
      .filter(el => el.closest('header, nav, [role=navigation], [class*="sidebar" i], [class*="account" i], [class*="side-bar" i], [class*="side-menu" i]') &&
        !el.closest('article,[role=tablist],[class*="profile-tabs" i],[class*="profile-header" i],[class*="user-home" i]'))
      .map(el => site(attr(el, "href"), url)).filter(ownerOf);
    if (!links.length || new Set(links.map(ownerOf)).size !== 1) return "";
    return "https://makerworld.com" + (links[0].pathname.match(locale)?.[0] || "/") + ownerOf(links[0]) + "/collections/models";
  }
  function isOwnCollection(doc, url) {
    const owner = isCollection(url) && ownerOf(site(url));
    return !!owner && owner === ownerOf(site(ownCollectionURL(doc, url)));
  }
  function design(value, base) {
    const u = site(value, base);
    if (!u) return null;
    const match = u.pathname.replace(locale, "/").match(/^\/models\/([1-9]\d*)(?:-[^/]+)?\/?$/i);
    if (!match) return null;
    const profile = u.hash.match(/^#profileId-(\d+)$/i)?.[1] ||
      u.searchParams.get("profileId")?.match(/^[1-9]\d*$/)?.[0] || "";
    const path = u.pathname.replace(/\/$/, "");
    return { id: match[1], profile, url: "https://makerworld.com" + path + (profile ? "#profileId-" + profile : "") };
  }
  function photo(value, base) {
    try {
      const u = new URL(value || "", base);
      if (!value || u.protocol !== "https:" || u.username || u.password || u.port ||
          !/(^|\.)(makerworld\.com|bblmw\.com|bambulab\.com)$/i.test(u.hostname) ||
          /\/(?:avatar|userpic|logo)\b/i.test(u.pathname)) return;
      return u.origin + u.pathname;
    } catch { /* Missing or malformed cover. */ }
  }
  function picture(root, base) {
    for (const img of all(root, 'img')) {
      const src = photo(attr(img, "data-src") || img.currentSrc || attr(img, "src"), base);
      if (src) return src;
    }
  }
  const compact = obj => Object.fromEntries(Object.entries(obj).filter(([,v]) => v != null && v !== ""));
  function collection(doc, url) {
    if (!isCollection(url)) return [];
    const output = new Map();
    const cardSelector = 'article, [role=listitem], [data-model-id], [data-design-id], [class*="model-card" i], [class*="design-card" i], [class*="modelcard" i], [class*="designcard" i], [data-testid*="card" i]';
    for (const link of all(main(doc), 'a[href*="/models/"]')) {
      const info = design(attr(link, "href"), url);
      if (!info) continue;
      const section = link.closest('section, [role=region]');
      if (section && /^(?:recommend|related|similar|suggest|recommand|modèles similaires|vous aimerez)/i.test(text(first(section, 'h2,h3,[role=heading]')))) continue;
      const card = link.closest(cardSelector) || link;
      const img = first(card, "img");
      if (card === link && !img && !attr(link, "title") && !first(link, 'h2,h3,[class*="title" i]')) continue;
      const heading = first(card, 'h2,h3,[class*="title" i],[data-testid*="title" i]');
      const prev = output.get(info.id);
      const title = clean(attr(link, "title")) || text(heading) || prev?.title || clean(attr(link, "aria-label") || attr(img, "alt")) || text(link, 140);
      if (!title || /^(?:image|cover|model|open|preview|[0-9., ]+)$/i.test(title)) continue;
      output.set(info.id, compact({ url: prev?.url || info.url, title, image: prev?.image || picture(card, url) }));
    }
    return [...output.values()];
  }

  const number = s => Number(s.replace(",", "."));
  const mass = /(\d+(?:[.,]\d+)?)\s*(kg|g|grammes?|grams?)\b/gi;
  const span = /(?<![\d.,])(\d+(?:[.,]\d+)?)\s*(jours?|days?|[jd]|heures?|hours?|hrs?|h|minutes?|mins?|m|secondes?|seconds?|secs?|s)(?![a-z'’])/gi;
  const filament = /\b(?:PLA|PETG|ABS|ASA|TPU|PVA|HIPS|PPS|PPA|PC|PA(?:6|12)?|PET|BVOH)(?:[- ](?:CF|GF|HT|HF|LW|Basic|Matte|Silk|Tough|Pro))?\b/i;
  const weights = s => [...s.matchAll(mass)].map(m => Math.round(number(m[1]) * (m[2].toLowerCase() === "kg" ? 100000 : 100)) / 100);
  function durations(s) {
    s = s.replace(/(\d)\s*h\s*(\d{2})(?=\s*(?:$|[·|]))/gi, "$1h$2min");
    const values = [];
    let end = 0, last = 0;
    for (const match of s.matchAll(span)) {
      const factor = { j:86400, d:86400, h:3600, m:60, s:1 }[match[2][0].toLowerCase()];
      const amount = number(match[1]) * factor;
      if (factor < last && !s.slice(end, match.index).trim()) values[values.length - 1] += amount;
      else values.push(amount);
      end = match.index + match[0].length;
      last = factor;
    }
    return values.map(Math.round).filter(n => n > 0);
  }
  const unique = values => values.length && new Set(values).size === 1 ? values[0] : undefined;
  const cardPattern = 'div[aria-haspopup=true] > div.bordered.selected,[data-profile-id],[data-instance-id],[id^="profileId-"],[class*="profile-card" i],[class*="profileCard" i],[class*="profile-item" i],[class*="profileItem" i],[data-testid="print-profile"]';
  const isSelected = el => el.matches('[aria-current=true],[aria-selected=true],[aria-checked=true],[data-active=true],[data-selected=true],[data-state=active],.Mui-selected,.active,.selected');
  function profileId(el, info) {
    const value = attr(el, "data-profile-id") || attr(el, "data-instance-id") || attr(el, "id").replace(/^profileId-/, "");
    if (/^\d+$/.test(value)) return value;
    const link = el.matches('a[href]') ? el : first(el, 'a[href*="profileId"]');
    const page = link && design(attr(link, "href"), info.url);
    return page?.id === info.id ? page.profile : "";
  }
  function profileCard(root, info) {
    const cards = all(root, cardPattern);
    const active = cards.filter(el => el.matches(".bordered.selected"));
    if (active.length && active.every(el => text(el) === text(active[0]))) {
      const current = profileId(active[0], info);
      if (!current || !info.profile || current === info.profile) return active[0];
    }
    if (info.profile) {
      const match = cards.find(el => profileId(el, info) === info.profile);
      if (match) return match;
      const link = all(root, 'a[href*="profileId"]').find(el => profileId(el, info) === info.profile);
      if (link) return link.closest(cardPattern) || link;
    }
    const selected = cards.filter(isSelected);
    if (selected.length && new Set(selected.map(el => text(el))).size === 1 &&
      (!info.profile || !profileId(selected[0], info))) return selected[0];
    const label = all(root, 'h2,h3,h4,[role=heading]').some(el =>
      /^(?:print profiles?|profils? d[’']impression)\s*\(?1\)?$/i.test(text(el)));
    if (label && cards.length === 1 && (!info.profile || !profileId(cards[0], info))) return cards[0];
  }
  function details(card) {
    if (!card) return {};
    const title = first(card, '[data-profile-name], [class*="title" i], h2,h3,h4,[role=heading]');
    const profile = clean(attr(card, "data-profile-name") || attr(title, "data-profile-name") ||
      attr(first(card, "img[alt]"), "alt") || text(title), 160);
    const summary = text(card, 1800);
    const value = profile && summary.startsWith(profile) ? summary.slice(profile.length) : summary;
    const individual = /(?<!\d )\b(?:plate|plateau)\s*#?\s*\d+/i.test(value);
    const total = all(card,'[class*="total" i], [data-testid*="total" i], [data-total], [aria-label*="total" i]')
      .filter(el => !/\b(?:plate|plateau)\s*#?\s*\d+/i.test(text(el)));
    const totals = total.map(el => text(el));
    const totalsByLabel = [...value.matchAll(/\btotal(?:e)?\b\s*[:·]?\s*([^|;]{1,60})/gi)].map(m => m[1].split(/\b(?:plate|plateau)\s*#?\s*\d+/i)[0]);
    const read = parse => {
      const explicit = unique(totals.flatMap(parse)) || unique(totalsByLabel.flatMap(parse));
      if (explicit) return explicit;
      if (individual) return;
      const values = parse(value);
      if (values.length === 1) return values[0];
    };
    const grams = read(weights), seconds = read(durations);
    const rows = all(card, '[data-filament], [data-material], [class*="filament-row" i], [class*="filamentItem" i], [role=row], tr');
    const parts = [];
    for (const row of rows) {
      const label = text(row);
      const material = clean(attr(row, "data-material") || label.match(filament)?.[0], 40);
      const color = clean(attr(row, "data-color") || attr(first(row, "[data-color]"), "data-color") || label.match(/#[0-9a-f]{6}\b/i)?.[0], 40);
      const amounts = weights(label);
      if (material && color && amounts.length === 1 && amounts[0] > 0) parts.push({ material, color, grams: amounts[0] });
    }
    const validParts = grams && parts.length && Math.abs(grams - parts.reduce((n, p) => n + p.grams, 0)) <= 0.02;
    const materials = value.match(new RegExp(filament.source, "ig")) || [];
    return compact({ profile, grams: grams > 0 ? grams : undefined, seconds,
      parts: validParts ? parts : undefined, material: unique(materials) });
  }
  // MakerWorld mounts the visible profile tooltip in a portal outside the profile list.
  // Only keep the last matching estimate in the document's isolated world.
  const cached = new WeakMap(), tooltipOwners = new WeakMap();
  const profileSelector = 'div[aria-haspopup=true] > div.bordered.selected';
  const headingSelector = 'div.design-detail-header .title-for-share[aria-label]';
  function colorHex(block) {
    // The block's background is the filament. Text and separator colors only ensure contrast.
    const style = attr(block, "style");
    const bg = style.match(/(?:^|;)\s*background(?:-color)?\s*:\s*([^;]+)/i)?.[1]?.trim() || "";
    const hex = bg.match(/^#[a-f0-9]{6}\b/i);
    if (hex) return hex[0].toUpperCase();
    const rgb = bg.match(/^rgb\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*\)/i);
    if (rgb && rgb.slice(1).every(v => +v <= 255))
      return "#" + rgb.slice(1).map(v => (+v).toString(16).padStart(2, "0")).join("").toUpperCase();
  }
  function tooltipDetails(tip, detail) {
    const summary = text(detail, 480);
    if (/\b(?:plateau|plate)\s*#?\s*\d+/i.test(summary.replace(/\b\d+\s*(?:plateaux?|plates?)\b/gi, ""))) return;
    const totals = weights(summary), times = durations(summary);
    if (totals.length !== 1 || !(totals[0] > 0)) return;
    const data = { grams: totals[0] };
    const plates = Number(summary.match(/\b(\d+)\s*(?:plateaux?|plates?)\b/i)?.[1]);
    if (Number.isSafeInteger(plates) && plates > 0) data.plates = plates;
    const machine = /^(?:A1(?: mini)?|A2L|X1(?: Carbon|E)?|X2D|P1P|P1S|P2S|P3C|H2D(?: Pro)?|H2S|H2C|H3C)$/i;
    const machines = (tip.innerText || "").trim().split(/\r?\n/).slice(1,6)
      .map(row => row.split(/[,，]/).map(s => s.trim()))
      .filter(list => list.length >= 1 && list.every(name => machine.test(name)));
    if (machines.length === 1) data.x2d = machines[0].some(name => /^X2D$/i.test(name));
    if (times.length === 1) data.seconds = times[0];
    const blocks = all(tip, ".filaments-block");
    const materials = blocks.map(el => text(first(el,".material-text"), 48));
    const colors = blocks.map(colorHex);
    const amounts = blocks.map(el => weights(text(first(el,".weight-text"), 40)));
    if (unique(materials)) data.material = materials[0];
    if (blocks.length && amounts.every(values => values.length === 1 && values[0] > 0)) {
      const sum = Math.round(amounts.reduce((n, values) => n + values[0], 0) * 100) / 100;
      const kg = summary.match(/\b\d+(?:[.,](\d+))?\s*kg\b/i);
      if (kg) {
        const precision = 10 ** (kg[1]?.length || 0);
        if (Math.round(sum * precision / 1000) === Math.round(data.grams * precision / 1000)) data.grams = sum;
      }
      if (materials.every(Boolean) && colors.every(Boolean) && Math.abs(sum - data.grams) <= 0.02)
        data.parts = materials.map((material, i) => ({ material, color:colors[i], grams:amounts[i][0] }));
    }
    return data;
  }
  function context(doc, href) {
    const info = design(href);
    if (!info) return;
    const title = clean(attr(first(doc, headingSelector), "aria-label"), 1000);
    const cards = all(doc, profileSelector);
    const name = el => clean(attr(first(el, "img[alt]"), "alt"), 1000);
    const profile = name(cards[0]);
    if (!profile || !title || cards.some(el => name(el) !== profile)) return;
    const id = profileId(cards[0], info);
    if (id && info.profile && id !== info.profile) return;
    return { profile, title, key:JSON.stringify([href, info.url, title, profile, id]) };
  }
  function rememberTooltip(doc, href) {
    const previous = cached.get(doc);
    if (!previous && !doc.querySelector('[role=tooltip] .profile_detail')) return;
    const current = context(doc, href);
    if (previous?.key !== current?.key) cached.delete(doc);
    if (!current) return;
    const matches = [];
    for (const detail of all(doc, '[role=tooltip] .profile_detail')) {
      const tip = detail.closest('[role=tooltip]');
      if (!visible(tip) || tip.style?.opacity === "0") continue;
      const name = clean((tip.innerText || "").trim().split(/\r?\n/)[0], 1000);
      if (name !== current.profile) continue;
      const owner = tooltipOwners.get(tip);
      if (owner && owner.key !== current.key && owner.profile === current.profile) continue;
      tooltipOwners.set(tip, current);
      const data = tooltipDetails(tip, detail);
      if (data) matches.push({ values:data, hasFilaments:!!first(tip, ".filaments-block .weight-text") });
    }
    if (matches.length === 1) {
      cached.set(doc, { ...current, values:matches[0].values });
      return matches[0];
    }
    if (matches.length > 1) cached.delete(doc);
  }
  // Background reads require a live, matching tooltip, never an old estimate.
  function profileView(doc, href) {
    const info = design(href), current = context(doc, href);
    if (!info || !current) return;
    const card = first(doc, profileSelector);
    const id = profileId(card, info);
    const canonical = attr(doc.querySelector('link[rel=canonical]'), "href") ||
      attr(doc.querySelector('meta[property="og:url"]'), "content");
    if (canonical && design(canonical, href)?.id !== info.id) return;
    const tip = rememberTooltip(doc, href);
    return { card, profile:current.profile, title:current.title, id:info.id,
      profileId:id || info.profile, key:current.key, tip };
  }
  function observeProfile(doc, win) {
    let frame, afterFade;
    const capture = () => {
      frame = 0;
      rememberTooltip(doc, win.location.href);
      if (!afterFade && !cached.has(doc) && doc.querySelector('[role=tooltip] .profile_detail')) {
        afterFade = setTimeout(() => {
          afterFade = 0;
          rememberTooltip(doc, win.location.href);
        }, 240);
      }
    };
    function schedule() {
      if (!frame && (cached.has(doc) || doc.querySelector('[role=tooltip] .profile_detail')))
        frame = win.requestAnimationFrame(capture);
    }
    const observer = new MutationObserver(changes => {
      if (changes.some(change => change.attributeName !== "style" ||
          change.target.closest('[role=tooltip]') || change.target.querySelector('[role=tooltip]'))) schedule();
    });
    observer.observe(doc.documentElement, {
      subtree:true, childList:true, characterData:true, attributes:true,
      attributeFilter:["alt", "aria-label", "aria-hidden", "class", "style", "role"]
    });
    win.addEventListener("pagehide", () => cached.delete(doc));
    win.addEventListener("hashchange", schedule);
    win.addEventListener("popstate", schedule);
    schedule();
  }
  function licenseName(root) {
    const link = first(root, 'a[href*="creativecommons.org/licenses/"],a[href*="creativecommons.org/publicdomain/"],[data-license],[data-testid="license"]');
    if (link) {
      const label = clean(attr(link, "data-license") || text(link), 140);
      if (label) return label;
    }
    const label = all(root, 'h2,h3,h4,h5,p,span,strong,dt').find(el => /^(?:Licence|License)\s*:?$/i.test(text(el)));
    const value = (text(label?.parentElement, 200).replace(/^Licen[sc]e\s*:?\s*/i, "") ||
      text(label?.nextElementSibling || label?.parentElement?.nextElementSibling, 170)).split(/\s+(?:You (?:shall|may)|This (?:model|license)|Vous (?:devez|pouvez))/i)[0]
      .replace(/^This user content is licensed under (?:an? )?/i,"").replace(/\.?\s*(?:more|en savoir plus)$/i,"").trim();
    if (/standard|creative commons|CC[ -](?:BY|0)|digital file|fichier numérique|public domain|domaine public/i.test(value)) return value;
  }
  function model(doc, url) {
    rememberTooltip(doc, url);
    const info = design(url);
    if (!info) return null;
    const meta = key => attr(doc.querySelector('meta[property="og:' + key + '"]'), "content");
    const canonical = attr(doc.querySelector('link[rel=canonical]'), "href") || meta("url");
    if (canonical && design(canonical, url)?.id !== info.id) return null;
    const root = main(doc);
    const header = first(doc, headingSelector);
    const title = clean(attr(header, "aria-label")) || text(first(root, '[data-testid="model-title"],[class*="model-title" i],[class*="design-title" i]')) ||
      clean(meta("title")).replace(/\s*(?:-|–|\|)\s*(?:free 3d print model|modèle 3d gratuit|makerworld).*$/i, "").trim() ||
      text(first(root, "h1"));
    if (!title || /^(?:makerworld|chargement|loading|not found|404)\b/i.test(title)) return null;
    const card = profileCard(root, info);
    const data = details(card);
    const estimate = cached.get(doc);
    if (estimate && title === clean(estimate.title) && data.profile === clean(estimate.profile, 160))
      Object.assign(data, estimate.values);
    const pid = info.profile || (card && profileId(card, info));
    if (pid && !info.profile) info.url += "#profileId-" + pid;
    if (pid && !data.profile) data.profile = "Profil " + pid;
    const image = photo(meta("image"), url) || picture(first(root, '[class*="gallery" i],[class*="carousel" i],[data-testid="model-cover"]'), url);
    return compact({ url: info.url, title, image, license: licenseName(root), ...data });
  }
  function saved(doc, url) {
    if (!design(url)) return null;
    const result = new Set();
    for (const button of all(main(doc), 'button,[role=button],[data-collected],[data-saved]')) {
      if (button.closest('article a[href*="/models/"], [class*="model-card" i], [class*="design-card" i]')) continue;
      const label = clean(attr(button, "aria-label") || attr(button, "title") || text(button), 90);
      const state = attr(button, "data-collected") || attr(button, "data-saved");
      if (state === "true" || state === "false") result.add(state === "true");
      else if (/collect|enregistr|saved?|favori|bookmark/i.test(label)) {
        const pressed = attr(button, "aria-pressed") || attr(button, "aria-checked");
        if (pressed === "true" || pressed === "false") result.add(pressed === "true");
        else if (/^(?:retirer de (?:ma |la |mes )?collections?|remove from (?:my )?collections?|collected|enregistré|saved|ajouté (?:à|aux) (?:la )?collections?)(?:\s+\d+)?$/i.test(label)) result.add(true);
        else if (/^(?:ajouter à (?:ma |la |une )?collection|add to (?:my )?collection|save to collection)$/i.test(label)) result.add(false);
      }
    }
    return result.size === 1 ? [...result][0] : null;
  }

  globalThis.StrateExtract = Object.freeze({ model, collection, isCollection, isOwnCollection, ownCollectionURL, saved, observeProfile, profileView, design });
})();
