import {normalizeSlot} from "../live-x2d.js";
import {matches} from "../ams.js";
const color=c=>/^#[0-9a-f]{6}$/i.test(c||"")?c:null;
export const weight=n=>n==null?"À peser":n.toLocaleString("fr-FR",{maximumFractionDigits:2})+" g";
export const mass=n=>n>=1000?(n/1000).toLocaleString("fr-FR",{maximumFractionDigits:2})+" kg":weight(n);
export const percent=s=>s?.total&&s.remaining!=null?Math.min(100,Math.max(0,100*s.remaining/s.total)):null;
export const brand=s=>s?.brand&&s.brand!=="Non renseignée"?s.brand:"";
export const presetName={all:"Ensemble",printer:"X2D",ams:"AMS",shelf:"Réserve"};
const amount=t=>Number.isFinite(t?.remainingPct)&&t.remainingPct>=0&&t.remainingPct<=100?t.remainingPct:null;
// À largeur égale, le volume enroulé est proportionnel à R² − r².
// Le pourcentage du lot acheté et le remplissage du support sont distincts.
export const support=s=>Math.max(1000,s?.total||0);
export function volume(s,fallback=null){
  if(s?.remaining!=null)return Math.max(0,Math.min(100,100*s.remaining/support(s)));
  return fallback==null?null:Math.min(100,Math.max(0,fallback)*(s?.total||1000)/support(s));
}
export function windingRadius(level){
  const inner=.325,outer=.945;
  if(level==null)return inner;
  return Math.sqrt(inner**2+Math.min(1,Math.max(0,level/100))*(outer**2-inner**2));
}
export function displayStock(spools,inventory){
  const active=spools.filter(s=>!s.archived&&!s.incoming);
  const local=new Map(active.filter(s=>s.slot).map(s=>[normalizeSlot(s.slot),s]));
  const reports=new Map((inventory?.trays||[]).map(t=>[normalizeSlot(t.slot),t]));
  const bySlot=slot=>{
    const s=local.get(slot),report=reports.get(slot);
    const signal=report?{...report,color:color(report.color),remainingPct:amount(report),at:report.at||inventory.at}:null;
    const mismatch=!!(s&&signal&&!matches(s,signal));
    return {key:"slot:"+slot,slot,spool:s,signal,section:/^[AB][1-4]$/.test(slot)?"ams":"printer",
      volume:volume(mismatch?null:s,signal?.remainingPct),mismatch,paint:color(signal?.color)||color(s?.color)||"#bcbcb9",
      label:slot==="Ext"?"Externe":slot,fill:signal?.remainingPct??(mismatch?null:percent(s))};
  };
  const b=[...local.keys(),...reports.keys()].some(s=>/^B[1-4]$/.test(s));
  const channels=Array.from({length:b?8:4},(_,i)=>bySlot((i<4?"A":"B")+(i%4+1)));
  const extras=[...new Set([...local.keys(),...reports.keys()])].filter(s=>!/^([AB][1-4])$/.test(s)).map(bySlot);
  const reserve=active.filter(s=>!s.slot).map((s,i)=>({
    key:"stock:"+s.id,section:"shelf",label:"Réserve "+String(i+1).padStart(2,"0"),
    spool:s,paint:color(s.color)||"#bcbcb9",fill:percent(s),volume:volume(s)
  }));
  const items=[...channels,...extras,...reserve];
  return {channels,reserve,extras,items,byId:new Map(items.map(item=>[item.key,item])),
    pla:reserve.filter(t=>/\bPLA\b/i.test(t.spool.material)).length,
    total:active.reduce((a,s)=>a+(s.remaining||0),0),mismatches:items.filter(i=>i.mismatch)};
}
// Sept bobines par tablette, y compris les emplacements inoccupés.
export function shelfRows(length){
  return Math.min(3,Math.max(2,Math.ceil(length/7)));
}
export function rackPage(reserve,page=0){
  const pages=Math.max(1,Math.ceil(reserve.length/21));
  const pos=Math.max(0,Math.min(pages-1,page));
  return {pos,pages,items:reserve.slice(pos*21,pos*21+21)};
}
