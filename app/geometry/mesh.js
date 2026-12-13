import { unzip } from './parser.js';

// Coordinates follow the printer bed. The third axis points up, transforms
// store the images of the X, Y, Z axes followed by the translation.
const meshIdentity = [1,0,0, 0,1,0, 0,0,1, 0,0,0];
function meshError() { throw new Error("Géométrie indisponible ou trop lourde pour l’aperçu 3D."); }

function meshCompose(a, b) {
  const out = [];
  for (let k = 0; k < 12; k += 3) {
    for (let j = 0; j < 3; j++) {
      out.push(a[j]*b[k] + a[j+3]*b[k+1] + a[j+6]*b[k+2] + (k === 9 ? a[j+9] : 0));
    }
  }
  return out;
}

function meshAttributes(tag) {
  const attrs = Object.create(null);
  for (const [,name,dq,sq] of tag.matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g))
    attrs[name.split(":").pop().toLowerCase()] = dq ?? sq;
  return attrs;
}

async function mesh3MF(file) {
  const zip = await unzip(file);
  const normalize = name => name.replace(/\\/g,"/").replace(/^\/+/,"").toLowerCase();
  const paths = new Set(zip.names.map(normalize));
  const root = paths.has("3d/3dmodel.model") ? "3d/3dmodel.model" :
    [...paths].find(name => /^3d\/[^/]+\.model$/.test(name));
  if (!root) meshError();
  const documents = new Map(), instances = [];
  let visits = 0, vertices = 0, triangles = 0;
  function reference(tag, from) {
    const attrs = meshAttributes(tag);
    const matrix = attrs.transform ? attrs.transform.trim().split(/\s+/).map(Number) : meshIdentity;
    if (matrix.length !== 12 || !matrix.every(Number.isFinite)) meshError();
    let path = from;
    if (attrs.path) {
      path = normalize(attrs.path);
      if (!paths.has(path)) path = from.slice(0, from.lastIndexOf("/") + 1) + path.replace(/^\.\//, "");
      if (!paths.has(path) || !path.endsWith(".model")) meshError();
    }
    return { path, id:attrs.objectid, matrix };
  }

  // Avoid allocating an XML DOM with millions of attributes. Read only the
  // geometry, component references and build items in the archive itself.
  async function loadPart(path) {
    if (documents.has(path)) return documents.get(path);
    if (documents.size > 512) meshError();
    const data = await zip.read(path, 160 * 1024 * 1024);
    if (!data) meshError();
    const xml = new TextDecoder().decode(data);
    const objects = new Map(), build = [];
    let object = null, v = 0, f = 0;
    const expression = /<(?:[\w.-]+:)?(object|component|item|vertex|triangle)\b[^>]*>/gi;
    let match;
    while ((match = expression.exec(xml))) {
      const tag = match[0], kind = match[1].toLowerCase();
      if (kind === "object") {
        const id = meshAttributes(tag).id;
        if (!id || objects.has(id) || objects.size > 5000) meshError();
        object = { children:[], points:null, faces:null, v:0, f:0 };
        v = f = 0;
        objects.set(id, object);
      } else if (kind === "item") {
        if (build.length > 5000) meshError();
        build.push(reference(tag, path));
      } else if (!object) meshError();
      else if (kind === "component") {
        if (object.children.length > 5000) meshError();
        object.children.push(reference(tag, path));
      } else if (kind === "vertex") {
        if (!object.points || v === object.points.length) {
          const grown = new Float32Array(v ? v * 2 : 384);
          if (v) grown.set(object.points);
          object.points = grown;
        }
        const fast = /\sx="([^"]+)"\s+y="([^"]+)"\s+z="([^"]+)"/.exec(tag);
        const a = fast ? null : meshAttributes(tag);
        const x = +(fast ? fast[1] : a.x), y = +(fast ? fast[2] : a.y), z = +(fast ? fast[3] : a.z);
        if (!Number.isFinite(x+y+z) || v > 6000000) meshError();
        object.points[v++] = x; object.points[v++] = y; object.points[v++] = z;
        object.v = v;
      } else {
        if (!object.faces || f === object.faces.length) {
          const grown = new Uint32Array(f ? f * 2 : 384);
          if (f) grown.set(object.faces);
          object.faces = grown;
        }
        const fast = /\sv1="(\d+)"\s+v2="(\d+)"\s+v3="(\d+)"/.exec(tag);
        const a = fast ? null : meshAttributes(tag);
        const x = +(fast ? fast[1] : a.v1), y = +(fast ? fast[2] : a.v2), z = +(fast ? fast[3] : a.v3);
        if (x !== (x>>>0) || y !== (y>>>0) || z !== (z>>>0) || Math.max(x,y,z) >= v/3 || f > 9000000) meshError();
        object.faces[f++] = x; object.faces[f++] = y; object.faces[f++] = z;
        object.f = f;
      }
      if (((v + f) % 450000) === 0 && v + f > 0) await new Promise(resolve => setTimeout(resolve, 0));
    }
    const unit = meshAttributes(xml.match(/<(?:[\w.-]+:)?model\b[^>]*>/i)?.[0] || "").unit?.toLowerCase() || "millimeter";
    const scale = new Map([["micron",.001], ["millimeter",1], ["centimeter",10], ["meter",1000], ["inch",25.4], ["foot",304.8]]).get(unit);
    if (!scale) meshError();
    const part = { objects, build, scale };
    documents.set(path, part);
    return part;
  }

  async function place(ref, parent, depth) {
    if (depth > 32 || ++visits > 10000) meshError();
    const object = (await loadPart(ref.path)).objects.get(ref.id);
    if (!object) meshError();
    const matrix = meshCompose(parent, ref.matrix);
    if (object.f) {
      vertices += object.v;
      triangles += object.f;
      if (vertices > 9000000 || triangles > 9000000) meshError();
      instances.push({ object, matrix });
    }
    for (const child of object.children) await place(child, matrix, depth + 1);
  }
  const main = await loadPart(root);
  const units = meshIdentity.map(value => value*main.scale);
  for (const item of main.build) await place(item, units, 0);
  if (!triangles) meshError();
  const points = new Float32Array(vertices), faces = new Uint32Array(triangles);
  let v = 0, f = 0;
  const groups = [];
  for (const { object:o, matrix:m } of instances) {
    groups.push({ first:f, count:o.f });
    const offset = v / 3;
    for (let i = 0; i < o.v; i += 3) {
      const x = o.points[i], y = o.points[i+1], z = o.points[i+2];
      points[v++] = m[0]*x + m[3]*y + m[6]*z + m[9];
      points[v++] = m[1]*x + m[4]*y + m[7]*z + m[10];
      points[v++] = m[2]*x + m[5]*y + m[8]*z + m[11];
    }
    for (let i = 0; i < o.f; i++) faces[f++] = offset + o.faces[i];
  }
  return { points, faces, groups };
}

