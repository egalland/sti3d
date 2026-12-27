import test from "node:test";
import assert from "node:assert/strict";
import {createModels} from "./workshop/models.js";
import {displayStock,windingRadius} from "./workshop/layout.js";

// Les textures n'ont pas besoin de pixels pour contrôler les vrais maillages Three.js.
const gradient=()=>({addColorStop(){}});
const texture=()=>({getContext:()=>({fillRect(){},fillText(){},arc(){},beginPath(){},stroke(){},
  createLinearGradient:gradient,createRadialGradient:gradient})});
const reel=(id,slot,total,remaining)=>({id,brand:"Test",material:"PLA",slot,total,remaining,color:"#A44910"});
function build(spools,compact){
  const data=displayStock(spools);
  return createModels({...data,rack:data.reserve},compact,false,texture);
}
function radius(scene,key){
  const coil=scene.targets.get(key).children.find(m=>m.geometry?.type==="CylinderGeometry"&&m.material.map);
  return coil?.geometry.parameters.radiusTop;
}
test("L’atelier 3D se reconstruit après un changement, avec les rayons réels des enroulements",()=>{
  const mini=reel("small","",250,250),large=reel("big","A4",1000,750.25);
  const external=reel("white","Ext",1000,125);
  const scene=build([mini,large,external,reel("empty","A1",1000,0),reel("unknown","A3",1000,null)],false);
  assert.equal(radius(scene,"slot:A4"),windingRadius(75.025));
  assert.equal(radius(scene,"stock:small"),windingRadius(25));
  assert.equal(radius(scene,"slot:Ext"),windingRadius(12.5));
  assert.equal(radius(scene,"slot:A1"),undefined);
  assert.equal(radius(scene,"slot:A3"),undefined);
  scene.dispose();
  const next=build([{...mini,slot:"A4"},{...large,slot:""},external],true);
  assert.equal(radius(next,"slot:A4"),windingRadius(25));
  assert.equal(radius(next,"stock:big"),windingRadius(75.025));
  next.dispose();
});
