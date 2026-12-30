// Exécuté dans l'extension. Aucune URL, aucun identifiant de session fourni par la page.
"use strict";
globalThis.StrateBambu=(()=>{
  const pageSize=30, maxPages=20, day=86400000;
  const digest=async text=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(text))),b=>b.toString(16).padStart(2,"0")).join("");
  const clean=(v,n)=>typeof v==="string"&&!/[\x00-\x1f]|:\/\/|[\\/]{2}/.test(v)?v.trim().slice(0,n):"";
  const validDate=s=>typeof s==="string"&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(s)&&Number.isFinite(Date.parse(s));
  function weight(g){return typeof g==="number"&&g>0&&g<100000?Math.round(g*1e6)/1e6:null}
  const type=v=>/^[a-z0-9][a-z0-9 _+.-]{0,28}$/i.test(v)?v:"";
  function sources(t,grams){
    if(!grams||!Array.isArray(t.amsDetailMapping)||t.amsDetailMapping.length>32)return {};
    const parts=[];
    for(const f of t.amsDetailMapping){
      if(f?.weight===0)continue;
      const slot=Number.isInteger(f?.ams)&&f.ams>=0&&f.ams<4?"A"+(f.ams+1):
        [254,255].includes(f?.ams)?"Ext":"";
      const material=type(clean(f?.targetFilamentType,30))||type(clean(f?.filamentType,30));
      const g=weight(f?.weight);
      // Source color is the model palette. Only the target belongs to the selected profile.
      if(!slot||!g||!material||!/^[a-f0-9]{6}(?:[a-f0-9]{2})?$/i.test(f?.targetColor||""))return {};
      parts.push({slot,material,g,color:"#"+f.targetColor.slice(0,6).toUpperCase()});
    }
    const total=parts.reduce((sum,p)=>sum+Math.round(p.g*1e6),0);
    return total===Math.round(grams*1e6)?{parts}:{};
  }
  async function task(t,tag){
    if(![2,3].includes(t.status)||!validDate(t.startTime)||!validDate(t.endTime))return null;
    const start=Date.parse(t.startTime), end=Date.parse(t.endTime);
    if(start<1577836800000||end<=start||end>Date.now()+300000||end-start>day*60)return null;
    const plate=Number.isInteger(t.plateIndex)&&t.plateIndex>=1&&t.plateIndex<=999?String(t.plateIndex):"";
    const name=clean(t.title,150)||clean(t.designTitleTranslated,150)||clean(t.designTitle,150)||"Impression X2D";
    const material=[...new Set((Array.isArray(t.amsDetailMapping)?t.amsDetailMapping:[]).slice(0,32).map(f=>
      type(clean(f?.targetFilamentType,30))||type(clean(f?.filamentType,30))).filter(Boolean))].join(" + ").slice(0,64);
    // L'identifiant de la machine, celui du compte et les liens privés restent dans l'extension.
    const ref=/^[\w-]{1,80}$/.test(String(t.id??""))?String(t.id):[start,plate,name].join("|");
    const id=(await digest("strate.bambu.1|"+tag+"|"+ref)).slice(0,32);
    const grams=t.status===2?weight(t.weight):null;
    return {id,name,plate,start:new Date(start).toISOString(),end:new Date(end).toISOString(),
      outcome:t.status===2?"success":"stopped",grams,material,...sources(t,grams)};
  }
  async function readPage(offset) {
    if(!Number.isInteger(offset)||offset<0||offset>=pageSize*maxPages||offset%pageSize)throw Error("format");
    let r;
    try{
      r=await fetch("https://makerworld.com/api/v1/user-service/my/tasks?limit="+pageSize+"&offset="+offset,
        {credentials:"include",cache:"no-store",redirect:"error",referrerPolicy:"no-referrer",
         headers:{Accept:"application/json"},signal:AbortSignal.timeout(10000)});
    }catch{throw Error("offline")}
    if(r.status===401||r.status===403)throw Error("login");
    if(r.status===429)throw Error("limit");
    if(!r.ok)throw Error("unavailable");
    if(!/application\/json/i.test(r.headers.get("content-type")||""))throw Error("login");
    if(Number(r.headers.get("content-length"))>5000000)throw Error("format");
    const doc=await r.json().catch(()=>null);
    if(!Array.isArray(doc?.hits)||doc.hits.length>pageSize)throw Error("format");
    return doc.hits;
  }
  // Les liens signés ne sortent pas de l’extension. Les aperçus sont facultatifs
  // et ne sont demandés qu’après validation de la machine et de la pagination.
  function coverURL(source){
    if(typeof source!=="string"||source.length>8192)return;
    try{
      const u=new URL(source);
      if(u.protocol==="https:"&&!u.port&&!u.username&&!u.password&&
        ["or-cloud-model-prod.s3.us-west-2.amazonaws.com","makerworld.bblmw.com","makerworld.bambulab.com"].includes(u.hostname))return u.href;
    }catch{/* L’historique reste utilisable sans couverture. */}
  }
  async function thumbnail(url,signal){
    const r=await fetch(url,{credentials:"omit",cache:"no-store",redirect:"error",referrerPolicy:"no-referrer",signal});
    const max=4*1024*1024;
    if(!r.ok||Number(r.headers.get("content-length"))>max||
       !/^(?:image\/(?:png|jpeg|webp)|(?:binary|application)\/octet-stream)(?:;|$)/i.test(r.headers.get("content-type")||"")){
      await r.body?.cancel();
      return;
    }
    const reader=r.body.getReader(), chunks=[];
    let length=0;
    while(true){
      const {done,value}=await reader.read();
      if(done)break;
      length+=value.byteLength;
      if(length>max){await reader.cancel();return}
      chunks.push(value);
    }
    const source=new Blob(chunks);
    const header=new DataView(await source.slice(0,24).arrayBuffer());
    if(header.byteLength<24)return;
    const magic=header.getUint32(0);
    if(magic===0x89504e47){
      if(header.getUint32(16)>4096||header.getUint32(20)>4096)return;
    }else if(header.getUint16(0)!==0xffd8&&!(magic===0x52494646&&header.getUint32(8)===0x57454250))return;
    const image=await createImageBitmap(source);
    try{
      const edge=Math.max(image.width,image.height);
      if(edge>4096)return;
      for(const size of [320,240]){
        const scale=Math.min(1,size/edge);
        const canvas=new OffscreenCanvas(Math.max(1,Math.round(image.width*scale)),Math.max(1,Math.round(image.height*scale)));
        canvas.getContext("2d").drawImage(image,0,0,canvas.width,canvas.height);
        const png=await canvas.convertToBlob({type:"image/png"});
        if(png.size>250*1024)continue;
        const bytes=new Uint8Array(await png.arrayBuffer());
        let binary="";
        for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));
        return btoa(binary);
      }
    }finally{image.close()}
  }
  async function addPreviews(jobs,covers,until){
    if(!covers.size||Date.now()>=until)return;
    const signal=AbortSignal.timeout(Math.max(1,Math.min(8000,until-Date.now())));
    const queue=[...jobs.values()].filter(job=>covers.has(job.id)).sort((a,b)=>b.end.localeCompare(a.end));
    const cache=new Map();
    let sent=0,attempts=0;
    async function run(){
      while(queue.length&&!signal.aborted&&sent<20&&attempts<40){
        const job=queue.shift(),url=covers.get(job.id);
        attempts++;
        if(!cache.has(url))cache.set(url,thumbnail(url,signal).catch(()=>null));
        const png=await cache.get(url);
        if(png&&sent<20){job.previewPng=png;sent++}
      }
    }
    await Promise.all([run(),run(),run()]);
  }
  async function collect(input,reader=readPage){
    const {nonce,proof,since}=input;
    if(!/^[a-f0-9]{32}$/.test(nonce)||!/^[a-f0-9]{64}$/.test(proof)||!Number.isSafeInteger(since)||
       since<1577836800000||since>Date.now()+300000)throw Error("format");
    const tags=new Map(),jobs=new Map(), pages=new Set();
    const known=Array.isArray(input.previewed)?new Set(input.previewed.slice(-4096)):null;
    const covers=new Map(),until=Date.now()+52000;
    let matched=false, foundDevice=false,ignored=0;
    for(let i=0;i<maxPages;i++){
      const rows=await reader(i*pageSize);
      if(!Array.isArray(rows)||rows.length>pageSize)throw Error("format");
      const signature=JSON.stringify(rows.map(r=>[r?.id,r?.startTime]));
      if(pages.has(signature))throw Error("pagination");
      pages.add(signature);
      let before=rows.length>0;
      for(const row of rows){
        if(!row||!validDate(row.endTime)||Date.parse(row.endTime)>=since)before=false;
        if(!row||row.deviceModel!=="X2D")continue;
        foundDevice=true;
        const sn=clean(row.deviceId,33).toUpperCase();
        if(!/^[A-Z0-9]{8,32}$/.test(sn))continue;
        if(!tags.has(sn))tags.set(sn,await digest(nonce+"|"+sn));
        if(tags.get(sn)!==proof)continue;
        matched=true;
        if(validDate(row.endTime)&&Date.parse(row.endTime)<since)continue;
        if(![2,3].includes(row.status)){
          if(validDate(row.endTime)&&Date.parse(row.endTime)>Date.parse(row.startTime))ignored++;
          continue;
        }
        const item=await task(row,sn);
        if(!item){ignored++;continue}
        jobs.set(item.id,item);
        if(known&&!known.has(item.id)){
          const url=coverURL(row.cover);
          if(url)covers.set(item.id,url);
        }
      }
      if(rows.length<pageSize||before){
        if(foundDevice&&!matched)throw Error("printer");
        if(!matched&&!foundDevice&&pages.size>1)throw Error("printer");
        if(!matched&&rows.length)throw Error("printer");
        await addPreviews(jobs,covers,until);
        return {ok:true,jobs:[...jobs.values()],ignored};
      }
    }
    throw Error("pagination");
  }
  return {collect,readPage,digest};
})();