async function meshSTL(file) {
  if (file.size > 96 * 1024 * 1024) meshError();
  const bytes = await file.arrayBuffer(), view = new DataView(bytes);
  const count = bytes.byteLength >= 84 ? view.getUint32(80, true) : 0;
  let points;
  if (count && 84 + 50 * count === view.byteLength) {
    points = new Float32Array(count * 9);
    let index = 0;
    for (let p = 96; p < bytes.byteLength; p += 50)
      for (let j = 0; j < 36; j += 4) points[index++] = view.getFloat32(p + j, true);
  } else {
    const text = new TextDecoder().decode(bytes);
    const expression = /\bvertex\s+([+\-.\deE]+)\s+([+\-.\deE]+)\s+([+\-.\deE]+)/gi;
    let index = 0;
    points = new Float32Array(4095);
    for (const [,x,y,z] of text.matchAll(expression)) {
      if (index === points.length) {
        const larger = new Float32Array(index * 2);
        larger.set(points); points = larger;
      }
      points[index++] = +x; points[index++] = +y; points[index++] = +z;
    }
    if (!index || index % 9) meshError();
    points = points.subarray(0, index);
  }
  return { points, faces:null };
}

export { meshError };

// Static, embedded GLB 2.0 triangle geometry only. Do not fetch any referenced resources.
function nodeMatrix(node) {
  if (node.matrix) {
    const m = node.matrix;
    if (m.length !== 16 || !m.every(Number.isFinite) || m[3] || m[7] || m[11] || m[15] !== 1) meshError();
    return m.filter((_, i) => i % 4 !== 3);
  }
  const [x,y,z,w] = node.rotation || [0,0,0,1];
  const [a,b,c] = node.scale || [1,1,1];
  const values = [
    a*(1-2*(y*y+z*z)), a*2*(x*y+z*w), a*2*(x*z-y*w),
    b*2*(x*y-z*w), b*(1-2*(x*x+z*z)), b*2*(y*z+x*w),
    c*2*(x*z+y*w), c*2*(y*z-x*w), c*(1-2*(x*x+y*y)),
    ...(node.translation || [0,0,0])
  ];
  if (values.length !== 12 || !values.every(Number.isFinite)) meshError();
  return values;
}

