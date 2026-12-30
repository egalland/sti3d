import { attempts } from "./journal.js";
import { read } from "./data.js";
import { inspectCapture } from "./autoGallery.js";
import { unzip } from "./geometry/parser.js";
import { meshFrom, measure } from "./geometry/mesh.js";

const fail = () => { throw Error("Archive de galerie invalide ou trop volumineuse."); };
const validStamp=value=>{
  if(typeof value!=="string"||!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(value))return false;
  const d=new Date(value+":00Z");
  return Number.isFinite(d.getTime())&&d.toISOString().slice(0,16)===value;
};
export function validateIndex(index) {
  if(index?.version!==1||!Array.isArray(index.items)||!index.items.length||index.items.length>1500)fail();
  const found=new Map();
  let n=0;
  for(const entry of index.items){
    if(!entry||typeof entry.key!=="string"||(!/^[a-f0-9]{64}$/.test(entry.key)&&!validStamp(entry.key))||found.has(entry.key)
       ||!["project","probable","paths"].includes(entry.source)||!Array.isArray(entry.pieces)||!entry.pieces.length
       ||(n+=entry.pieces.length)>2500||!entry.pieces.every(name=>typeof name==="string"&&/^[\w-]{1,80}\.glb$/.test(name)))fail();
    const x=entry.extra;
    if(x&&(!validStamp(x.date+"T"+x.time)||typeof x.title!=="string"||!x.title.trim()||x.title.length>200))fail();
    found.set(entry.key,entry);
  }
  return found;
}

export async function inspectPiece(file) {
  if(file.size>90*1024*1024)fail();
  const mesh=await meshFrom(file), dims=measure(mesh).dims;
  if(Math.max(...dims)>5000 || Math.min(...dims)<0)fail();
  return {mesh,dims};
}

export async function readPack(file,verify=false){
  if(file.size>90*1024*1024)fail();
  const archive=await unzip(file);
  const items=validateIndex(JSON.parse(new TextDecoder().decode(await archive.read("index.json",1024*1024))));
  let total=0;
  const cache=new Map();
  async function get(name){
    if(!cache.has(name))cache.set(name,(async()=>{
      const data=await archive.read(name,16*1024*1024);
      if(!data||(total+=data.length)>96*1024*1024)fail();
      return inspectPiece(new File([data],name));
    })());
    return cache.get(name);
  }
  if(verify)for(const item of items.values())for(const name of item.pieces)await get(name);
  return {items,get};
}

export function printList(db,items=new Map()) {
  const all=attempts(db);
  const counts=new Map(), stamp=r=>r.date+"T"+r.time;
  for(const r of all)counts.set(stamp(r),(counts.get(stamp(r))||0)+1);
  const rows=[];
  for(const r of all){
    if(r.status!=="success"||r.pending)continue;
    const model=r.modelId&&db.models.find(m=>m.id===r.modelId);
    const version=model?.versions?.find(v=>v.id===(r.versionId||model.main));
    const key=r.origin+":"+r.id;
    const image=r.preview||version?.cover||model?.cover||model?.photos?.[0];
    const project=items.get(r.timelapse?.hash)||(!r.undated&&counts.get(stamp(r))===1?items.get(stamp(r)):undefined);
    const candidates=version?.files?.filter(f=>/\.(stl|glb|3mf)$/i.test(f.name)&&!/\.gcode\.3mf$/i.test(f.name));
    const linked=candidates?.length===1&&candidates[0].size<12*1024*1024?candidates[0]:null;
    rows.push({row:r,key,image,project,linked,automatic:db.galleryAuto?.[key],custom:db.galleryFiles?.[key]});
  }
  // An archived print with no journal row must never create a debit or a fictitious job.
  for(const project of items.values()){
    const x=project.extra;
    if(!x||all.some(r=>r.timelapse?.hash===project.key||stamp(r)===stamp(x)))continue;
    const key="archive:"+project.key;
    rows.push({row:{id:key,title:x.title,date:x.date,time:x.time,status:"success"},key,project,custom:db.galleryFiles?.[key]});
  }
  return rows.sort((a,b)=>stamp(b.row).localeCompare(stamp(a.row)));
}

// Historical models with no original job belong only to the pieces view.
export async function readArchiveRows(db){
  const archive=await readPack(await read(db.galleryPack));
  return printList(db,archive.items).filter(p=>p.key.startsWith("archive:"))
    .map(p=>({...p.row,origin:"archive",id:p.key.slice(8)}));
}

