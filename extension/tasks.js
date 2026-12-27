"use strict";
if(self===top && location.origin==="https://makerworld.com"){
  chrome.runtime.onMessage.addListener((message,sender,respond)=>{
    if(sender.id!==chrome.runtime.id||sender.tab||message?.op!=="readBambuHistory")return;
    globalThis.StrateBambu.collect(message.input)
      .then(respond,e=>respond({ok:false,error:e?.message||"offline"}));
    return true;
  });
}
