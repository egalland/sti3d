"use strict";
(()=>{
  const button=document.getElementById("upgrade"),label=document.getElementById("upgrade-label");
  const info=document.getElementById("upgrade-status"),bang=document.getElementById("bang");
  document.getElementById("edition").textContent="Extension · v"+chrome.runtime.getManifest().version;
  let busy=false;
  function show(text,mode=""){
    info.textContent=text;
    info.toggleAttribute("data-error",mode==="error");
    info.toggleAttribute("data-done",mode==="done");
  }
  function display(r,clicked){
    if(!r?.ok){show(r?.error||"La vérification a échoué. Réessaie.","error");return}
    if(r.grant){show("Au premier clic, autorise la communication avec l’assistant Windows.");return}
    if(r.reload){show("Version "+r.disk+" installée. Rechargement…","done");return}
    bang.hidden=!r.available;
    button.toggleAttribute("data-available",r.available);
    label.textContent=r.available?"Installer la "+r.latest:"Mettre à jour";
    if(r.available)show("Nouvelle version prête. Tes réglages seront conservés.");
    else if(!r.online)show("Version locale installée. Vérification en ligne indisponible.");
    else show(clicked?"Aucune mise à jour disponible.":"À jour","done");
  }
  button.addEventListener("click",async()=>{
    if(busy)return;
    busy=button.disabled=true;
    let reload=false;
    try{
      // Cette demande doit rester directement liée au geste de l’utilisateur.
      const granted=await chrome.permissions.request({permissions:["nativeMessaging"]});
      if(!granted){show("Autorisation refusée. Aucun fichier modifié.","error");return}
      show("Vérification et installation…");
      const r=await chrome.runtime.sendMessage({op:"strate:apply"});
      reload=r?.reload===true;
      display(r,true);
    }catch{show("Rouvre l’extension pour vérifier sa version.","error")}
    finally{busy=button.disabled=reload}
  });
  chrome.runtime.sendMessage({op:"strate:check"}).then(r=>{if(!busy)display(r,false)}).catch(()=>{});
})();
