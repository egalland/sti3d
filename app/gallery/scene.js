import * as T from "three";
import {arrange,clamp,placement} from "../gallery.js";
import {rasterizer} from "../workshop/software.js";
import {buildRoom,contact,makePiece} from "./decor.js";

const key="strate.gallery.layout.1";
const vec=(x=0,y=0,z=0)=>new T.Vector3(x,y,z);
const initial={yaw:.22,pitch:.68};
export function mountGallery(canvas,data,ui){
  const scene=new T.Scene(),camera=new T.OrthographicCamera(-1,1,1,-1,.1,100000);
  const layout=arrange(data.pieces);
  const architecture=new T.Group();scene.add(architecture);
  const {W,D,H,back,left,sun}=buildRoom(architecture,layout);
  // Keep the lights when inspecting a single object outside its surroundings.
  for(const light of [...architecture.children].filter(c=>c.isLight))scene.add(light);
  const context=canvas.getContext("webgl2",{alpha:true,antialias:true});
  const renderer=context?new T.WebGLRenderer({canvas,context,alpha:true,antialias:true}):null;
  const cpu=renderer?null:rasterizer(canvas);
  if(renderer){
    renderer.shadowMap.enabled=true;renderer.shadowMap.type=T.PCFSoftShadowMap;
    renderer.shadowMap.autoUpdate=false;renderer.shadowMap.needsUpdate=true;
    renderer.setPixelRatio(Math.min(2,window.devicePixelRatio||1));
  }
  const shadow=contact(),items=new Map(),hits=[];
  const ray=new T.Raycaster(),ndc=new T.Vector2(),target=vec(),up=vec(0,1,0);
  let frame=0,dead=false,settle,sequence=0,anim=0,width=1,height=1,span=1,autoFit=true;
  let {yaw,pitch}=initial,selection=null,solo=false,drag=null,mode="auto",hovered=null;
  const listeners=new AbortController(), pointers=new Map();
  let edits={};
  try{const saved=JSON.parse(localStorage.getItem(key));if(saved&&typeof saved==="object"&&!Array.isArray(saved))edits=saved}catch{}
  const refresh=()=>{if(dead)return;cpu?.clear();render()};
  for(const p of data.pieces){
    const item=makePiece(p,shadow,refresh);items.set(p.id,item);
    const [w,d,h]=p.dims;
    item.bounds=new T.Box3(vec(-w/2,0,-d/2),vec(w/2,h,d/2));
    scene.add(item.root);hits.push(...item.g.children);
    const pos=edits[p.id];
    const placed=Array.isArray(pos)&&pos.length===3&&pos.every(Number.isFinite)&&placement(layout,p,...pos);
    setPosition(item,placed||layout.positions.get(p.id));
  }
  function setPosition(item,pos){
    const {x,y,z,angle}=pos;
    item.root.position.set(x,y+.12,z);item.root.rotation.y=angle;
    if(renderer)renderer.shadowMap.needsUpdate=true;
  }
  function write(){
    try{localStorage.setItem(key,JSON.stringify(edits));ui.edited(true)}
    catch{ui.notify("Positions non enregistrées sur ce navigateur.")}
  }
  function save(item){
    const {position:p,rotation:r}=item.root;
    edits[item.piece.id]=[p.x,p.z,r.y];write();
  }
  const ring= new T.Mesh(new T.RingGeometry(.97,1,64),new T.MeshBasicMaterial({color:0xff5220,side:T.DoubleSide}));
  scene.add(ring);ring.rotation.x=-Math.PI/2;ring.visible=false;
  function choose(piece){
    selection=piece?items.get(piece.id):null;
    ui.select(piece);
    if(!selection&&solo)overview();
    render();
  }
  function cameraMatrix(){
    const dist=Math.max(W,D,H)*3;
    camera.position.copy(target).addScaledVector(vec(Math.sin(yaw)*Math.cos(pitch),Math.sin(pitch),Math.cos(yaw)*Math.cos(pitch)),dist);
    camera.lookAt(target);camera.right=span*width/height/2;camera.left=-camera.right;
    camera.top=span/2;camera.bottom=-span/2;camera.updateProjectionMatrix();camera.updateMatrixWorld();
  }
  function draw(){
    frame=0;if(dead)return;
    cameraMatrix();
    back.visible=Math.cos(yaw)>0&&pitch<1.53;left.visible=Math.sin(yaw)>-.03&&pitch<1.53;
    if(selection&&!solo){
      const [x,z]=selection.piece.dims;
      ring.visible=true;ring.position.copy(selection.root.position);ring.position.y+=.8;
      ring.scale.set(x*.69+8,z*.69+8,1);ring.rotation.order="YXZ";ring.rotation.y=selection.root.rotation.y;
    }else ring.visible=false;
    const px=height/span;
    const unit=[1,2,5,10,20,50,100,200,500,1000,2000,5000].find(x=>x*px>=41)||5000;
    ui.scale(unit,unit*px);
    if(renderer)renderer.render(scene,camera);
    else cpu.draw(scene,camera,width,height,!!drag||!!anim);
  }
  function render(){if(!dead&&!frame)frame=requestAnimationFrame(draw)}
  function reset(){
    autoFit=true;anim=0;
    const flat=pitch>1.53,c=Math.abs(Math.cos(yaw)),s=Math.abs(Math.sin(yaw));
    const a=flat?0:H,b=flat?0:Math.cos(pitch);
    const w=W*c+D*s+52,h=(W*s+D*c)*Math.sin(pitch)+(a+54)*b;
    span=Math.max(h*1.10,w*height/width*1.07);
    target.set(0,flat?0:H*.45,0);render();
  }
  function resize(){
    width=Math.max(1,canvas.clientWidth);height=Math.max(1,canvas.clientHeight);
    renderer?.setSize(width,height,false);
    if(autoFit)reset();else if(solo)focus(selection.piece,false);else render();
  }
  const observer=new ResizeObserver(resize);observer.observe(canvas);resize();
  function restore(){
    solo=false;ui.solo(false);architecture.visible=true;
    for(const it of items.values()){it.root.visible=true;it.root.children[1].visible=true}
    if(renderer)renderer.shadowMap.needsUpdate=true;
  }
  function overview(plan=false){
    restore();yaw=plan?0:initial.yaw;pitch=plan?Math.PI/2-.0001:initial.pitch;reset();
  }
  function focus(piece,animate=true){
    if(!piece)return;
    choose(piece);
    const [w,d,h]=piece.dims;
    autoFit=false;
    if(solo)for(const it of items.values()){
      it.root.visible=it===selection;it.root.children[1].visible=false;
      if(renderer)renderer.shadowMap.needsUpdate=true;
    }
    const to=selection.root.position.clone();to.y+=h/2;
    const size=Math.max(9,Math.hypot(w,d,h)*(solo?1.32:1.75)*Math.max(1,height/width));
    const from=target.clone(),old=span,start=performance.now();
    const id=anim=++sequence;
    function tick(now){
      if(dead||anim!==id)return;
      const t=animate&&renderer&&!matchMedia("(prefers-reduced-motion: reduce)").matches?clamp((now-start)/330,0,1):1;
      const f=1-(1-t)**3;
      span=old+(size-old)*f;target.lerpVectors(from,to,f);render();
      if(t<1)requestAnimationFrame(tick);else anim=0;
    }
    tick(start);
  }
  function isolate(){
    if(!selection)return;
    if(solo){restore();focus(selection.piece);return}
    solo=true;architecture.visible=false;ui.solo(true);
    pitch=.48;yaw=.35;focus(selection.piece);
  }
  function rotate(){
    if(!selection)return;
    if(solo){yaw+=Math.PI/4;render();return}
    const {position:p,rotation:r}=selection.root;
    const to=placement(layout,selection.piece,p.x,p.z,r.y+Math.PI/4);
    if(!to)return ui.notify("Pas assez de profondeur pour cette rotation.");
    setPosition(selection,to);save(selection);render();
  }
  function point(e){
    const rect=canvas.getBoundingClientRect();return new T.Vector2(e.clientX-rect.left,e.clientY-rect.top);
  }
  function shoot(p){
    ndc.set(2*p.x/width-1,1-2*p.y/height);ray.setFromCamera(ndc,camera);
  }
  function pick(p){
    if(solo)return null;
    shoot(p);
    const hit=ray.intersectObjects(hits,false)[0];
    if(hit)return hit.object.parent.userData.piece;
    // Prefer a real triangle, then use a small screen-space tolerance for thin parts.
    const extra=Math.min(9,4*span/height);
    const box=new T.Box3(),local=new T.Ray(),inverse=new T.Matrix4(),point=vec();
    let closest=null,distance=Infinity;
    for(const it of items.values()){
      box.copy(it.bounds).expandByScalar(extra);
      local.copy(ray.ray).applyMatrix4(inverse.copy(it.root.matrixWorld).invert());
      if(!local.intersectBox(box,point))continue;
      const d=point.distanceToSquared(local.origin);
      if(d<distance){distance=d;closest=it.piece}
    }
    return closest;
  }
  function onPlane(pt,y){
    shoot(pt);return ray.ray.intersectPlane(new T.Plane(up,-y),vec());
  }
  function zoom(factor,pt){
    autoFit=false;anim=0;
    const before=span;span=clamp(span*factor,4,Math.max(W,D,H)*3.2);
    if(pt&&!solo)pan(pt.x-width/2,pt.y-height/2,span-before);
    render();
  }
  function pan(dx,dy,scale=span){
    target.addScaledVector(vec().setFromMatrixColumn(camera.matrixWorld,0),-dx*scale/height)
      .addScaledVector(vec().setFromMatrixColumn(camera.matrixWorld,1),dy*scale/height);
  }
  const pinch=()=>{const [a,b]=pointers.values();return {size:a.distanceTo(b),mid:a.clone().lerp(b,.5)}};
  function down(e){
    if(e.button>2)return;
    e.preventDefault();canvas.focus({preventScroll:true});canvas.setPointerCapture(e.pointerId);
    anim=0;hovered=null;ui.hover(null);const pt=point(e);pointers.set(e.pointerId,pt);
    if(pointers.size>1){
      if(drag?.type==="move"&&drag.moved)save(drag.item);
      drag={type:"pinch",...pinch()};return;
    }
    const p=pick(pt);
    const type=solo?"orbit":e.button||e.shiftKey||mode==="pan"?"pan":p&&mode==="auto"?"move":"orbit";
    drag={type,last:pt,start:pt,clicked:p,moved:false};canvas.style.cursor="grabbing";
    if(type==="move"){
      choose(p);
      const origin=selection.root.position.clone();
      drag.origin=origin;drag.touch=onPlane(pt,origin.y);drag.item=selection;
    }
  }
  function move(e){
    const pt=point(e);
    if(!drag){
      const p=pick(pt);hovered=p;
      canvas.style.cursor=p&&mode==="auto"?"move":"grab";
      ui.hover(p,pt.x,pt.y);return;
    }
    if(!pointers.has(e.pointerId))return;
    pointers.set(e.pointerId,pt);
    if(drag.type==="pinch"){
      if(pointers.size<2)return;
      const {mid,size}=pinch();
      if(!solo)pan(mid.x-drag.mid.x,mid.y-drag.mid.y);
      if(size>4&&drag.size>4)zoom(drag.size/size);
      drag={type:"pinch",size,mid};return;
    }
    if(!drag.moved&&drag.start.distanceTo(pt)<3)return;
    drag.moved=true;autoFit=false;
    const dx=pt.x-drag.last.x,dy=pt.y-drag.last.y;drag.last=pt;
    if(drag.type==="move"){
      const {origin,touch,item}=drag;
      const pos=onPlane(pt,origin.y).sub(touch).add(origin);
      const p=placement(layout,item.piece,pos.x,pos.z,item.root.rotation.y);
      if(p)setPosition(item,p);
    }else if(drag.type==="pan")pan(dx,dy);
    else {yaw-=dx*.007;pitch=clamp(pitch+dy*.006,solo?-1.56:.12,1.5707)}
    render();
  }
  function upEvent(e){
    pointers.delete(e.pointerId);
    if(!drag||pointers.size)return;
    if(drag.type==="move"&&drag.moved)save(drag.item);
    else if(!drag.moved&&drag.type==="orbit"&&!solo)choose(drag.clicked);
    canvas.style.cursor="grab";drag=null;render();
  }
  function listen(name,callback,options){canvas.addEventListener(name,callback,{...options,signal:listeners.signal})}
  listen("pointerdown",down);listen("pointermove",move);listen("pointerup",upEvent);listen("pointercancel",upEvent);
  listen("lostpointercapture",upEvent);
  listen("pointerleave",()=>{hovered=null;ui.hover(null)});
  listen("contextmenu",e=>e.preventDefault());
  listen("dblclick",e=>{const piece=pick(point(e));if(piece)focus(piece);else overview()});
  listen("wheel",e=>{
    e.preventDefault();zoom(Math.exp(clamp(e.deltaY*(e.deltaMode ? .04 : .0014),-.65,.65)),point(e));
    if(cpu){clearTimeout(settle);settle=setTimeout(render,160)}
  },{passive:false});
  listen("keydown",e=>{
    if(e.key==="Escape"){if(solo)overview();else choose(null)}
    else if(e.key==="Enter")focus(hovered||selection?.piece);
    else if(e.key==="+"||e.key==="=")zoom(.74);
    else if(e.key==="-")zoom(1.35);
    else if(e.key==="0")overview();
    else if(e.key==="r")rotate();
    else if(e.key.startsWith("Arrow")){
      const x=Number(e.key==="ArrowRight")-Number(e.key==="ArrowLeft");
      const y=Number(e.key==="ArrowDown")-Number(e.key==="ArrowUp");
      autoFit=false;
      if(selection&&!solo&&!e.shiftKey){
        const {position:p,rotation:r}=selection.root;
        const to=placement(layout,selection.piece,p.x+x*5,p.z+y*5,r.y);
        if(to){setPosition(selection,to);save(selection)}
      }else{yaw+=x*.12;pitch=clamp(pitch+y*.12,solo?-1.56:.12,1.5707)}
      render();
    }else return;
    e.preventDefault();
  });
  return {focus,choose,overview,zoom,rotate,isolate,mode(m){mode=m},
    reset(){
      for(const [id,it] of items)setPosition(it,layout.positions.get(id));
      edits={};write();overview();
    },
    destroy(){
      dead=true;cancelAnimationFrame(frame);clearTimeout(settle);listeners.abort();observer.disconnect();
      scene.traverse(o=>{o.geometry?.dispose();o.material?.map?.dispose();o.material?.dispose()});
      sun.shadow.dispose();renderer?.dispose();cpu?.clear();
    }
  };
}
