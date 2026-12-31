"use strict";
const $ = id => document.getElementById(id);
const send = op => chrome.runtime.sendMessage(op);
const plural = n => n > 1 ? "s" : "";
let tabId, ownUrl, collection=false, working=false;
let watchRequest=false, toggling=false, latest;
const importing = run => ["collect","waiting","reading","paused"].includes(run?.phase);
function progress(r) {
  $("batch").hidden=!r;
  const active=importing(r);
  $("add").disabled=working||(active&&collection);
  if(!r)return;
  const {phase,count,expected,done,missing}=r;
  const scanning=phase==="collect";
  const n=scanning?count:done, total=scanning?expected:count;
  $("step").textContent=({collect:"Collecte des modèles",waiting:"Connexion à STI3D",reading:"Lecture des profils",
    paused:"Import en pause",done:"Profils examinés",stopped:"Import arrêté"})[phase]||"Import";
  $("amount").textContent=total?n+" / "+total:String(n);
  $("progress").max=total||1;
  if(total&&phase!=="waiting")$("progress").value=n;
  else $("progress").removeAttribute("value");
  const hints={collect:"Laisse la collection ouverte le temps du défilement.",
    waiting:"Ouvre STI3D avec ton compte et ferme tout formulaire en cours.",
    reading:"Un onglet lit les poids et durées en arrière-plan. Tu peux fermer ce panneau.",
    done:(done-missing)+" profil"+plural(done-missing)+" avec poids et durée. STI3D calcule les coûts à réception."};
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
const dateLabel = at => new Date(at).toLocaleString("fr-FR", {day:"numeric",month:"short",hour:"2-digit",minute:"2-digit"});
function watchStatus(s, error="") {
  const enabled=!!s?.auto, ready=enabled&&!!s.own;
  const w=s?.watch||{}, active=w.phase==="reading"||w.phase==="sending";
  $("watch").hidden=!enabled;
  $("watchSetup").hidden=!enabled||ready;
  $("watchInfo").hidden=!ready;
  $("watchNow").hidden=!ready;
  $("watchNow").disabled=!ready||active||watchRequest||working||toggling||(importing(s?.run)&&s.run.phase!=="paused");
  if(!ready)return;
  const issue=error||w.message||"";
  const failed=!!error||w.phase==="error";
  $("watchInfo").classList.toggle("error",failed);
  $("watchInfo").classList.toggle("active",active||watchRequest);
  $("watchPhase").textContent=failed?"Vérification à reprendre"
    : w.phase==="reading"?"Lecture des collections…"
    : w.phase==="sending"?"Envoi des nouveautés…"
    : watchRequest?"Vérification demandée…"
    : importing(s.run)&&s.run.phase!=="paused"?"En attente de l’import"
    : w.at?"Suivi actif":"Première lecture prévue";
  const next=Number.isFinite(w.next)&&w.next>Date.now()&&!active&&!watchRequest&&(!importing(s.run)||s.run.phase==="paused");
  $("watchNext").textContent=next?"Prochaine vers "+new Date(w.next).toLocaleTimeString("fr-FR",{hour:"2-digit",minute:"2-digit"}):"";
  $("watchLast").hidden=!(w.at>0);
  $("watchLast").textContent=w.at>0?dateLabel(w.checked||w.at)+" · "+(w.total??w.count).toLocaleString("fr-FR")+" modèle"+plural(w.total??w.count)+(w.checked>w.at?" · nouveautés vérifiées":" · lecture complète"):"";
  $("watchMessage").hidden=!issue;
  $("watchMessage").textContent=issue;
}
function status(s) {
  if (!s || s.ok === false) return notice(s?.error || "STI3D est indisponible.", true);
  latest=s;
  $("auto").checked = s.auto;
  progress(s.run);
  watchStatus(s);
  $("auto").disabled = toggling;
  $("mine").hidden = !(ownUrl || s.own);
  const n = s.pending;
  $("pending").textContent = n ? n + " modèle" + plural(n) + " en attente" : "Aucun transfert en attente";
  $("pending").parentElement.classList.toggle("waiting", !!n);
  let detail = "La confirmation du site apparaîtra ici.";
  if (s.last) {
    const { at, added, updated } = s.last;
    const time = dateLabel(at);
    detail = "Dernier lot du " + time + " · " + added + " ajout" + plural(added) + ", " + updated + " mise" + plural(updated) + " à jour.";
  }
  $("last").textContent = s.error || (n ? s.auto?"En attente de confirmation par STI3D.":"Ouvre STI3D pour terminer le transfert." : detail);
}
function show(info) {
  const count = info?.count || 0;
  const onList = info?.kind === "collection";
  collection=onList;
  $("source").textContent = onList ? (info.own ? "Mes collections" : "Collection MakerWorld") : "MakerWorld";
  $("title").textContent = count ? (onList ? count + " modèle" + plural(count) + " chargé" + plural(count) : info.title) : "Ajouter un modèle";
  $("description").textContent = count
    ? onList ? "L’extension charge toute la liste puis relève les poids et durées. STI3D calcule les coûts avec tes bobines et tarifs."
             : describe(info.estimate)
    : info.reload ? "Recharge cet onglet MakerWorld pour activer l’extension."
    : "Ouvre une fiche ou une collection MakerWorld pour ajouter ses modèles à STI3D.";
  $("add").hidden = !count;
  $("add").textContent = onList ? "Importer la collection avec les poids" : "Ajouter à STI3D";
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
  watchStatus(latest);
  $("add").disabled = true;
  try {
    const result = await chrome.tabs.sendMessage(tabId, { op:"manual" });
    if (!result?.ok) return notice(result?.error || "Aucun modèle chargé.", true);
    status(result);
    notice(result.runId ? "Collecte lancée." : result.accepted + " modèle" + plural(result.accepted) + " pris en charge.");
  } catch { notice("Recharge l’onglet MakerWorld puis réessaie.", true); }
  finally { working=false; $("add").disabled=false;watchStatus(latest);send({op:"status"}).then(status).catch(()=>{}); }
};
for(const op of ["pause","resume","stop"])$(op).onclick=async()=>{
  $(op).disabled=true;
  try{notice("");status(await send({op}));}
  catch{notice("Rouvre l’extension pour vérifier l’import.",true);}
  finally{$(op).disabled=false;}
};
$("auto").onchange = async () => {
  const enabled = $("auto").checked;
  toggling=$("auto").disabled = true;
  watchStatus(latest);
  try {
    const result = await send({ op:"auto", on:enabled });
    status(result);
    if(result?.auto!==enabled)$("auto").checked=!!latest?.auto;
    if (result?.auto === enabled) notice(enabled ? "Synchronisation activée." : "Synchronisation désactivée. Les envois déjà demandés restent en attente.");
  } catch { $("auto").checked = !enabled; notice("Réglage non enregistré.", true); }
  finally { toggling=$("auto").disabled=false; watchStatus(latest); }
};
$("watchNow").onclick = async () => {
  if($("watchNow").disabled||watchRequest)return;
  watchRequest=true;
  watchStatus(latest);
  let issue="";
  try {
    const result=await send({op:"watchNow"});
    if(!result||result.ok===false)issue=result?.error||"La vérification n’a pas démarré. Réessaie.";
    else status(result);
  } catch { issue="Vérification indisponible. Rouvre l’extension."; }
  finally { watchRequest=false; watchStatus(latest,issue); }
};
$("open").onclick = () => send({ op:"open" }).catch(() => notice("Impossible d’ouvrir STI3D.", true));
$("mine").onclick = async () => {
  const url = ownUrl || (await send({ op:"status" }))?.own;
  if (/^https:\/\/makerworld\.com\/(?:[a-z]{2}(?:-[a-z]{2,4})?\/)?@[A-Za-z0-9._-]+\/collections\/models$/i.test(url))
    await chrome.tabs.create({ url });
};
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.mwQueueV1) send({ op:"status" }).then(status).catch(() => {});
});
inspect().then(() => send({ op:"status" })).then(status).catch(() => notice("Ferme et rouvre l’extension.", true));
