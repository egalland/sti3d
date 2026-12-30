import test from "node:test";
import assert from "node:assert/strict";
import {measure} from "../geometry/mesh.js";
import {splitMesh} from "./split.js";

const black=[0,0,0], red=[.6,.02,.02];
function plate() {
  const points=[], faces=[], groups=[];
  function add(vertices,indices,tint) {
    const base=points.length/3, first=faces.length;
    points.push(...vertices.flat());
    for (const i of indices) faces.push(base+i);
    if (groups.at(-1)?.tint===tint) groups.at(-1).count+=indices.length;
    else groups.push({first,count:indices.length,tint});
  }
  function prism(outline,z,height,tint=black) {
    const n=outline.length, indices=[];
    for (let i=0;i<n;i++) {
      const j=(i+1)%n;
      indices.push(i,j,j+n, i,j+n,i+n);
    }
    for (let i=1;i<n-1;i++) indices.push(0,i+1,i,n,n+i,n+i+1);
    add([z,z+height].flatMap(h=>outline.map(([x,y])=>[x,y,h])),indices,tint);
  }
  const cube=(x,z=0,color=black)=>prism([[x,0],[x+5,0],[x+5,5],[x,5]],z,5,color);
  const mesh=()=>({points:new Float32Array(points),faces:new Uint32Array(faces),groups});
  return {add,prism,cube,mesh};
}

test("Deux objets dans le même matériau, y compris si leurs boîtes se chevauchent",()=>{
  const p=plate();
  p.prism([[0,0],[8,0],[0,8]],0,2);
  p.prism([[8,8],[8,2],[2,8]],0,3);
  const mesh=p.mesh(), original=structuredClone(mesh);
  const parts=splitMesh(mesh);
  assert.deepEqual(parts.map(r=>r.dims),[[8,8,2],[6,6,3]]);
  assert.deepEqual(parts,splitMesh(mesh));
  assert.deepEqual(mesh,original);
  for (const row of parts) {
    assert.deepEqual(measure(row.mesh).dims,row.dims);
    assert.deepEqual(row.mesh.groups,[{first:0,count:24,tint:black}]);
    assert.equal(Math.max(...row.mesh.faces),5);
  }
});

test("Les couleurs superposées, lettrages et marquages plats restent attachés aux pièces",()=>{
  const p=plate();
  for (const x of [0,20,40]) p.prism([[x,0],[x+12,0],[x+12,30],[x,30]],0,2);
  p.cube(60);
  for (const x of [0,20,40]) {
    p.add([[x+2,1,0],[x+8,1,0],[x+2,10,0]],[0,1,2],red);
    p.prism([[x+1,3],[x+4,3],[x+4,6],[x+1,6]],2.03,1,red);
  }
  p.cube(60,5,red);
  const model=p.mesh(), parts=splitMesh(model);
  assert.deepEqual(parts.map(r=>r.dims),[[12,30,3.03],[12,30,3.03],[12,30,3.03],[5,5,10]]);
  for (const {mesh} of parts) {
    assert.deepEqual(mesh.groups.map(g=>g.tint),[black,red]);
    assert.equal(mesh.groups[1].first,mesh.groups[0].count);
    assert.equal(mesh.groups[1].first+mesh.groups[1].count,mesh.faces.length);
  }
  assert.equal(parts.reduce((sum,r)=>sum+r.mesh.faces.length,0),model.faces.length);
});

test("Fichier STL à sommets dupliqués, sans indices ni matériaux",()=>{
  const p=plate();
  p.cube(12); p.cube(0);
  const {points,faces}=p.mesh();
  const raw=Float32Array.from([...faces].flatMap(i=>[...points.subarray(i*3,i*3+3)]));
  const parts=splitMesh({points:raw,faces:null});
  assert.deepEqual(parts.map(p=>p.dims),[[5,5,5],[5,5,5]]);
  assert.equal(parts[0].mesh.points[0],12);
  assert.equal(parts[1].mesh.points[0],0);
  assert.equal(parts[0].mesh.faces.length,36);
});

test("Aucune séparation incertaine ni découpe d’une pièce unique",()=>{
  const p=plate();
  p.cube(0);
  assert.deepEqual(splitMesh(p.mesh()),[]);
  p.cube(5.04,0,red);
  assert.deepEqual(splitMesh(p.mesh()),[]);
  const malformed=p.mesh();
  malformed.faces[0]=9999;
  assert.deepEqual(splitMesh(malformed),[]);
  assert.deepEqual(splitMesh({points:new Float32Array()}),[]);
  const batch=plate();
  for (let i=0;i<129;i++) batch.cube(10*i);
  assert.deepEqual(splitMesh(batch.mesh()),[]);
});
