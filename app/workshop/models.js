// Miniatures à l'échelle de l'atelier. Unités de scène en décimètres.
import * as T from "three";
import {RoundedBoxGeometry} from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import {mergeGeometries} from "three/examples/jsm/utils/BufferGeometryUtils.js";
import {shelfRows,windingRadius} from "./layout.js";
const TAU=Math.PI*2;
const vector=([x,y,z])=>new T.Vector3(x,y,z);
export function createModels(data,compact,night,canvas=()=>document.createElement("canvas")){
 const root=new T.Group(), targets=new Map(), units={},mats=new Map(),geos=new Map(),maps=new Map();
 function geometry(key,fn){if(!geos.has(key))geos.set(key,fn());return geos.get(key)}
 function texture(key,w,h,draw){
   if(maps.has(key))return maps.get(key);
   const cv=canvas();cv.width=w;cv.height=h;
   draw(cv.getContext("2d"),w,h);
   const t=new T.CanvasTexture(cv);t.colorSpace=T.SRGBColorSpace;t.anisotropy=4;maps.set(key,t);return t;
 }
 function mat(color,roughness=.54,metalness=.1,map=null){
   const key=[color,roughness,metalness,map?.uuid].join("_");
   if(!mats.has(key))mats.set(key,new T.MeshStandardMaterial({color,roughness,metalness,map}));
   return mats.get(key);
 }
 function glass(tint,opacity){
   const m=new T.MeshPhysicalMaterial({color:tint,roughness:.14,metalness:.18,transparent:true,opacity,depthWrite:false,side:T.DoubleSide});
   m.forceSinglePass=true;mats.set(m.uuid,m);return m;
 }
 const ink=mat("#202126",.42,.27), plastic=mat("#323439",.42,.2),dark=mat("#121419",.52,.11),
  graphite=mat("#55585c",.39,.36),steel=mat("#9ea4a7",.35,.61),alum=mat("#c9cdca",.29,.5),
  rim=mat("#494b4e",.36,.32),gold=mat("#b39054",.6,.38),white=mat("#f5f4ed",.34,.08),
  orange=mat("#ff5820",.4,.15),smoke=glass("#314151",.23),clear=glass("#6d7980",.19);
 const unlit=(key,c,map=null,alpha=1)=>{
   if(!mats.has(key))mats.set(key,new T.MeshBasicMaterial({color:c,map,transparent:!!map||alpha!==1,opacity:alpha,depthWrite:false}));
   return mats.get(key);
 };
 const light=unlit("led","#edf9ff"),green=unlit("green","#86ffc0");
 function group(parent,key,x=0,y=0,z=0){
   const g=new T.Group();g.position.set(x,y,z);parent.add(g);
   if(key){g.name=key;g.userData.pick=key;targets.set(key,g)}
   return g;
 }
 function unit(id,x,z,angle){
   const p=group(root,id,x,0,z);p.rotation.y=angle;units[id]=p;return p;
 }
 function mesh(p,g,m,x,y,z){
   const o=new T.Mesh(g,m);o.position.set(x,y,z);p.add(o);
   o.castShadow=!m.transparent&&!m.isMeshBasicMaterial;o.receiveShadow=!m.isMeshBasicMaterial;return o;
 }
 function box(p,m,w,h,d,x,y,z,r=0){
   const g=geometry("b"+[w,h,d,r],()=>r?new RoundedBoxGeometry(w,h,d,1,r):new T.BoxGeometry(w,h,d));
   return mesh(p,g,m,x,y,z);
 }
 function cyl(p,m,r,h,x,y,z,axis="x",segments=48){
   const o=mesh(p,geometry("c"+[r,h,segments],()=>new T.CylinderGeometry(r,r,h,segments)),m,x,y,z);
   if(axis==="x")o.rotation.z=-Math.PI/2;if(axis==="z")o.rotation.x=Math.PI/2;return o;
 }
 function ring(p,m,r,s,x,y,z,front=false){
   const o=mesh(p,geometry("t"+[r,s],()=>new T.TorusGeometry(r,s,6,56)),m,x,y,z);
   if(!front)o.rotation.y=Math.PI/2;return o;
 }
 function line(p,m,points,r=.021){
   const g=geometry("l"+[...points,r],()=>new T.TubeGeometry(new T.CatmullRomCurve3(points.map(vector)),36,r,7,false));
   return mesh(p,g,m,0,0,0);
 }
 function decal(p,key,w,h,x,y,z,draw){
   const t=texture(key,512,Math.max(32,Math.round(512*h/w)),draw);
   return mesh(p,geometry("p"+[w,h],()=>new T.PlaneGeometry(w,h)),unlit("label"+key,"#ffffff",t),x,y,z);
 }
 function print(p,str,w,h,x,y,z,color="#efefea"){
   return decal(p,str+color,w,h,x,y,z,(c,W,H)=>{
    c.font="bold "+Math.floor(H*.83)+"px Arial";c.fillStyle=color;c.textAlign="center";c.textBaseline="middle";
    c.fillText(str,W/2,H*.54,W);
   });
 }
 function shadow(p,w,d,x,z,o,y=.006){
   const tex=texture("contact",128,128,c=>{
     const g=c.createRadialGradient(64,64,5,64,64,64);
     for(const [a,b] of [[0,1],[.4,.85],[.71,.32],[1,0]])g.addColorStop(a,"rgba(255,255,255,"+b+")");
     c.fillStyle=g;c.fillRect(0,0,128,128);
   });
   const s=mesh(p,geometry("p"+[w,d],()=>new T.PlaneGeometry(w,d)),unlit("shadow"+o,"#221f1c",tex,o),x,y,z);
   s.rotation.x=-Math.PI/2;s.userData.decoration=true;s.renderOrder=-2;return s;
 }
 const winding=texture("fil",32,768,(c,w,h)=>{
   c.fillStyle="#fafafa";c.fillRect(0,0,w,h);
   for(let i=0;i<128;i++){c.fillStyle="#d6d6d6";c.fillRect(0,i*6,w,1);c.fillStyle="#fff";c.fillRect(0,i*6+1,w,1)}
   const grad=c.createLinearGradient(0,0,0,h);
   for(const [s,v] of [[0,.44],[.085,.06],[.35,0],[.88,.04],[1,.4]])grad.addColorStop(s,"rgba(0,0,0,"+v+")");
   c.fillStyle=grad;c.fillRect(0,0,w,h);
 });
 function spool(p,item,x,y,z,scale=1){
   const g=group(p,item.key,x,y,z);
   g.scale.setScalar(scale);
   const radius=windingRadius(item.volume);
   const shell=item.spool?.brand?.toLowerCase().includes("bambu")?mat("#d8d6cc",.48,.08):plastic;
   const body=mat(item.paint,.32,.1,winding);
   cyl(g,ink,.325,.69,0,0,0);
   if(item.volume>0)cyl(g,body,radius,.668,0,0,0,"x",64);
   if(item.volume==null)for(let n=-3;n<=3;n++)ring(g,body,.343,.023,n*.091,0,0);
   for(const side of [-1,1]){
     const a=side*.352;
     const flange=geometry("flange",()=>{
       const outer=new T.Shape();
       for(let j=0;j<=56;j++){const a=j/56*TAU;outer[j?"lineTo":"moveTo"](Math.cos(a),Math.sin(a))}
       const core=new T.Path();core.absarc(0,0,.225,0,TAU,true);outer.holes.push(core);
       for(let j=0;j<8;j++){
        const s=j*TAU/8+.047,e=(j+1)*TAU/8-.047;
        const arc=new T.Path();arc.absarc(0,0,.898,s,e,false);arc.absarc(0,0,.415,e,s,true);
        arc.closePath();outer.holes.push(arc);
       }
       const geo=new T.ExtrudeGeometry(outer,{depth:.046,bevelEnabled:false,curveSegments:8});
       geo.translate(0,0,-.023);geo.rotateY(Math.PI/2);return geo;
     });
     mesh(g,flange,shell,a,0,0);
     ring(g,shell,.988,.022,a,0,0);ring(g,shell,.38,.023,a+side*.022,0,0);
     cyl(g,dark,.228,.018,a,0,0);
     ring(g,rim,.238,.016,a+side*.031,0,0);
     for(let j=0;j<8;j++){
       const angle=j/8*TAU;
       cyl(g,dark,.024,.01,a+side*.024,.944*Math.sin(angle),.944*Math.cos(angle),"x",8);
     }
     if(item.volume>0){
       const face=geometry("f"+radius,()=>new T.RingGeometry(.332,Math.max(radius,.334),64));
       const cap=mesh(g,face,mat(item.paint,.48,.07),side*.335,0,0);
       cap.rotation.y=side*Math.PI/2;
     }
   }
   return g;
 }
 function feet(p,width,depth){
   for(const i of [-1,1])for(const j of [-1,1]){
     box(p,dark,.34,.12,.34,i*width,.065,j*depth,.04);
     shadow(p,.84,.83,i*width,j*depth,.36);
   }
 }
 // The enclosure is hollow. The tinted front reveals the bed, gantry, toolhead and PTFE line.
 function printer(p){
   feet(p,1.58,1.48);shadow(p,6.45,5.55,.14,0,.34);shadow(p,5.25,4.8,0,0,.43);
   const body=mat(night?"#646972":"#51545a",.39,.37),door=mat("#22252a",.24,.32),inside=mat("#191c20");
   box(p,plastic,3.98,.33,3.68,0,.245,0,.08);
   box(p,inside,3.72,4,.16,0,2.38,-1.7);
   for(const s of [-1,1]){
     box(p,body,.21,4.56,3.67,1.885*s,2.406,0,.064);
     box(p,dark,.11,3.78,3.2,1.76*s,2.326,-.13,.018);
     box(p,ink,.032,.87,1.67,2.001*s,3.79,-.36,.05);
     for(let k=0;k<11;k++)box(p,rim,.019,.022,1.44,2.021*s,3.43+k*.068,-.36);
     box(p,graphite,.032,4.12,.032,s*1.98,2.39,1.44,.01);
     for(const z of [-1.4,1.32]){
       cyl(p,steel,.045,3.52,s*1.55,2.19,z,"y",16);
       cyl(p,ink,.086,.22,s*1.55,.475,z,"y",12);
     }
     box(p,ink,.19,.16,3.26,s*1.5,3.53,-.01,.024);
     box(p,light,.037,.04,2.82,s*1.31,3.96,-.12);
   }
   box(p,body,3.97,.28,3.7,0,4.56,0,.057);
   box(p,dark,3.67,.06,3.3,0,4.713,-.02,.024);
   box(p,mat("#333940",.15,.42),3.49,.045,3.12,0,4.756,-.02,.022);
   box(p,body,3.88,.49,.25,0,4.46,1.774,.043);
   box(p,body,3.85,.265,.21,0,.26,1.81,.045);
   print(p,"Bambu Lab   X2D",1.14,.159,1.05,4.501,1.908);
   for(let n=0;n<3;n++)box(p,white,.052,n===1?.07:.112,.02,.304+n*.066,4.505,1.914);
   const screen=group(p,null,-1.02,4.57,2.016);screen.rotation.x=-.35;
   box(screen,dark,1.38,.817,.155,0,0,0,.073);
   decal(screen,"lcd",1.226,.671,0,0,.082,(c,w,h)=>{
     c.fillStyle="#101319";c.fillRect(0,0,w,h);
     c.beginPath();c.arc(145,h*.5,93,.7,TAU-.75);c.strokeStyle="#454b51";c.lineWidth=15;c.stroke();
     c.beginPath();c.arc(145,h*.5,93,.7,4.97);c.strokeStyle="#a5efbd";c.stroke();
     c.textAlign="center";c.font="bold 44px Arial";c.fillStyle="white";c.fillText("X2D",145,h*.56);
     for(let k=0;k<3;k++){
       c.fillStyle="#293239";c.fillRect(286,35+k*78,190,57);
       c.fillStyle=k===1?"#ff703c":"#fdfefe";c.fillRect(304,56+78*k,15,15);c.fillRect(342,56+78*k,100-13*k,11);
     }
   });
   box(p,ink,3.1,.188,2.82,0,1.35,.07,.058);
   box(p,steel,3.03,.06,2.75,0,1.467,.07,.023);
   box(p,gold,2.94,.04,2.7,0,1.523,.06,.02);
   box(p,gold,.67,.06,.22,0,1.507,1.467,.02);
   const engrave=mat("#c7ae79",.5,.4);
   for(let i=-6;i<=6;i++){
     box(p,engrave,.009,.006,2.55,i*.22,1.546,.05);
     box(p,engrave,2.83,.006,.009,0,1.546,i*.2+.05);
   }
   box(p,dark,3.19,.25,.19,0,3.536,.46,.046);
   for(const ht of [3.41,3.61])cyl(p,alum,.048,3.2,0,ht,.545);
   line(p,graphite,[[-1.42,3.77,-1.1],[-1.3,4.056,.13],[-.2,4.12,.41],[.36,3.84,.62]],.038);
   const h=group(p,null,.41,3.4,.77);
   box(h,graphite,.81,.76,.53,0,0,0,.096);
   box(h,plastic,.732,.697,.17,0,.012,.27,.078);
   cyl(h,ink,.25,.088,0,.033,.345,"z");
   ring(h,rim,.236,.026,0,.033,.393,true);
   for(let i=0;i<8;i++){const a=i*TAU/8;box(h,graphite,.061,.126,.024,.138*Math.sin(a),.033+.138*Math.cos(a),.405,.009).rotation.z=-a-.47}
   cyl(h,dark,.108,.045,0,.033,.424,"z");
   box(h,dark,.48,.19,.4,0,-.396,.02,.042);
   cyl(h,gold,.062,.157,.058,-.521,.086,"y");
   for(const s of [-1,1]){
     box(p,door,.115,3.88,.14,1.691*s,2.31,1.858,.028);
     box(p,door,3.464,.122,.138,0,2.31+s*1.87,1.865,.021);
     box(p,dark,.144,.34,.159,-1.752,2.31+s*1.45,1.889,.034);
   }
   box(p,smoke,3.26,3.64,.018,0,2.31,1.905).renderOrder=4;
   const glint=decal(p,"glint",3.25,3.6,0,2.313,1.928,(c,w,h)=>{
     const g=c.createLinearGradient(0,0,w,h*.73);
     for(const [x,a] of [[0,.17],[.37,.02],[.371,.082],[.49,.032],[.491,0],[.95,.015],[1,.075]])g.addColorStop(x,"rgba(230,239,250,"+a+")");
     c.fillStyle=g;c.fillRect(0,0,w,h);
   });glint.renderOrder=5;
   box(p,ink,.155,.62,.22,1.59,2.51,1.95,.039);
   box(p,alum,.09,.49,.14,1.57,2.53,2.069,.03);
   box(p,green,.139,.032,.03,1.528,.27,1.925,.009);
   const ext=data.extras.find(t=>t.spool&&t.slot==="Ext")||data.extras.find(t=>t.spool);
   if(ext){
     const roll=spool(p,ext,2.479,2.27,-.11,.965);
     cyl(roll,rim,.128,1,0,0,0);cyl(roll,steel,.12,.037,.502,0,0);
     line(p,mat(ext.paint,.4),[[2.56,2.88,-.15],[2.51,3.38,-1.275],[2.14,3.78,-1.9],[1.37,3.96,-1.96]],.024);
     shadow(p,1.7,2.31,2.44,-.16,.135);
   }
 }
 function ams(p){
   const count=data.channels.length;
   for(let unitIndex=0;unitIndex<count/4;unitIndex++){
     const a=group(p,null,0,0,unitIndex*3.48);
     feet(a,1.58,1.043);shadow(a,6.37,4.56,0,.04,.32);shadow(a,5.31,3.32,0,.05,.38);
     box(a,ink,4.13,.55,2.764,0,.34,0,.146);
     box(a,plastic,4.13,.545,2.764,0,.68,0,.137);
     box(a,dark,3.955,.35,2.52,0,.868,0,.1);
     box(a,graphite,3.85,.12,.13,0,1,-1.255,.039);
     for(let i=0;i<=4;i++)box(a,plastic,.07,.615,2.47,(i-2)*.951,1.128,0,.035);
     for(let i=0;i<4;i++){
       const item=data.channels[i+unitIndex*4],x=(i-1.5)*.95;
       const s=item.spool||item.signal?spool(a,item,x,1.771,-.1,.987):group(a,item.key,x,1.771,-.1);
       for(const z of [-.795,.624])cyl(a,steel,.119,.83,x,1.066,z);
       box(s,graphite,.706,.441,.351,0,-.543,1.168,.069).rotation.x=.19;
       box(s,ink,.54,.248,.18,0,-.53,1.349,.05);
       box(s,item.spool||item.signal?mat(item.paint,.34):rim,.366,.12,.22,0,-.42,1.393,.041);
       box(s,light,.161,.025,.023,0,-.569,1.446);
       if(item.spool||item.signal)line(s,mat(item.paint),[[0,0,.25],[0,.05,.96],[0,-.17,1.219],[0,-.46,1.293]],.022);
       print(a,item.label,.218,.153,x,.66,1.396);
     }
     box(a,dark,4.011,.302,.109,0,.307,1.35,.044);
     print(a,"Bambu Lab    AMS",1.093,.157,0,.318,1.42);
     for(const s of [-1,1]){
       box(a,rim,.25,.086,.15,s*1.756,.894,1.349,.027);
       box(a,clear,.033,.886,2.48,2.015*s,1.28,-.04,.015).renderOrder=3;
       box(a,ink,.102,.105,2.51,s*2.013,1.707,-.033,.042);
       box(a,plastic,.147,.871,.133,s*2.001,1.272,-1.266,.049);
     }
     // Couvercle fumé relevé pour garder les quatre emplacements accessibles.
     const lid=group(a,null,0,1.12,-1.296);lid.rotation.x=-1.076;
     cyl(lid,ink,.102,4.002,0,.02,0);
     box(lid,clear,4.02,.045,2.568,0,.02,1.28,.022).renderOrder=3;
     for(const s of [-1,1])box(lid,plastic,.086,.115,2.64,s*2,.021,1.3,.04);
     box(lid,ink,4.097,.126,.122,0,.02,2.578,.057);
     box(lid,graphite,.763,.083,.176,0,.121,2.571,.036);
     box(lid,smoke,3.99,.53,.058,0,.291,2.55,.023);
     for(const i of [-1,1])box(lid,ink,.08,.56,.105,i*1.991,.266,2.553,.036);
   }
 }
 function shelf(p){
   const rows=shelfRows(data.rack.length),height=.38+rows*2.24;
   const brushed=mat("#a7a9a7",.44,.54),rails=mat("#383a3b",.48,.52);
   const ply=texture("oak",512,64,(c,w,h)=>{
     c.fillStyle="#daa873";c.fillRect(0,0,w,h);
     for(let i=0;i<55;i++){c.fillStyle=i%3?"#ffefcc20":"#66390824";c.fillRect(i*163%460,i*133%64,50+i*3,1)}
   });
   const wood=mat("#f8f6f1",.64,.02,ply);
   shadow(p,9,4.14,.05,0,.26);shadow(p,7.53,2.97,0,.03,.24);
   for(const s of [-1,1])for(const z of [-.91,.91]){
     const x=s*3.157;
     box(p,rails,.116,height,.14,x,height/2+.033,z,.023);
     box(p,dark,.195,.133,.188,x,.08,z,.024);
     box(p,graphite,.16,.08,.18,x,height+.057,z,.021);
     shadow(p,.62,.64,x,z,.4);
     for(let i=0;i<rows*4;i++)cyl(p,dark,.022,.015,x,.53+i*.53,z+.072,"z",8);
   }
   for(let r=0;r<rows;r++){
     const base=.202+r*2.24;
     box(p,rails,6.304,.112,1.879,0,base,0,.035);
     box(p,wood,6.22,.119,1.975,0,base+.095,0,.022);
     for(const side of [-1,1]){
       box(p,brushed,.083,.107,1.914,side*3.157,base+1.317,0,.019);
       cyl(p,rails,.058,6.257,0,base+.34,.636*side);
     }
     box(p,rails,6.313,.113,.09,0,base+1.038,-.928,.014);
     for(let j=0;j<7;j++){
       const k=(rows-1-r)*7+j,x=(j-3)*.875;
       const item=data.rack[k];
       if(!item)continue;
       spool(p,item,x,base+1.192,0,.986);
       shadow(p,1.3,1.758,x,.015,.42,base+.156);
     }
   }
   for(const s of [-1,1])box(p,rails,6.4,.093,.132,0,height-.15,s*.91,.021);
   box(p,wood,6.514,.122,2.081,0,height-.06,0,.032);
   box(p,orange,.39,.118,.053,2.77,.298,1.005,.014);
   for(const s of [-1,1])box(p,rails,.1,.132,1.84,s*3.145,height-.15,0,.023);
 }
 if(compact==="portrait"){
   shelf(unit("shelf",.55,-7.3,-.17));
   printer(unit("printer",-1.13,.25,-.36));
   ams(unit("ams",1.77,7.65,.18));
 }else if(compact){
   printer(unit("printer",-3.14,-1.26,-.33));
   shelf(unit("shelf",3.65,-1.68,.321));
   ams(unit("ams",-1.08,5.17,.11));
 }else{
   printer(unit("printer",-.96,-.69,-.39));
   ams(unit("ams",-6.16,.94,.33));
   shelf(unit("shelf",5.81,.055,-.29));
 }
 root.updateMatrixWorld(true);
 // Un appel de rendu par matériau et par élément sélectionnable.
 for(const node of targets.values()){
   const sets=new Map();
   const collect=o=>{
    for(const c of o.children){
     if(c.userData.pick)continue;
     if(c.isMesh&&!c.material.transparent&&!c.material.isMeshBasicMaterial){
       if(!sets.has(c.material))sets.set(c.material,[]);
       sets.get(c.material).push(c);
     }else collect(c);
    }
   };collect(node);
   const inv=node.matrixWorld.clone().invert();
   for(const [m,meshes] of sets){
     if(meshes.length<2)continue;
     const geoms=meshes.map(o=>{
       const g=o.geometry.index?o.geometry.toNonIndexed():o.geometry.clone();
       return g.applyMatrix4(inv.clone().multiply(o.matrixWorld));
     });
     const merged=mergeGeometries(geoms);
     if(merged){for(const o of meshes)o.removeFromParent();geos.set(merged.uuid,merged);mesh(node,merged,m,0,0,0)}
     for(const g of geoms)g.dispose();
   }
 }
 root.updateMatrixWorld(true);
 return {root,targets,units,dispose(){
  for(const g of geos.values())g.dispose();
  for(const m of mats.values())m.dispose();
  for(const t of maps.values())t.dispose();
 }};
}
