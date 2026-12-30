import {makeBook} from "../pieceBook.js";
import {splitMesh} from "./split.js";
import {combinePieces} from "./combine.js";

const decomposed=new WeakMap();
export function separated(print){
  if(!print)return [];
  if(!decomposed.has(print)){
    const parts=print.pieces.flatMap(p=>{
      if(!p.mesh)return [p];
      const result=splitMesh(p.mesh);
      return result.length>1?result:[p];
    });
    decomposed.set(print,parts);
  }
  return decomposed.get(print);
}

// Geometry remains independent from the original history and files. A logical
// split without matching geometry retains the plate once, never a cloned model.
export function articleScene(db,data,filter=""){
  const prints=new Map(data.prints.map(p=>[p.key,p]));
  const book=makeBook(db,data.prints.map(p=>p.row.origin?p.row:{...p.row,origin:"archive",id:p.key.slice(8)}));
  const articles=[],pieces=[];
  for(const item of book.items){
    if(filter&&(item.tag||"none")!==filter)continue;
    const visuals=[],origins=[];
    for(const {key,index} of item.members){
      const print=prints.get(key);
      if(!print)continue;
      if(!origins.includes(print))origins.push(print);
      const plate=book.value.plates[key];
      const source=plate?.mode==="shells"?separated(print):print.pieces;
      if(index===null)visuals.push(...source.map(p=>({...p,print})));
      else if(plate.parts.length===source.length){
        visuals.push({...source[index],id:plate.mode==="shells"?key+"/shell/"+index:key+"/"+index,print});
      }else if(index===0)visuals.push(...print.pieces.map(p=>({...p,shared:true})));
      else visuals.push({id:key+"/detail/"+index,print,shared:true,dims:[112,28,95]});
    }
    const article={...item,image:item.image||origins[0]?.image,origins,pieces:[]};
    if(item.group&&visuals.length>1&&visuals.every(p=>p.mesh&&!p.shared)){
      const model=combinePieces(visuals);
      article.pieces.push({...model,id:item.id,print:origins[0],components:visuals.length});
    }else article.pieces.push(...visuals);
    article.pieces.forEach((p,i)=>{
      p.article=article;
      p.number=i+1;
      pieces.push(p);
    });
    if(article.pieces.length)articles.push(article);
  }
  return {...data,book,articles,pieces};
}
