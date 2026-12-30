// Coordinates are printer millimetres, Z up. A GLB primitive is a material,
// not necessarily a physical piece. Keep the original vertices and tint groups.
const seam = .2;
const maxIslands = 1024, maxPieces = 128;
const axes=Array.from({length:24},(_,i)=>[Math.cos(i*Math.PI/24),Math.sin(i*Math.PI/24)]);

function sets(n) {
  const tree = new Int32Array(n).fill(-1);
  function find(i) {
    while (tree[i] >= 0) {
      if (tree[tree[i]] >= 0) tree[i] = tree[tree[i]];
      i = tree[i];
    }
    return i;
  }
  function join(i,j) {
    i=find(i); j=find(j);
    if (i===j) return;
    if (tree[i]>tree[j]) [i,j]=[j,i];
    tree[i]+=tree[j]; tree[j]=i;
  }
  return {find,join};
}

function islands(points,faces,weld) {
  const n=points.length/3, vertices=sets(n);
  if (weld) {
    // STL triangles often repeat every corner. The key is used for connectivity
    // only, so sharp edges, material seams and original positions are untouched.
    const same=new Map();
    for (let i=0;i<n;i++) {
      const key=Math.round(points[3*i]*1000)+","+Math.round(points[3*i+1]*1000)+","+Math.round(points[3*i+2]*1000);
      const other=same.get(key);
      if (other===undefined) same.set(key,i);
      else vertices.join(i,other);
    }
  }
  for (let i=0;i<faces.length;i+=3) {
    if (faces[i]>=n||faces[i+1]>=n||faces[i+2]>=n) return null;
    vertices.join(faces[i],faces[i+1]);
    vertices.join(faces[i],faces[i+2]);
  }
  const components=[], roots=new Map(), owner=new Uint16Array(faces.length/3);
  for (let i=0;i<faces.length;i+=3) {
    const key=vertices.find(faces[i]);
    let index=roots.get(key);
    if (index===undefined) {
      if (components.length>=maxIslands) return null;
      index=components.length;
      roots.set(key,index);
      components.push({triangles:[],lo:[Infinity,Infinity,Infinity],hi:[-Infinity,-Infinity,-Infinity]});
    }
    owner[i/3]=index;
    components[index].triangles.push(i);
  }
  return {components,owner};
}

// Projections of the actual triangles, rather than only the bounding boxes.
// In particular, a hub can sit between two curved blades whose boxes overlap.
function footprints(points,faces,components) {
  const boxes=new Float32Array(faces.length/3*4);
  for (const c of components) for (const i of c.triangles) {
    let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity;
    for (let j=i;j<i+3;j++) {
      const v=faces[j]*3, x=points[v], y=points[v+1], z=points[v+2];
      x0=Math.min(x,x0); x1=Math.max(x,x1);
      y0=Math.min(y,y0); y1=Math.max(y,y1);
      c.lo[2]=Math.min(z,c.lo[2]); c.hi[2]=Math.max(z,c.hi[2]);
    }
    const k=i/3*4;
    boxes[k]=x0; boxes[k+1]=y0; boxes[k+2]=x1; boxes[k+3]=y1;
    c.lo[0]=Math.min(x0,c.lo[0]); c.lo[1]=Math.min(y0,c.lo[1]);
    c.hi[0]=Math.max(x1,c.hi[0]); c.hi[1]=Math.max(y1,c.hi[1]);
  }
  function apart(i,j) {
    // Test the three edge normals. A projected vertical face can be a line.
    for (let k=0;k<3;k++) {
      const a=3*faces[i+k], b=3*faces[i+(k+1)%3], c=3*faces[i+(k+2)%3];
      const x=points[a+1]-points[b+1], y=points[b]-points[a];
      const tolerance=seam*Math.sqrt(x*x+y*y);
      const side=x*(points[c]-points[a])+y*(points[c+1]-points[a+1]);
      let low=Infinity,high=-Infinity;
      for (let t=j;t<j+3;t++) {
        const v=3*faces[t], d=x*(points[v]-points[a])+y*(points[v+1]-points[a+1]);
        low=Math.min(low,d); high=Math.max(high,d);
      }
      if (low>Math.max(0,side)+tolerance || high<Math.min(0,side)-tolerance) return true;
    }
    return false;
  }
  function intervals(c) {
    if (c.ranges) return c.ranges;
    c.ranges=axes.map(([x,y])=>{
      let low=Infinity,high=-Infinity;
      for (const i of c.triangles) for (let j=i;j<i+3;j++) {
        const k=3*faces[j], s=x*points[k]+y*points[k+1];
        low=Math.min(low,s); high=Math.max(high,s);
      }
      return [low,high];
    });
    return c.ranges;
  }
  function flatDetail(detail,body) {
    return detail.hi[2]-detail.lo[2]<.001 && body.hi[2]-body.lo[2]>.001 &&
      detail.lo[0]>=body.lo[0]-seam && detail.hi[0]<=body.hi[0]+seam &&
      detail.lo[1]>=body.lo[1]-seam && detail.hi[1]<=body.hi[1]+seam;
  }
  function overlap(a,b) {
    const x=intervals(a), y=intervals(b);
    for(let i=0;i<axes.length;i++) if (x[i][1]+seam<y[i][0]||y[i][1]+seam<x[i][0]) return false;
    return true;
  }
  let budget=4_000_000;
  return function touches(a,b) {
    for (let k=0;k<3;k++) if (a.hi[k]+seam<b.lo[k]||b.hi[k]+seam<a.lo[k]) return false;
    // Flat painted surfaces may fill a hole in the outline, without sharing
    // any faces with the surrounding wall. Keep them with that body.
    if (flatDetail(a,b)||flatDetail(b,a)) return true;
    if (b.triangles.length<a.triangles.length) [a,b]=[b,a];
    let remaining=40000;
    for (const i of a.triangles) {
      const k=i/3*4, x0=boxes[k]-seam,y0=boxes[k+1]-seam,x1=boxes[k+2]+seam,y1=boxes[k+3]+seam;
      if (x1<b.lo[0]||y1<b.lo[1]||x0>b.hi[0]||y0>b.hi[1]) continue;
      for (const j of b.triangles) {
        // On interleaved or highly tessellated meshes prefer an intact model
        // to an uncertain split or an unbounded pairwise search on the UI thread.
        if (--budget<0) return overlap(a,b);
        if (--remaining===0&&!overlap(a,b)) return false;
        const h=j/3*4;
        if (x1<boxes[h]||y1<boxes[h+1]||x0>boxes[h+2]||y0>boxes[h+3]) continue;
        if (!apart(i,j)&&!apart(j,i)) return true;
      }
    }
    return false;
  };
}

