import * as T from "three";
import {fox,letters,logoWidth,logoHeight,textX,textY,textScale} from "../brand.js";
import {fileUrl} from "../data.js";

function texture(w,h,paint){
  const c=document.createElement("canvas");c.width=w;c.height=h;
  paint(c.getContext("2d"),w,h);
  const t=new T.CanvasTexture(c);t.colorSpace=T.SRGBColorSpace;t.anisotropy=4;
  return t;
}
function mesh(parent,geo,material,x,y,z,cast=false){
  const m=new T.Mesh(geo,material);
  m.position.set(x,y,z);m.castShadow=cast;m.receiveShadow=true;parent.add(m);return m;
}
function box(g,w,h,d,x,y,z,color,cast=false){
  return mesh(g,new T.BoxGeometry(w,h,d),new T.MeshStandardMaterial({color}),x,y,z,cast);
}
function panel(g,w,h,map,x,y,z){
  return mesh(g,new T.PlaneGeometry(w,h),new T.MeshBasicMaterial({map,transparent:true,side:T.DoubleSide}),x,y,z);
}
function brand(){
  return texture(1536,256,(ctx,w,h)=>{
    const scale=(h-8)/logoHeight;
    ctx.translate((w-logoWidth*scale)/2,4);
    ctx.scale(scale,scale);
    function paint(paths){
      for(const [fill,d] of paths){
        ctx.fillStyle=fill==="currentColor"?"#233634":fill;
        ctx.fill(new Path2D(d));
      }
    }
    paint(fox);
    ctx.translate(textX,textY);ctx.scale(textScale,textScale);
    paint(letters);
  });
}

function plant(parent,x,y,z){
  const g=new T.Group();g.position.set(x,y,z);parent.add(g);
  mesh(g,new T.CylinderGeometry(56,44,103,30),new T.MeshStandardMaterial({color:0xb35329}),0,51,0,true);
  mesh(g,new T.CylinderGeometry(59,59,12,30),new T.MeshStandardMaterial({color:0xe6783c}),0,94,0,true);
  mesh(g,new T.CylinderGeometry(53,53,4,30),new T.MeshStandardMaterial({color:0x493829}),0,103,0);
  for(let i=0;i<19;i++){
    const a=2.4*i,r=18+i*3;
    const leaf=mesh(g,new T.SphereGeometry(1,10,8),new T.MeshStandardMaterial({color:[0x306849,0x538351,0x808d40,0x195143][i%4]}),r*Math.sin(a),177-i*2.7,r*Math.cos(a),true);
    leaf.scale.set(21,102-i*1.7,7);
    leaf.rotation.order="YXZ";leaf.rotation.set(.21+i*.055,a,0);
  }
}
function glass(){
  return texture(512,512,(c,w,h)=>{
    const g=c.createLinearGradient(0,0,0,h);
    g.addColorStop(0,"#acd4e1");g.addColorStop(.64,"#fdf5db");g.addColorStop(1,"#b5c2a8");c.fillStyle=g;c.fillRect(0,0,w,h);
    c.fillStyle="#ffffed";c.beginPath();c.arc(310,157,49,0,Math.PI*2);c.fill();
    for(let i=0;i<3;i++){
      c.fillStyle=["#bbc8ad","#88ab99","#577e72"][i];
      c.beginPath();c.moveTo(0,h);
      for(let j=0;j<=w;j+=4)c.lineTo(j,h*.63+i*73+Math.sin(j*.012+i*2.7)*53+Math.sin(j*.026+i)*9);
      c.lineTo(w,h);c.fill();
    }
  });
}

