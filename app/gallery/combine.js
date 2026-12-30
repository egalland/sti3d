// Coordonnées de fabrication en mm. decor.js place ensuite Z à la verticale.
const gap = 5;

function bounds({mesh}) {
  const {points,faces} = mesh;
  const count = faces?.length ?? points.length/3;
  if (!points.length || points.length%3 || !count || count%3) throw Error("Maillage incomplet.");
  const lo = [Infinity,Infinity,Infinity], hi = [-Infinity,-Infinity,-Infinity];
  for (let i=0; i<points.length; i++) {
    const axis = i%3;
    lo[axis] = Math.min(lo[axis],points[i]);
    hi[axis] = Math.max(hi[axis],points[i]);
  }
  const [w,d,h] = hi.map((value,i)=>value-lo[i]);
  if (!Number.isFinite(w+d+h)) throw Error("Dimensions incorrectes.");
  return {mesh,lo,w,d,h,count};
}

function pack(parts,limit) {
  const rows = [];
  let w=0, d=0;
  for (const part of parts) {
    let row = rows.at(-1);
    if (!row || row.w+gap+part.w > limit) {
      row = {w:0,d:0,parts:[]};
      rows.push(row);
    }
    row.w += (row.parts.length ? gap : 0)+part.w;
    row.d = Math.max(row.d,part.d);
    row.parts.push(part);
    w = Math.max(w,row.w);
  }
  for (const row of rows) d += row.d;
  d += gap*(rows.length-1);
  // Limiter les espaces vides et éviter les rangées très longues ou profondes.
  return {rows,w,d,score:w*d+.3*(w-1.5*d)**2};
}

function layout(parts) {
  if (parts.length<=3) return pack(parts,Infinity);
  const byDepth = [...parts].sort((a,b)=>b.d-a.d);
  const span = Math.sqrt(parts.reduce((sum,p)=>sum+(p.w+gap)*(p.d+gap),0));
  return [.85,1,1.25,1.5,1.8,2.2].map(r=>pack(byDepth,span*r))
    .reduce((best,plan)=>plan.score<best.score ? plan : best);
}

export function combinePieces(pieces) {
  if (!pieces.length) throw Error("Aucune pièce à réunir.");
  const parts = pieces.map(bounds);
  const {rows,w,d} = layout(parts);
  let back = d/2, h = 0;
  for (const row of rows) {
    let x = -row.w/2;
    for (const part of row.parts) {
      part.x = x-part.lo[0];
      part.y = back-(row.d+part.d)/2-part.lo[1];
      x += part.w+gap;
      h = Math.max(h,part.h);
    }
    back -= row.d+gap;
  }

  // Conserver l'ordre des objets et de leurs groupes de matière, y compris
  // lorsque les rangées ont été réorganisées pour réduire l'encombrement.
  const points = new Float32Array(parts.reduce((n,p)=>n+p.mesh.points.length,0));
  const faces = new Uint32Array(parts.reduce((n,p)=>n+p.count,0));
  const groups = [];
  let vertex=0, first=0;
  for (const {mesh,lo,x,y,count} of parts) {
    const p = mesh.points;
    for (let i=0; i<p.length; i+=3) {
      const j = vertex*3+i;
      points[j] = p[i]+x;
      points[j+1] = p[i+1]+y;
      points[j+2] = p[i+2]-lo[2];
    }
    for (let i=0; i<count; i++) {
      const index = mesh.faces ? mesh.faces[i] : i;
      if (!Number.isInteger(index) || index<0 || index>=p.length/3) throw Error("Indice de sommet invalide.");
      faces[first+i] = vertex+index;
    }
    const ranges = mesh.groups?.length ? mesh.groups : [{first:0,count}];
    let end = 0;
    for (const group of ranges) {
      if (group.first!==end || !Number.isInteger(group.count) || group.count<=0 || group.count%3) {
        throw Error("Groupe de triangles invalide.");
      }
      groups.push({...group,first:first+end});
      end += group.count;
    }
    if (end!==count) throw Error("Groupes de triangles incomplets.");
    first += count;
    vertex += p.length/3;
  }
  return {mesh:{points,faces,groups},dims:[w,d,h].map(n=>+n.toFixed(3))};
}