export async function galleryData(db,progress,signal,onlyKey){
  let pack,warning;
  if(db.galleryPack)try{pack=await readPack(await read(db.galleryPack))}
  catch{warning="Archive indisponible. Les aperçus restent accessibles."}
  const prints=printList(db,pack?.items).filter(p=>!onlyKey||p.key===onlyKey), pieces=[];
  let triangles=0;
  for(const print of prints){
    signal.throwIfAborted();
    const {custom,linked,project,key,automatic}=print;
    let models=[],source="picture";
    try{
      // A user-supplied file always wins. Prefer the actual printed plate over
      // approximate matches, without replacing an original with a reconstruction.
      if(automatic&&!custom&&(!project||project.source!=="project"||automatic.source==="project")){
        try{
          const capture=await inspectCapture(await read(automatic));
          if(capture.source!==automatic.source||capture.pieces.length!==automatic.count)fail();
          for(const name of capture.pieces){
            const bytes=await capture.zip.read(name,16*1024*1024);
            models.push(await inspectPiece(new File([bytes],name)));
          }
          source=capture.source;print.imported=true;
        }catch{
          models=[];print.captureError=true;
          if(!project&&!linked)fail();
        }
      }
      if(!models.length&&(custom||(!project&&linked))){
        models=[await inspectPiece(await read(custom||linked))];
        source=custom?"custom":"linked";
      }else if(!models.length&&project){
        for(const name of project.pieces)models.push(await pack.get(name));
        source=project.source;
      }
      const cost=models.reduce((sum,m)=>sum+(m.mesh.faces?.length/3||m.mesh.points.length/9),0);
      if(cost+triangles>4500000)fail();
      triangles+=cost;
    }catch{models=[];source="picture";print.error=true}
    if(!models.length)models=[{dims:[112,28,95]}];
    print.source=source;
    print.pieces=models.map((model,i)=>({...model,print,id:key+"/"+i,number:i+1}));
    pieces.push(...print.pieces);
    progress(pieces.length);
  }
  return {prints,pieces,warning};
}

// Physical coordinates in mm, including the separation between objects.
// Separate low and high objects, then pack by depth to keep benches compact.
export function arrange(pieces){
  const gap=26,margin=22;
  const ordered=[...pieces].sort((a,b)=> {
    const rank=d=>d[2]>85?3:d[2]>32?2:d[2]>10?1:0;
    return rank(b.dims)-rank(a.dims)||b.dims[1]-a.dims[1]||b.dims[0]-a.dims[0];
  });
  const area=ordered.reduce((v,{dims:[w,d]})=>v+(w+gap)*(d+gap),0);
  const width=Math.max(660,Math.sqrt(area*4.15),...ordered.map(p=>Math.max(...p.dims.slice(0,2))+2*margin));
  const rows=[];
  let row;
  for(const p of ordered){
    const [w,d]=p.dims;
    if(!row||row.used+w+gap>width-2*margin){
      row={used:0,depth:0,items:[]};rows.push(row);
    }
    row.items.push(p);row.depth=Math.max(row.depth,d+margin*2);
    row.used+=w+(row.items.length===1?0:gap);
  }
  const depth=rows.reduce((v,r)=>v+r.depth,0),positions=new Map();
  let back=-depth/2;
  for(const [i,r] of rows.entries()){
    r.y=44+32*(rows.length-1-i);
    r.back=back;r.front=back+r.depth;
    const space=r.items.length>1?Math.min(58,(width-2*margin-r.used)/(r.items.length-1)+gap):0;
    let x=-(r.used+(space-gap)*(r.items.length-1))/2;
    for(const {dims:[w],id} of r.items){
      positions.set(id,{x:x+w/2,y:r.y,z:back+r.depth/2,angle:0});
      x+=w+space;
    }
    back=r.front;
  }
  return {width,depth,rows,positions};
}

export const clamp=(n,lo,hi)=>Math.max(lo,Math.min(hi,n));
export function placement(layout,piece,x,z,angle){
  const [w,d]=piece.dims, c=Math.abs(Math.cos(angle)),s=Math.abs(Math.sin(angle));
  const dx=(c*w+s*d)/2,dz=(s*w+c*d)/2;
  let best,score=Infinity;
  for(const r of layout.rows){
    if(r.depth<2*dz+4||layout.width<2*dx+4)continue;
    const pz=clamp(z,r.back+dz+2,r.front-dz-2);
    if(Math.abs(pz-z)<score){
      best={x:clamp(x,-layout.width/2+dx+2,layout.width/2-dx-2),z:pz,y:r.y,angle};
      score=Math.abs(pz-z);
    }
  }
  return best;
}