export function buildRoom(scene,layout){
  const {rows,width:w,depth:d}=layout,W=w+312,D=d+190;
  const H=Math.max(500,(rows[0]?.y||0)+Math.max(240,...rows.flatMap(r=>r.items.map(p=>p.dims[2])))+180);
  const back=new T.Group(),left=new T.Group();
  scene.add(back,left);
  const trim=0x284541,oak=0xd2a276,plaster=0xe5e2d4;
  box(scene,W+36,44,D+36,0,-30,0,trim);
  for(let i=0;i<18;i++)box(scene,W+4,10,D/18-1,0,-5,-D/2+D*(i+.5)/18,[0xd2a678,0xdab183,0xe3bc8c,0xd8ae83][i%4]);
  for(const [i,r] of rows.entries()){
    const z=(r.back+r.front)/2;
    box(scene,w-14,r.y-12,r.depth-2,0,(r.y-12)/2,z,0xa47653);
    box(scene,w-8,5,r.depth,0,r.y-12,z,0x6e513c);
    box(scene,w,12,r.depth-.8,0,r.y-6,z,i%2?0xdedbd2:0xe9e7de);
    box(scene,w-2,2,2,0,r.y-12,r.front,0xffcb80);
  }
  const b=-D/2;
  box(back,W+36,H,24,0,H/2,b-12,plaster);
  box(back,W+36,14,34,0,H,b-12,trim);
  box(back,W,26,10,0,13,b+5,trim);
  for(const sign of [-1,1]){
    const x=sign*W*.39;
    box(back,W*.215,H-10,4,x,H/2,b+2,0x946241);
    const count=Math.floor(W*.215/29);
    for(let i=0;i<count;i++)box(back,20,H-8,18,x+(i-(count-1)/2)*29,H/2,b+12,i%3===0?0xc28751:oak,true);
    plant(back,sign*(w/2+74),0,b+175);
  }
  const logoW=Math.min(W*.53,860);
  panel(back,logoW,logoW/6,brand(),0,H-111,b+2);
  box(back,Math.min(W*.42,690),7,8,0,H-199,b+6,0xf46232);
  box(left,22,H,D,-W/2-9,H/2,0,0x96afa4);
  box(left,30,14,D,-W/2-8,H,0,trim);
  const paneW=D*.7,paneH=H*.65;
  const window=panel(left,paneW,paneH,glass(),-W/2+8,H*.566,0);
  window.rotation.y=Math.PI/2;
  for(let i=0;i<=4;i++)box(left,18,paneH+18,12,-W/2+14,H*.566,paneW*(i/4-.5),trim);
  for(let i=0;i<=2;i++)box(left,18,12,paneW,-W/2+14,H*.566+paneH*(i/2-.5),0,trim);
  box(left,55,18,paneW+36,-W/2+26,H*.241-14,0,oak,true);
  box(left,26,H,21,-W/2-9,H/2,D/2-8,trim);
  const lighting=new T.HemisphereLight(0xfffaf1,0xffefe0,1.66);
  scene.add(lighting);
  const sun=new T.DirectionalLight(0xfff3dd,1.84);
  sun.position.set(-W*.46,W,W*.36);sun.castShadow=true;
  const span=Math.max(W*.66,D*.84);
  Object.assign(sun.shadow.camera,{left:-span,right:span,top:span,bottom:-span,near:1,far:W*3});
  sun.shadow.camera.updateProjectionMatrix();sun.shadow.mapSize.set(2048,2048);
  sun.shadow.normalBias=.7;sun.shadow.bias=-.00015;sun.shadow.radius=3;
  const fill=new T.DirectionalLight(0xd5e9ff,.76);fill.position.set(.9,.35,-.3);
  scene.add(sun,fill);
  return {W,D,H,back,left,sun};
}

export function contact(){
  return texture(128,128,c=>{
    const g=c.createRadialGradient(64,64,3,64,64,64);
    g.addColorStop(0,"rgba(28,16,5,.46)");g.addColorStop(.54,"rgba(28,16,5,.2)");g.addColorStop(1,"rgba(28,16,5,0)");
    c.fillStyle=g;c.fillRect(0,0,128,128);
  });
}
function photo(g,piece,refresh){
  const map=texture(448,352,(ctx,w,h)=>{
    ctx.fillStyle="#f1ede2";ctx.fillRect(0,0,w,h);
    ctx.fillStyle="#273d37";ctx.fillRect(0,h-59,w,59);
    ctx.fillStyle="white";ctx.font="bold 29px Arial";ctx.textAlign="center";ctx.fillText("APERÇU",w/2,h-18);
    ctx.fillStyle="#393c38";ctx.fillText(piece.print.row.title.slice(0,22),w/2,165,w-24);
  });
  const image=piece.print.image;
  if(image){
    const pic=new Image();
    pic.onload=()=>{
      const ctx=map.image.getContext("2d");
      ctx.fillStyle="#ece9df";ctx.fillRect(0,0,448,293);
      const scale=Math.min(448/pic.width,293/pic.height),w=pic.width*scale,h=pic.height*scale;
      ctx.drawImage(pic,(448-w)/2,(293-h)/2,w,h);map.needsUpdate=true;refresh();
    };
    pic.src=fileUrl(image);
  }
  box(g,112,88,5,0,51,0,0x273d37,true);
  box(g,86,7,28,0,3.5,0,0x815e40);
  panel(g,110,86,map,0,51,2.6);
}

export function makePiece(piece,shadow,refresh){
  const root=new T.Group(),g=new T.Group();root.add(g);g.userData.piece=piece;
  const [w,d]=piece.dims;
  const foot=panel(root,w*1.5+6,d*1.5+6,shadow,1,.21,1);foot.rotation.x=-Math.PI/2;
  foot.material.opacity=.67;foot.material.depthWrite=false;foot.renderOrder=1;
  if(!piece.mesh)photo(g,piece,refresh);
  else{
    const {points,faces,groups}=piece.mesh;
    const pos=new Float32Array(points.length);
    for(let i=0;i<points.length;i+=3){pos[i]=points[i];pos[i+1]=points[i+2];pos[i+2]=-points[i+1]}
    const buffer=new T.BufferAttribute(pos,3);
    const bounds=new T.Box3().setFromBufferAttribute(buffer);
    const centre=bounds.getCenter(new T.Vector3());
    for(const {first,count,tint} of groups||[{first:0,count:faces?.length||points.length/3}]){
      const geo=new T.BufferGeometry();
      geo.setAttribute("position",buffer);
      if(faces)geo.setIndex(new T.BufferAttribute(faces.subarray(first,first+count),1));
      geo.computeVertexNormals();
      const color=tint?new T.Color(...tint):new T.Color(0xed6d3c);
      if(Math.max(color.r,color.g,color.b)<.029)color.setHex(0x303338);
      const material=new T.MeshStandardMaterial({color,roughness:.65,metalness:.035,side:T.DoubleSide,flatShading:!faces});
      mesh(g,geo,material,-centre.x,-bounds.min.y,-centre.z,true);
    }
  }
  return {root,g,piece};
}
