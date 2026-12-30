// Every member refers to a successful print, optionally to one of its pieces.
// Nothing below updates a print, a stock movement or a model in the catalogue.
export const tags={perso:"Perso",stock:"Stock",vente:"En vente",vendu:"Vendu",test:"Test",don:"Don",poubelle:"Poubelle"};
export const printKey=r=>r.origin+":"+r.id;
const refId=ref=>JSON.stringify(ref);
const plain=v=>v&&typeof v==="object"&&!Array.isArray(v);
const validKey=k=>typeof k==="string"&&k.includes(":")&&k.length<=550;
const tagOK=t=>t===""||Object.hasOwn(tags,t)&&typeof t==="string";
const valid=v=>plain(v)&&tagOK(v.tag)&&typeof v.name==="string"&&v.name.length<=160;
const order=(a,b)=>(b.row.date+b.row.time).localeCompare(a.row.date+a.row.time);
const check=value=>{if(!value)throw Error("Organisation des pièces invalide.")};

export function checkBook(value){
  if(value==null)return;
  check(plain(value)&&plain(value.plates)&&Array.isArray(value.groups));
  const taken=new Set(),ids=new Set();
  for(const [key,p] of Object.entries(value.plates)){
    check(validKey(key)&&valid(p));
    if(p.parts!=null)check(Array.isArray(p.parts)&&p.parts.length>=2&&p.parts.length<=128&&
      p.parts.every(valid)&&["objects","shells","manual"].includes(p.mode));
  }
  for(const group of value.groups){
    check(valid(group)&&group.name.trim()&&typeof group.id==="string"&&/^[a-zA-Z0-9-]{1,70}$/.test(group.id)&&!ids.has(group.id));
    ids.add(group.id);
    check(Array.isArray(group.refs)&&group.refs.length>=2&&group.refs.length<=128);
    for(const ref of group.refs){
      check(Array.isArray(ref)&&ref.length===2&&validKey(ref[0])&&!taken.has(refId(ref)));
      const parts=value.plates[ref[0]]?.parts;
      check(parts?Number.isInteger(ref[1])&&ref[1]>=0&&ref[1]<parts.length:ref[1]===null);
      taken.add(refId(ref));
    }
  }
}

export function makeBook(db,rows){
  const value=db.pieceBook||{plates:{},groups:[]};
  const byPrint=new Map(),parts=new Map(),grouped=new Map(),items=[];
  const models=new Map(db.models?.map(m=>[m.id,m]));
  for(const row of rows){
    if(row.status!=="success"||row.pending)continue;
    const key=printKey(row),plate=value.plates[key],model=models.get(row.modelId);
    const image=row.preview||model?.versions?.find(v=>v.id===(row.versionId||model.main))?.cover||model?.cover||model?.photos?.[0];
    byPrint.set(key,[]);
    const entries=plate?.parts||[plate];
    entries.forEach((meta,i)=>{
      const index=plate?.parts?i:null,ref=[key,index],id=refId(ref);
      const title=meta?.name||row.title+(index===null?"":" · "+(i+1)+"/"+entries.length);
      parts.set(id,{key,index,row,ref,id,title,image,tag:meta?.tag||""});
    });
  }
  for(const group of value.groups){
    const members=group.refs.map(ref=>parts.get(refId(ref))).filter(Boolean).sort(order);
    if(!members.length)continue;
    const item={id:"group:"+group.id,group,members,row:members[0].row,image:members.find(m=>m.image)?.image,title:group.name,tag:group.tag};
    for(const m of members)grouped.set(m.id,item);
    items.push(item);
  }
  for(const m of parts.values()){
    const item=grouped.get(m.id)||{id:m.id,members:[m],row:m.row,title:m.title,image:m.image,tag:m.tag};
    if(!item.group)items.push(item);
    const list=byPrint.get(m.key);
    if(!list.includes(item))list.push(item);
  }
  return {value,items:items.sort(order),forPrint:key=>byPrint.get(key)||[]};
}

export function updateBook(db,fn){
  const value=structuredClone(db.pieceBook||{plates:{},groups:[]});
  fn(value);
  checkBook(value);
  return {...db,pieceBook:value};
}

export function editItem(value,item,changes){
  const {key,index}=item.members[0];
  const plate=value.plates[key]??={name:"",tag:""};
  const target=item.group?value.groups.find(g=>g.id===item.group.id):index===null?plate:plate.parts?.[index];
  check(target);
  Object.assign(target,changes);
}

export function divide(value,item,mode,parts){
  const {key,index}=item.members[0];
  check(!item.group&&index===null&&!value.plates[key]?.parts);
  value.plates[key]={tag:item.tag,name:"",...value.plates[key],mode,parts};
}

export function reunite(value,key){
  const p=value.plates[key];
  check(p?.parts&&!value.groups.some(g=>g.refs.some(ref=>ref[0]===key)));
  const tags=new Set(p.parts.map(v=>v.tag));
  if(tags.size===1)p.tag=p.parts[0].tag;
  delete p.mode;delete p.parts;
}

export function assemble(value,items,name,tag,id){
  check(items.every(item=>!item.group));
  const refs=items.map(item=>item.members[0].ref);
  value.groups.push({id,name:name.trim(),tag,refs});
}
export function disband(value,item){
  check(item.group);
  value.groups=value.groups.filter(g=>g.id!==item.group.id);
}
