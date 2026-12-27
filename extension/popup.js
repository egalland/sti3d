"use strict";
const $ = id => document.getElementById(id);
const send = op => chrome.runtime.sendMessage(op);
const plural = n => n > 1 ? "s" : "";
let tabId, ownUrl, collection=false, working=false;
function progress(r) {
  $("batch").hidden=!r;
  const active=["collect","waiting","reading","paused"].includes(r?.phase);
  $("add").disabled=working||(active&&collection);
  if(!r)return;
  const {phase,count,expected,done,missing}=r;
  const scanning=phase==="collect";
  const n=scanning?count:done, total=scanning?expected:count;
  $("step").textContent=({collect:"Collecte des modèles",waiting:"Connexion à Strate",reading:"Lecture des profils",
    paused:"Import en pause",done:"Profils examinés",stopped:"Import arrêté"})[phase]||"Import";
  $("amount").textContent=total?n+" / "+total:String(n);
  $("progress").max=total||1;
  if(total&&phase!=="waiting")$("progress").value=n;
  else $("progress").removeAttribute("value");
  const hints={collect:"Laisse la collection ouverte le temps du défilement.",
    waiting:"Ouvre Strate avec ton compte et ferme tout formulaire en cours.",
    reading:"Un onglet lit les poids et durées en arrière-plan. Tu peux fermer ce panneau.",
    done:(done-missing)+" profil"+plural(done-missing)+" avec poids et durée. Strate calcule les coûts à réception."};
  $("runText").textContent=[r.message||hints[phase],r.notice].filter(Boolean).join(" ");
  $("stop").hidden=!active;
  $("pause").hidden=phase!=="reading";
  $("resume").hidden=phase!=="paused"&&!(phase==="done"&&missing);
  $("resume").textContent=phase==="done"?"Réessayer les profils incomplets":"Reprendre";
  $("issues").hidden=!missing;
  $("issueTitle").textContent=missing+" profil"+plural(missing)+" à vérifier";
  $("missing").replaceChildren(...(r.issues||[]).map(issue=>{
    const li=document.createElement("li");li.textContent=issue.title+" · "+issue.reason;return li;
  }));
}
function describe(item) {
  const details = [];
  if (item?.grams) details.push(item.grams.toLocaleString("fr-FR") + " g");
  if (item?.material) details.push(item.material);
  if (item?.plates) details.push(item.plates + (item.plates === 1 ? " plateau" : " plateaux"));
  if (typeof item?.x2d === "boolean") details.push(item.x2d ? "X2D listée" : "X2D non listée");
  if (item?.seconds) {
    const mins = Math.round(item.seconds / 60);
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    details.push(mins ? [h && h + " h", m && m + " min"].filter(Boolean).join(" ") : "Moins d’une minute");
  }
  $("profile").hidden = !item?.profile;
  $("profile").textContent = item?.profile || "";
  $("estimate").hidden = !details.length;
  $("estimate").textContent = details.join(" · ");
  return item?.grams ? "Estimations du profil sélectionné."
    : "Pour inclure le poids, survole le profil sélectionné jusqu’à voir les grammes, puis rouvre l’extension.";
}
function notice(message, error = false) {
  $("status").hidden = !message;
  $("status").classList.toggle("error", error);
  $("status").textContent = message;
}
function status(s) {
  if (!s || s.ok === false) return notice(s?.error || "Strate est indisponible.", true);
  $("auto").checked = s.auto;
  progress(s.run);
  $("auto").disabled = false;
  $("mine").hidden = !(ownUrl || s.own);
  const n = s.pending;
  $("pending").textContent = n ? n + " modèle" + plural(n) + " en attente" : "Aucun transfert en attente";
  $("pending").parentElement.classList.toggle("waiting", !!n);
  let detail = "La confirmation du site apparaîtra ici.";
  if (s.last) {
    const { at, added, updated } = s.last;
    const time = new Date(at).toLocaleString("fr-FR", { day:"numeric", month:"short", hour:"2-digit", minute:"2-digit" });
    detail = "Dernier lot du " + time + " · " + added + " ajout" + plural(added) + ", " + updated + " mise" + plural(updated) + " à jour.";
  }
  $("last").textContent = s.error || (n ? "Garde Strate ouvert et connecté pour terminer." : detail);
}
function show(info) {
  const count = info?.count || 0;
  const onList = info?.kind === "collection";
  collection=onList;
  $("source").textContent = onList ? (info.own ? "Mes collections" : "Collection MakerWorld") : "MakerWorld";
  $("title").textContent = count ? (onList ? count + " modèle" + plural(count) + " chargé" + plural(count) : info.title) : "Ajouter un modèle";
  $("description").textContent = count
    ? onList ? "L’extension charge toute la liste puis relève les poids et durées. Strate calcule les coûts avec tes bobines et tarifs."
             : describe(info.estimate)
    : info.reload ? "Recharge cet onglet MakerWorld pour activer l’extension."
    : "Ouvre une fiche ou une collection MakerWorld pour ajouter ses modèles à Strate.";
  $("add").hidden = !count;
  $("add").textContent = onList ? "Importer la collection avec les poids" : "Ajouter à Strate";
}
async function inspect() {
  const [tab] = await chrome.tabs.query({ currentWindow:true, active:true });
  tabId = tab?.id;
  if (!/^https:\/\/(?:www\.)?makerworld\.com\//i.test(tab?.url || "")) return show({});
  const info = await chrome.tabs.sendMessage(tabId, { op:"inspect" }).catch(() => ({ reload:true }));
  ownUrl = info?.ownUrl;
  show(info || { reload:true });
}
$("add").onclick = async () => {
  working=true;
  $("add").disabled = true;
  try {
    const result = await chrome.tabs.sendMessage(tabId, { op:"manual" });
    if (!result?.ok) return notice(result?.error || "Aucun modèle chargé.", true);
    status(result);
    notice(result.runId ? "Collecte lancée." : result.accepted + " modèle" + plural(result.accepted) + " pris en charge.");
  } catch { notice("Recharge l’onglet MakerWorld puis réessaie.", true); }
  finally { working=false; $("add").disabled=false;send({op:"status"}).then(status).catch(()=>{}); }
};
for(const op of ["pause","resume","stop"])$(op).onclick=async()=>{
  $(op).disabled=true;
  try{notice("");status(await send({op}));}
  catch{notice("Rouvre l’extension pour vérifier l’import.",true);}
  finally{$(op).disabled=false;}
};
$("auto").onchange = async () => {
  const enabled = $("auto").checked;
  $("auto").disabled = true;
  try {
    const result = await send({ op:"auto", on:enabled });
    status(result);
    if (result?.auto === enabled) notice(enabled ? "Synchronisation activée." : "Synchronisation désactivée. Les envois déjà demandés restent en attente.");
  } catch { $("auto").checked = !enabled; notice("Réglage non enregistré.", true); }
  finally { $("auto").disabled = false; }
};
$("open").onclick = () => send({ op:"open" }).catch(() => notice("Impossible d’ouvrir Strate.", true));
$("mine").onclick = async () => {
  const url = ownUrl || (await send({ op:"status" }))?.own;
  if (/^https:\/\/makerworld\.com\/(?:[a-z]{2}(?:-[a-z]{2,4})?\/)?@[A-Za-z0-9._-]+\/collections\/models$/i.test(url))
    await chrome.tabs.create({ url });
};
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.mwQueueV1) send({ op:"status" }).then(status).catch(() => {});
});
inspect().then(() => send({ op:"status" })).then(status).catch(() => notice("Ferme et rouvre l’extension.", true));
