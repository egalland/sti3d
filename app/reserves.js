// Une ligne par référence en réserve. Les objets des bobines et les débits restent individuels.
export const shade=s=>(s.colorName||"").replace(/\s*(?:[·•#–-]\s*)?\(?\d+\s*\/\s*\d+\)?\s*$/u,"").trim()||s.color;
const fold=v=>String(v||"").trim().replace(/\s+/g," ").toLocaleLowerCase("fr");
export function groupReserves(spools){
  const groups=new Map();
  for(const s of spools){
    const ref=!s.archived&&!s.incoming&&!s.slot&&s.color&&s.material
      ? JSON.stringify([fold(s.material),fold(s.color),fold(shade(s))]) : "id:"+s.id;
    if(!groups.has(ref))groups.set(ref,{ref,items:[],known:0,unknown:0,estimated:false});
    const group=groups.get(ref);
    group.items.push(s);
    if(!s.unweighed&&Number.isFinite(s.remaining)){
      group.known+=Math.round(s.remaining*1e6);
      if(s.estimatedStock)group.estimated=true;
    }else group.unknown++;
  }
  return [...groups.values()].map(g=>({...g,grams:g.known/1e6}));
}