async function meshGLB(file) {
  if (file.size < 28 || file.size > 96 * 1024 * 1024) meshError();
  const bytes = await file.arrayBuffer(), view = new DataView(bytes);
  const u32 = pos => view.getUint32(pos, true);
  if (u32(0)!==0x46546c67 || u32(4)!==2 || u32(8)!==file.size || u32(16)!==0x4e4f534a) meshError();
  const jsonSize = u32(12), start = 28 + jsonSize;
  if (jsonSize > 8*1024*1024 || start > file.size || u32(start-4)!==0x004e4942 || start+u32(start-8)>file.size) meshError();
  const doc = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 20, jsonSize)));
  const scene = doc.scenes?.[doc.scene ?? 0];
  if (!scene || !Array.isArray(scene.nodes) || doc.buffers?.length !== 1 || doc.buffers[0].uri) meshError();
  const nonNegative = n => Number.isSafeInteger(n) && n>=0;
  function accessor(id, indices) {
    const item = doc.accessors?.[id], buf = doc.bufferViews?.[item?.bufferView];
    if (!buf || buf.buffer!==0 || !item.count || !nonNegative(item.count) || item.sparse) meshError();
    const width = indices ? ({5121:1,5123:2,5125:4})[item.componentType] : 12;
    if (indices ? !width || item.type!=="SCALAR" : item.type!=="VEC3" || item.componentType!==5126) meshError();
    const stride = buf.byteStride ?? width, extra = item.byteOffset ?? 0, offset = buf.byteOffset ?? 0;
    if (![stride,extra,offset,buf.byteLength].every(nonNegative) || stride < width ||
        extra+stride*(item.count-1)+width>buf.byteLength || offset+buf.byteLength>u32(start-8)) meshError();
    const base = start + offset + extra;
    return { base, count:item.count, width, stride };
  }
  const instances = [];
  let visits = 0, v = 0, f = 0;
  function visit(index, parent, depth) {
    if (++visits > 10000 || depth > 64 || !nonNegative(index)) meshError();
    const node = doc.nodes?.[index];
    if (!node || node.skin != null) meshError();
    const matrix = meshCompose(parent, nodeMatrix(node));
    if (node.mesh != null) {
      const obj = doc.meshes?.[node.mesh];
      if (!obj || !Array.isArray(obj.primitives)) meshError();
      for (const prim of obj.primitives) {
        if ((prim.mode ?? 4)!==4 || prim.extensions?.KHR_draco_mesh_compression) meshError();
        const pos = accessor(prim.attributes.POSITION, false);
        const idx = prim.indices == null ? null : accessor(prim.indices, true);
        const count = idx?.count ?? pos.count;
        v += pos.count*3; f += count;
        if (v>9000000 || f>9000000 || count%3 || instances.length>10000) meshError();
        const base = doc.materials?.[prim.material]?.pbrMetallicRoughness?.baseColorFactor;
        const tint = base?.length===4 && base.every(n => Number.isFinite(n) && n>=0 && n<=1) ? base.slice(0,3) : null;
        instances.push({ count, pos, idx, matrix, tint });
      }
    }
    for (const child of node.children || []) visit(child, matrix, depth+1);
  }
  // glTF is Y-up in metres. Convert once to printer Z-up millimetres.
  const transform = [1000,0,0, 0,0,1000, 0,-1000,0, 0,0,0];
  for (const node of scene.nodes) visit(node, transform, 0);
  if (!f) meshError();
  const points = new Float32Array(v), faces = new Uint32Array(f), groups = [];
  v = f = 0;
  for (const {count, pos, idx, matrix:m, tint} of instances) {
    const offset = v/3;
    groups.push({first:f, count, tint});
    for (let i=0, p=pos.base; i<pos.count; i++, p+=pos.stride) {
      const x=view.getFloat32(p,true), y=view.getFloat32(p+4,true), z=view.getFloat32(p+8,true);
      points[v++] = m[0]*x + m[3]*y + m[6]*z + m[9];
      points[v++] = m[1]*x + m[4]*y + m[7]*z + m[10];
      points[v++] = m[2]*x + m[5]*y + m[8]*z + m[11];
    }
    for (let i=0; i<count; i++) {
      let n=i;
      if (idx) {
        const p=idx.base+i*idx.stride;
        n=idx.width===4 ? u32(p) : idx.width===2 ? view.getUint16(p,true) : view.getUint8(p);
      }
      if (n>=pos.count) meshError();
      faces[f++]=offset+n;
    }
  }
  return {points,faces,groups};
}

