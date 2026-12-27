import * as T from "three";
import {createModels} from "./models.js";

const clamp=(x,a,b)=>Math.max(a,Math.min(x,b));
const targetKey=obj=>obj.userData.pick||obj.parent&&targetKey(obj.parent);
const vec=(x=0,y=0,z=0)=>new T.Vector3(x,y,z);
const lerp=(a,b,t)=>a+(b-a)*t;
const keys=["printer","ams","shelf"];
const reduced=()=>window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export async function makeWorkshop(host,events){
 const canvas=document.createElement("canvas");
 canvas.className="ws-canvas";canvas.setAttribute("role","img");
 canvas.setAttribute("aria-label","Atelier en trois dimensions. Utilise les flèches pour tourner, + ou − pour zoomer, 0 pour recentrer.");
 canvas.tabIndex=0;
 const scene=new T.Scene(),camera=new T.OrthographicCamera(-1,1,1,-1,.1,140);
 const ray=new T.Raycaster(),ndc=new T.Vector2();
 let renderer,software,raf,observer,disposed=false,model,dataset,compact,night,selection,focus="all",visible=true;
 let width=0,height=0,phi=.31,theta=0,zoom=1,drag,dragging=false,hover="",animation,layout;
 const gl=canvas.getContext("webgl2",{alpha:true,antialias:true,powerPreference:"low-power"});
 if(gl){
   renderer=new T.WebGLRenderer({canvas,alpha:true,antialias:true,context:gl});
   renderer.setClearColor(0,0);
   renderer.shadowMap.enabled=true;renderer.shadowMap.type=T.PCFSoftShadowMap;
   renderer.shadowMap.autoUpdate=false;
   scene.add(new T.HemisphereLight("#ffffff","#dbcab3",1.56));
   const key=new T.DirectionalLight("#fff5e8",2.32);key.position.set(-6.3,11.4,6);
   key.castShadow=true;
   const size=Math.min(2048,renderer.capabilities.maxTextureSize);
   key.shadow.mapSize.set(size,size);key.shadow.normalBias=.019;key.shadow.bias=-.00032;key.shadow.radius=4;
   Object.assign(key.shadow.camera,{left:-10,right:10,top:9,bottom:-9,near:.1,far:35});key.shadow.camera.updateProjectionMatrix();scene.add(key);
   const fill=new T.DirectionalLight("#e3ecff",1.05);fill.position.set(6,5,-4);scene.add(fill);
   const strip=new T.DirectionalLight("#f4f9ff",.46);strip.position.set(3.2,2,7);scene.add(strip);
   const ground=new T.Mesh(new T.PlaneGeometry(90,90),new T.ShadowMaterial({opacity:.088,color:"#292420",depthWrite:false}));
   ground.rotation.x=-Math.PI/2;ground.position.y=-.018;ground.receiveShadow=true;ground.renderOrder=-5;scene.add(ground);
 }else{
   const {rasterizer}=await import("./software.js");
   software=rasterizer(canvas);
 }
 host.appendChild(canvas);
 function dimensions(){
    const node=focus==="all"?model.root:model.units[focus];
    const bbox=new T.Box3();
    node.traverse(o=>{
      if(!o.geometry||o.userData.decoration)return;
      if(!o.geometry.boundingBox)o.geometry.computeBoundingBox();
      bbox.union(o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld));
    });
    const center=bbox.getCenter(vec()), size=bbox.getSize(vec());
    const pitch=focus==="all"?(compact==="portrait"?.68:compact?.548:.305):focus==="ams"?.485:.242;
    const angle=focus==="all"?0:model.units[focus].rotation.y+(focus==="printer"?.46:focus==="shelf"?.205:.12);
    const inset=Math.min(height*.35,compact?112:129);
    const diameter=Math.max(size.y*Math.cos(pitch)+size.z*Math.sin(pitch),
      (size.x*Math.abs(Math.cos(angle))+size.z*Math.abs(Math.sin(angle)))*(height-inset)/width*(compact?1.043:1.123));
    const fit=diameter*height/(height-inset);
    return {center,fit,pitch,angle};
 }
 function render(){
    raf=0;if(!model||!width||!height||disposed||!visible)return;
    const delta=performance.now();
    if(animation){
      const t=clamp((delta-animation.start)/animation.ms,0,1),k=1-(1-t)**3;
      phi=lerp(animation.phi,layout.pitch,k);theta=lerp(animation.theta,layout.angle,k);
      zoom=lerp(animation.zoom,1,k);
      if(t===1)animation=null;
    }
    const half=layout.fit/zoom/2,c=layout.center;
    Object.assign(camera,{top:half,bottom:-half,left:-half*width/height,right:half*width/height});
    camera.position.set(c.x+44*Math.sin(theta)*Math.cos(phi),c.y+44*Math.sin(phi),c.z+44*Math.cos(theta)*Math.cos(phi));
    camera.lookAt(c);camera.updateProjectionMatrix();camera.updateMatrixWorld(true);
    if(renderer)renderer.render(scene,camera);
    else software.draw(model.root,camera,width,height,!!(animation||dragging));
    const labels={};
    for(const key of keys){
      const unit=model.units[key];
      const pt=vec(...(key==="printer"?[.12,2.38,1.98]:key==="ams"?[0,.43,1.48]:[0,.22,1.09]));
      unit.localToWorld(pt).project(camera);
      labels[key]=[(pt.x+1)*width/2,(1-pt.y)*height/2];
    }
    events.project(labels,zoom,dragging||Math.abs(theta-layout.angle)>.06||Math.abs(phi-layout.pitch)>.05);
    if(animation)invalidate();
 }
 function invalidate(){
   if(!raf&&!disposed&&visible)raf=requestAnimationFrame(render);
 }
 function adjustFocus(reset){
    if(!model||!width)return;
    for(const k of keys)model.units[k].visible=focus==="all"||focus===k;
    if(renderer)renderer.shadowMap.needsUpdate=true;
    layout=dimensions();
    if(reset){
       if(reset==="smooth"&&renderer&&!reduced()){
         animation={start:performance.now(),ms:420,theta:layout.angle+clamp(theta-layout.angle,-.43,.43),
           phi:clamp(phi,layout.pitch-.165,layout.pitch+.165),zoom:clamp(zoom,.82,1.58)};
       }else{animation=null;theta=layout.angle;phi=layout.pitch;zoom=1}
    }
    invalidate();
 }
 function build(reset){
   if(!dataset||!width)return;
   if(model){scene.remove(model.root);model.dispose()}
   model=createModels(dataset,compact,night);scene.add(model.root);
   if(software)software.clear();
   hover="";tint();adjustFocus(reset);
 }
 function resize(){
    width=host.clientWidth;height=host.clientHeight;
    if(!width||!height)return;
    if(renderer){
      renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,2,2000/width));
      renderer.setSize(width,height,false);
    }
    const next=width/height<.69?"portrait":width/height<1.46;
    if(compact!==next){compact=next;build(true)}else adjustFocus(false);
 }
 function hit(x,y){
    if(!model||dragging)return "";
    const r=canvas.getBoundingClientRect();
    ndc.set(((x-r.x)/r.width)*2-1,1-((y-r.y)/r.height)*2);
    ray.setFromCamera(ndc,camera);
    const objs=keys.map(k=>model.units[k]).filter(p=>p.visible);
    for(const {object} of ray.intersectObjects(objs,true)){
      if(object.userData.decoration||object.material.transparent)continue;
      const k=targetKey(object);
      if(k)return k;
    }
    return "";
 }
 function over(k,x,y){
   const b=canvas.getBoundingClientRect();
   if(k!==hover){
     hover=k;canvas.style.cursor=hover?"pointer":"grab";
     tint();
   }
   events.over(k,x-b.x,y-b.y);
 }
 function tint(){
   if(!model)return;
   for(const [id,g] of model.targets){
     if(keys.includes(id))continue;
     const on=selection===id||hover===id;
     if(g.userData.original==null)g.userData.original=g.position.y;
     const offset=on?.105:0;
     if(g.position.y===g.userData.original+offset)continue;
     g.position.y=g.userData.original+offset;
     g.updateMatrixWorld(true);
     invalidate();
   }
 }
 function down(e){
    if(!e.isPrimary||e.button!==0)return;
    drag={x:e.clientX,y:e.clientY,a:theta,p:phi,id:e.pointerId};
    canvas.setPointerCapture(e.pointerId);
 }
 let moveFrame=0;
 function move(e){
    const x=e.clientX,y=e.clientY;
    if(drag){
     if(drag.id!==e.pointerId)return;
     const dx=x-drag.x,dy=y-drag.y;
     if(!dragging&&Math.hypot(dx,dy)<5)return;
     if(!dragging){dragging=true;animation=null;over("",x,y);canvas.style.cursor="grabbing"}
     theta=drag.a-dx*4.8/width;phi=clamp(drag.p+dy*2/height,.065,1.34);invalidate();
    }else if(e.pointerType!=="touch"){
     cancelAnimationFrame(moveFrame);
     moveFrame=requestAnimationFrame(()=>{if(!drag&&!disposed)over(hit(x,y),x,y)});
    }
 }
 function up(e){
   if(!drag||e.pointerId!==drag.id)return;
   if(canvas.hasPointerCapture(e.pointerId))canvas.releasePointerCapture(e.pointerId);
   drag=null;
   if(e.type==="pointerup"&&!dragging){
     const key=hit(e.clientX,e.clientY);
     over("",0,0);events.pick(key);
   }
   dragging=false;canvas.style.cursor="grab";invalidate();
 }
 function changeZoom(n){
   animation=null;zoom=clamp(zoom*n,.72,2.15);invalidate();
 }
 function keyDown(e){
    if(!["ArrowLeft","ArrowRight","ArrowUp","ArrowDown","0","+","-","=","Escape"].includes(e.key))return;
    if(e.ctrlKey||e.altKey||e.metaKey)return;
    e.preventDefault();animation=null;
    if(e.key==="Escape")events.escape();
    else if(e.key==="0")adjustFocus("smooth");
    else if(e.key==="+"||e.key==="="||e.key==="-")changeZoom(e.key==="-"?.85:1.18);
    else{
      theta+=e.key==="ArrowLeft"?-.16:e.key==="ArrowRight"?.16:0;
      phi=clamp(phi+(e.key==="ArrowUp"?.12:e.key==="ArrowDown"?-.12:0),.065,1.34);
      invalidate();
    }
 }
 function leave(){cancelAnimationFrame(moveFrame);if(!drag)over("",0,0)}
 const actions={pointerdown:down,pointermove:move,pointerup:up,pointercancel:up,pointerleave:leave,keydown:keyDown};
 for(const [type,fn] of Object.entries(actions))canvas.addEventListener(type,fn);
 observer=new ResizeObserver(resize);observer.observe(host);resize();
 const intersection=new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;if(visible)invalidate()});
 intersection.observe(host);
 return {
   update(d,n){dataset=d;night=n;build(!model)},
   focus(id){
     const changed=focus!==id;
     focus=id;hover="";tint();
     if(changed)zoom=.89;
     adjustFocus("smooth");events.over("",0,0);
   },
   highlight(k){selection=k;tint()},
   reset(){adjustFocus("smooth")},
   zoom:changeZoom,
   dispose(){
     disposed=true;cancelAnimationFrame(raf);cancelAnimationFrame(moveFrame);observer.disconnect();intersection.disconnect();
     for(const [type,fn] of Object.entries(actions))canvas.removeEventListener(type,fn);
     model?.dispose();canvas.remove();
     if(renderer){
       scene.traverse(o=>{if(o.isLight)o.shadow?.dispose();if(o.material?.isShadowMaterial){o.geometry.dispose();o.material.dispose()}});
       renderer.dispose();renderer.forceContextLoss();
     }
   }
 };
}
