import {filamentPlan} from "./filamentPlan.js";
import {fallbackCosts,simulate} from "./profit.js";

export const scenarios = {original:"Original",black:"Noir",white:"Blanc"};
const validId = id => typeof id==="string" && /^[1-9]\d{0,19}$/.test(id);
export const listingLink = id => validId(id) ? "https://www.etsy.com/fr/listing/"+id : null;

// Keep only the numeric identifier. Neither sharing parameters nor third-party
// redirects should be stored in a model or used to build its outgoing link.
export function listingId(value) {
  const raw = typeof value==="string" ? value.trim() : "";
  if (raw.length>4096 || !/^https:\/\/(?:www\.)?etsy\.com\//i.test(raw) ||
      /[\s\\\x00-\x1f]/.test(raw) || /\/(?:\.|%2e){1,2}(?:\/|$)/i.test(raw.split(/[?#]/)[0])) return null;
  try {
    const url = new URL(raw);
    const match = url.pathname.match(/^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?listing\/([1-9]\d{0,19})(?:\/[^/]+)?\/?$/i);
    return match?.[1] ?? null;
  } catch {return null;}
}

function number(value,decimal=false) {
  const raw=String(value??"").trim().replace(",",".");
  if (!(decimal ? /^\d+(?:\.\d{1,2})?$/ : /^\d+$/).test(raw)) return null;
  const n=Number(raw);
  return Number.isFinite(n) && n<=Number.MAX_SAFE_INTEGER/100 ? n : null;
}

function assumptions(form) {
  const batch=number(form.batch), price=number(form.price,true);
  const empty=String(form.monthlySales??"").trim()==="";
  const monthlySales=empty ? null : number(form.monthlySales);
  if (!batch) return {error:"Indique le nombre entier de pièces vendables par projet."};
  if (price===null) return {error:"Indique le prix de vente d’une pièce en euros, au centime près."};
  if (!empty && monthlySales===null) return {error:"Saisis un nombre entier de ventes par mois ou laisse le champ vide."};
  return {batch,price,monthlySales};
}

export function compareListing(db,spec,form) {
  const inputs=assumptions(form);
  if (inputs.error) return inputs;
  if (!(spec?.grams>0 && spec?.seconds>0))
    return {error:"Renseigne le poids et la durée du plateau pour calculer les marges."};
  const {price,batch,monthlySales}=inputs;
  const settings={...fallbackCosts,...db.settings};
  const plans=filamentPlan(db,spec);
  const results={};
  for (const mode of Object.keys(scenarios)) {
    const plan=plans[mode];
    if (plan.filament==null || (mode!=="original" && plan.status==="unknown")) {
      results[mode]={plan,unit:null,month:null};
      continue;
    }
    const run={minutes:spec.seconds/60,grams:spec.grams,batch,sale:price,kgPrice:plan.filament*1000/spec.grams};
    // A unit comparison assumes a full plate sold. For the month, charge all
    // required plates, including any unsold pieces from the last one.
    const unit=simulate(settings,{...run,quantity:batch});
    if (unit.error) return {error:unit.error};
    const month=monthlySales===null ? null : monthlySales===0 ?
      {plates:0,surplus:0,runs:0,hours:0,kg:0,revenue:0,costTotal:0,net:0} :
      simulate(settings,{...run,quantity:monthlySales});
    if (month?.error) return {error:month.error};
    results[mode]={plan,unit,month};
  }
  return {...inputs,results,settings};
}

export function savedListing(form,model,version,spec,profileId="") {
  const id=listingId(form.address);
  if (!id) throw Error("Colle l’adresse HTTPS d’une fiche produit Etsy avec son numéro d’annonce.");
  const values=assumptions(form);
  if (values.error) throw Error(values.error);
  if (!Object.hasOwn(scenarios,form.scenario)) throw Error("Choisis un scénario de filament.");
  return {...values,listingId:id,modelId:model.id,versionId:version.id,profileId,
    title:String(form.title||"").trim().slice(0,120),scenario:form.scenario,
    grams:spec?.grams??null,seconds:spec?.seconds??null,checkedAt:new Date().toISOString()};
}

export function replaceListing(model,previous,next) {
  const list=Array.isArray(model.etsy)?model.etsy:[];
  if (previous && !list.includes(previous)) throw Error("L’annonce a changé. Rouvre la comparaison.");
  if (next && list.some(item=>item!==previous && item.versionId===next.versionId &&
      item.profileId===next.profileId && item.listingId===next.listingId))
    throw Error("Cette annonce est déjà liée à ce profil. Sélectionne-la pour la modifier.");
  if (!previous) return [...list,next];
  return list.flatMap(item=>item!==previous ? [item] : next ? [next] : []);
}