export function splitMesh(mesh) {
  const p=mesh?.points;
  if (!p?.length || p.length%3 || p.length>1_800_000) return [];
  const f=mesh.faces??Uint32Array.from({length:p.length/3},(_,i)=>i);
  if (!f.length || f.length%3 || f.length>1_800_000) return [];
  const groups=mesh.groups?.length?mesh.groups:[{first:0,count:f.length}];
  let end=0;
  for (const g of groups) {
    if (g.first!==end||!Number.isInteger(g.count)||g.count<=0||g.count%3) return [];
    end+=g.count;
  }
  if (end!==f.length) return [];
  let parts=islands(p,f,!mesh.faces);
  if (!parts&&mesh.faces) parts=islands(p,f,true);
  if (!parts||parts.components.length<2) return [];
  const {components,owner}=parts, attached=sets(components.length);
  const touches=footprints(p,f,components);
  for (let i=0;i<components.length;i++) for (let j=0;j<i;j++) {
    if (attached.find(i)!==attached.find(j)&&touches(components[i],components[j])) attached.join(i,j);
  }
  // Emit in source triangle order, including when a later tint belongs to
  // a previous piece. Each result gets its own dense point and index arrays.
  const chunks=new Map();
  for (let i=0;i<components.length;i++) {
    const root=attached.find(i);
    if (!chunks.has(root)) chunks.set(root,{lo:[Infinity,Infinity,Infinity],hi:[-Infinity,-Infinity,-Infinity],
      size:0,vertices:[],groups:[]});
    const part=chunks.get(root), c=components[i];
    part.size+=3*c.triangles.length;
    for (let k=0;k<3;k++) {
      part.lo[k]=Math.min(part.lo[k],c.lo[k]);
      part.hi[k]=Math.max(part.hi[k],c.hi[k]);
    }
  }
  if (chunks.size<2||chunks.size>maxPieces) return [];
  for (const part of chunks.values()) {
    part.dims=part.hi.map((v,k)=>+(v-part.lo[k]).toFixed(3));
    if (part.dims.some(d=>!(d>0))) return [];
    part.faces=new Uint32Array(part.size);
    part.offset=0;
  }
  const remap=new Int32Array(p.length/3).fill(-1);
  for (const g of groups) {
    for (let i=g.first;i<g.first+g.count;i+=3) {
      const part=chunks.get(attached.find(owner[i/3]));
      if (part.last!==g) {
        part.groups.push({...g,first:part.offset,count:0});
        part.last=g;
      }
      part.groups.at(-1).count+=3;
      for (let j=i;j<i+3;j++) {
        const v=f[j];
        if (remap[v]<0) {
          remap[v]=part.vertices.length/3;
          part.vertices.push(p[3*v],p[3*v+1],p[3*v+2]);
        }
        part.faces[part.offset++]=remap[v];
      }
    }
  }
  return Array.from(chunks.values(),part=>({
    mesh:{points:new Float32Array(part.vertices),faces:part.faces,groups:part.groups},dims:part.dims
  }));
}