// Reuse a just-inspected model for its thumbnail, without retaining its bytes indefinitely.
const pending = new WeakMap();
export async function meshFrom(file) {
  const cached = pending.get(file)?.deref();
  if (cached) return cached;
  const mesh = /\.3mf$/i.test(file.name) ? await mesh3MF(file)
    : /\.stl$/i.test(file.name) ? await meshSTL(file)
    : /\.glb$/i.test(file.name) ? await meshGLB(file) : meshError();
  if (typeof WeakRef !== "undefined") pending.set(file,new WeakRef(mesh));
  return mesh;
}

// Mesh volume is geometric and does not predict filament usage. Integrate the oriented
// tetrahedra per instance; omit volume on visibly open meshes or unmatched normals.
export function measure({points:p,faces,groups}) {
  const lo = [Infinity,Infinity,Infinity], hi = [-Infinity,-Infinity,-Infinity];
  for (let i=0; i<p.length; i++) {
    const k=i%3, val=p[i];
    lo[k]=Math.min(lo[k],val);
    hi[k]=Math.max(hi[k],val);
  }
  const size=hi.map((x,i)=>x-lo[i]);
  if (!size.every(Number.isFinite) || Math.max(...size)<=0) meshError();
  let volume=0, closed=true;
  const list=groups ?? [{first:0,count:faces?.length??p.length/3}];
  for (const {first,count} of list) {
    const origin=3*(faces?faces[first]:first);
    const x0=p[origin], y0=p[origin+1], z0=p[origin+2];
    let sixth=0, nx=0, ny=0, nz=0, area=0;
    for (let i=first; i<first+count; i+=3) {
      const a=3*(faces?faces[i]:i), b=3*(faces?faces[i+1]:i+1), c=3*(faces?faces[i+2]:i+2);
      const ux=p[b]-p[a], uy=p[b+1]-p[a+1], uz=p[b+2]-p[a+2];
      const vx=p[c]-p[a], vy=p[c+1]-p[a+1], vz=p[c+2]-p[a+2];
      const x=uy*vz-uz*vy, y=uz*vx-ux*vz, z=ux*vy-uy*vx;
      nx+=x; ny+=y; nz+=z;
      area+=Math.abs(x)+Math.abs(y)+Math.abs(z);
      sixth+=x*(p[a]-x0)+y*(p[a+1]-y0)+z*(p[a+2]-z0);
    }
    if (Math.abs(nx)+Math.abs(ny)+Math.abs(nz)>area*1e-5 || !area) closed=false;
    volume+=Math.abs(sixth)/6000;
  }
  const result={dims:size.map(x=>+x.toFixed(3))};
  if (closed && volume>0 && Number.isFinite(volume)) result.volume=+volume.toPrecision(6);
  return result;
}
