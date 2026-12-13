import {meshFrom} from './mesh.js'

// Paired 3MF and binary STL files often contain precisely the same vertices.
// A reversible XOR residual preserves the STL header, attributes, normal
// quantization and vertex bits, including signed zeros. Always verify its hash.
export async function toggleResidual(data, base) {
  const {points:p,faces:f}=await meshFrom(base)
  if(!f || data.byteLength!==84+50*f.length/3)throw Error('Géométries incompatibles.')
  const view=new DataView(data.buffer,data.byteOffset,data.byteLength)
  const scratch=new DataView(new ArrayBuffer(4))
  function mask(at,n){
    scratch.setFloat32(0,n,true)
    view.setUint32(at,view.getUint32(at,true)^scratch.getUint32(0,true),true)
  }
  for(let i=0,at=84;i<f.length;i+=3,at+=50){
    const a=3*f[i],b=3*f[i+1],c=3*f[i+2]
    const x=p[b]-p[a],y=p[b+1]-p[a+1],z=p[b+2]-p[a+2]
    const u=p[c]-p[a],v=p[c+1]-p[a+1],w=p[c+2]-p[a+2]
    const nx=y*w-z*v,ny=z*u-x*w,nz=x*v-y*u
    const l=Math.sqrt(nx*nx+ny*ny+nz*nz)||1
    mask(at,nx/l);mask(at+4,ny/l);mask(at+8,nz/l)
    for(let k=0;k<3;k++){
      mask(at+12+k*4,p[a+k]);mask(at+24+k*4,p[b+k]);mask(at+36+k*4,p[c+k])
    }
  }
  return data
}
export async function unpack(blob,lookup){
  const key=await blob.slice(0,68).text()
  if(!/^STX1[a-f0-9]{64}$/.test(key))return blob
  const base=await lookup(key.slice(4))
  const raw=new Uint8Array(await blob.slice(68).arrayBuffer())
  return new Blob([await toggleResidual(raw,base)])
}
