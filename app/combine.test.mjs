import {test} from "node:test";
import assert from "node:assert/strict";
import {combinePieces} from "./gallery/combine.js";
import {measure} from "./geometry/mesh.js";

function tetra([w,d,h], [x,y,z]=[0,0,0]) {
  const points = new Float32Array([x,y,z, x+w,y,z, x,y+d,z, x,y,z+h]);
  const faces = new Uint16Array([0,2,1, 0,1,3, 0,3,2, 1,2,3]);
  return {mesh:{points,faces},dims:[w,d,h]};
}

function box(points) {
  const min=[Infinity,Infinity,Infinity], max=[-Infinity,-Infinity,-Infinity];
  points.forEach((value,i)=>{
    min[i%3]=Math.min(min[i%3],value);
    max[i%3]=Math.max(max[i%3],value);
  });
  return {min,max};
}

test("Deux pièces sont posées à plat, espacées de 5 mm, sans changer l'échelle ni l'orientation",()=>{
  const input = [tetra([20,15,7],[80,40,13]), tetra([7,20,19],[-37,-2,-50])];
  const copy = structuredClone(input);
  const {mesh,dims} = combinePieces(input);
  assert.deepEqual(input,copy);
  assert.deepEqual(dims,[32,20,19]);
  assert.deepEqual(measure(mesh).dims,dims);
  assert.ok(mesh.points instanceof Float32Array);
  assert.ok(mesh.faces instanceof Uint32Array);
  assert.deepEqual([...mesh.faces],[...input[0].mesh.faces,...input[1].mesh.faces.map(n=>n+4)]);
  assert.deepEqual(mesh.groups,[{first:0,count:12},{first:12,count:12}]);
  const a=box(mesh.points.subarray(0,12)), b=box(mesh.points.subarray(12));
  assert.equal(a.min[2],0);
  assert.equal(b.min[2],0);
  assert.equal(b.min[0]-a.max[0],5);
  for (const [k,piece] of input.entries()) {
    const p = piece.mesh.points, q = mesh.points.subarray(k*12,k*12+12);
    for (let i=3;i<12;i++) assert.equal(q[i]-q[i%3],p[i]-p[i%3]);
  }
});

test("La fusion préserve les teintes et décale les indices après une pièce sans index",()=>{
  const a={mesh:{points:new Float32Array([0,0,0, 3,0,0, 0,3,4]),faces:null},dims:[3,3,4]};
  const b=tetra([5,4,3]);
  b.mesh.groups=[{first:0,count:3,tint:[1,.5,0]},{first:3,count:9,tint:[0,.2,.4]}];
  const {mesh}=combinePieces([a,b]);
  assert.deepEqual([...mesh.faces],[0,1,2,...b.mesh.faces.map(n=>n+3)]);
  assert.deepEqual(mesh.groups,[
    {first:0,count:3},{first:3,count:3,tint:[1,.5,0]},{first:6,count:9,tint:[0,.2,.4]}
  ]);
  for (const {first,count} of mesh.groups) assert.equal(mesh.faces.subarray(first,first+count).length,count);
  assert.equal(b.mesh.groups[0].first,0);
});

test("Plusieurs rangées compactes tiennent compte de la profondeur et ne se chevauchent pas",()=>{
  const input=Array.from({length:16},(_,i)=>tetra([12+i%4,8+i%6,4+i],[1,i,22]));
  const {mesh,dims}=combinePieces(input);
  assert.deepEqual(measure(mesh).dims,dims);
  assert.ok(dims[0]<130 && dims[1]>13);
  const boxes=input.map((piece,i)=>{
    const b=box(mesh.points.subarray(i*12,i*12+12));
    assert.deepEqual(b.max.map((n,k)=>n-b.min[k]),piece.dims);
    assert.equal(b.min[2],0);
    return b;
  });
  boxes.forEach((a,i)=>boxes.slice(i+1).forEach(b=>{
    assert.ok([0,1].some(k=>a.min[k]-b.max[k]>=5 || b.min[k]-a.max[k]>=5));
  }));
});

test("Les grands assemblages conservent leurs indices au-delà de 65 535 sommets",()=>{
  const points=new Float32Array(65538*3);
  points.set([0,0,0,1,0,0,0,1,1]);
  const {mesh}=combinePieces([{mesh:{points},dims:[1,1,1]},tetra([1,1,1])]);
  assert.equal(mesh.faces[65538],65538);
  assert.equal(mesh.groups[1].first,65538);
});

test("Refus d'un ensemble vide, d'un indice hors limites ou d'un découpage incomplet",()=>{
  assert.throws(()=>combinePieces([]));
  const bad=tetra([1,1,1]);
  bad.mesh.faces[2]=6;
  assert.throws(()=>combinePieces([bad]));
  const missing=tetra([1,1,1]);
  missing.mesh.groups=[{first:0,count:3}];
  assert.throws(()=>combinePieces([missing]));
});
