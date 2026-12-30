import { meshFrom, meshError } from "./mesh.js";

function meshFrame(points) {
  const lo = [Infinity,Infinity,Infinity], hi = [-Infinity,-Infinity,-Infinity];
  for (let i = 0; i < points.length; i++) {
    const axis = i % 3, val = points[i];
    lo[axis] = Math.min(lo[axis], val); hi[axis] = Math.max(hi[axis], val);
  }
  const size = hi.map((x, i) => x - lo[i]);
  const center = hi.map((x, i) => (lo[i]+x)/2);
  const radius = Math.hypot(...size) / 2;
  if (!Number.isFinite(radius) || radius <= 0) meshError();
  for (let i = 0; i < points.length; i++) points[i] = (points[i] - center[i%3]) / radius;
  return size;
}

function meshProgram(gl) {
  const program = gl.createProgram();
  function attach(type, code) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, code);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) meshError();
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  attach(gl.VERTEX_SHADER, "#version 300 es\n" + [
    "layout(location=0) in vec3 point;",
    "uniform mat3 turn;",
    "uniform vec2 scale;",
    "uniform float reliefScale;",
    "out float relief;",
    "out vec3 p;",
    "void main() {",
    "  relief = reliefScale>0. ? .29*smoothstep(.64,.96,point.z*reliefScale)-.06 : 0.;",
    "  p = turn * point;",
    "  gl_Position = vec4(p.xy * scale, -p.z * .8, 1.0);",
    "}"
  ].join("\n"));
  attach(gl.FRAGMENT_SHADER, "#version 300 es\n" + [
    "precision highp float;",
    "in vec3 p;",
    "in float relief;",
    "uniform vec3 tint;",
    "out vec4 finalColor;",
    "void main() {",
    "  vec3 n = normalize(cross(dFdx(p),dFdy(p)));",
    "  float key = max(0.,dot(n,normalize(vec3(-.54,.70,.48))));",
    "  float fill = max(0.,dot(n,normalize(vec3(.8,.3,.2))));",
    "  float back = max(0.,dot(n,normalize(vec3(.5,.8,-.4))));",
    "  float glint = pow(max(0.,dot(n,normalize(vec3(-.38,.46,1.)))),14.);",
    "  float edge = pow(1.-clamp(n.z,0.,1.),3.);",
    "  vec3 light = tint * (.49 + .09*n.y + .47*key + .24*fill + .065*p.z);",
    "  light += vec3(.91,.95,1.) * (.11*glint + .18*back + .035*edge);",
    "  finalColor = vec4(light + tint*relief, 1.);",
    "}"
  ].join("\n"));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) meshError();
  return program;
}

function orientation(azimuth, pitch) {
  const c=Math.cos(azimuth), s=Math.sin(azimuth), u=Math.cos(pitch), v=Math.sin(pitch);
  return [c,-s*v,s*u, s,c*v,-c*u, 0,u,v];
}

async function sceneFor(file,color,emphasizeRelief=false) {
  const mesh=await meshFrom(file);
  // Never normalize the cached source in-place. It may also be used for measurements.
  const points=mesh.points.slice();
  const dims=meshFrame(points);
  const flat=dims[2] < Math.max(dims[0],dims[1])*.28;
  const azimuth=flat ? -.29 : -.65, pitch=flat ? 1.08 : .39;
  const first=orientation(azimuth,pitch);
  let halfW=.001, halfH=.001;
  for (let i=0; i<points.length; i+=3) {
    halfW=Math.max(halfW,Math.abs(first[0]*points[i]+first[3]*points[i+1]));
    halfH=Math.max(halfH,Math.abs(first[1]*points[i]+first[4]*points[i+1]+first[7]*points[i+2]));
  }
  const toTint=value=>{
    const hex=typeof value==="string"&&/^#[\da-f]{6}$/i.test(value) ? value : "#B8BDC3";
    return hex.slice(1).match(/../g).map(s=>Math.max(28,parseInt(s,16))/255);
  };
  // Only an explicit, aligned series palette maps its known 3MF objects.
  const palette=Array.isArray(color)&&color.length===mesh.groups?.length ? color.map(toTint) : null;
  const tint=toTint(Array.isArray(color)?color[0]:color);
  const count=mesh.faces?.length ?? points.length/3;
  const groups=palette||mesh.groups?.some(group=>group.tint)
    ? mesh.groups.map((group,i)=>({...group,tint:group.tint||palette?.[i]||tint}))
    : [{first:0,count,tint}];
  const diameter=Math.hypot(...dims);
  const above={halfW:Math.max(.001,dims[0]/diameter),halfH:Math.max(.001,dims[1]/diameter)};
  // A true top projection hides vertical walls. On relief kits distinguish
  // the top ridges from the base by brightness, without changing geometry.
  const reliefScale=emphasizeRelief&&dims[2]>0?diameter/dims[2]:0;
  return {points,faces:mesh.faces,groups,azimuth,pitch,halfW,halfH,above,reliefScale};
}

function screenFit(scene,w,h) {
  return .86*Math.min(w/scene.halfW,h/scene.halfH,Math.min(w,h)*1.5);
}

function gpuRenderer(gl,scene) {
  const program=meshProgram(gl), buffers=[];
  gl.useProgram(program);
  gl.enable(gl.DEPTH_TEST);
  gl.clearColor(0,0,0,0);
  function upload(type, data) {
    const buffer=gl.createBuffer();
    buffers.push(buffer);
    gl.bindBuffer(type,buffer);
    gl.bufferData(type,data,gl.STATIC_DRAW);
  }
  upload(gl.ARRAY_BUFFER,scene.points);
  gl.vertexAttribPointer(0,3,gl.FLOAT,false,0,0);
  gl.enableVertexAttribArray(0);
  if (scene.faces) upload(gl.ELEMENT_ARRAY_BUFFER,scene.faces);
  if (gl.getError()!==gl.NO_ERROR) meshError();
  const tint=gl.getUniformLocation(program,"tint");
  gl.uniform1f(gl.getUniformLocation(program,"reliefScale"),scene.reliefScale);
  const turn=gl.getUniformLocation(program,"turn"), scale=gl.getUniformLocation(program,"scale");
  const indexed=!!scene.faces;
  scene.points=scene.faces=null;
  return {
    paint(w,h,rotation,fit) {
      gl.viewport(0,0,w,h);
      gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
      gl.uniformMatrix3fv(turn,false,rotation);
      gl.uniform2f(scale,fit/w,fit/h);
      for (const group of scene.groups) {
        gl.uniform3fv(tint,group.tint);
        if (indexed) gl.drawElements(gl.TRIANGLES,group.count,gl.UNSIGNED_INT,4*group.first);
        else gl.drawArrays(gl.TRIANGLES,group.first,group.count);
      }
    },
    dispose() {
      buffers.forEach(buffer=>gl.deleteBuffer(buffer));
      gl.deleteProgram(program);
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    }
  };
}

// CPU z-buffer for browsers without accelerated WebGL. Rasterize the same triangles;
// sorting polygon centres would give incorrect results for intersecting surfaces.
function softwareRenderer(ctx,scene) {
  const p=scene.points, index=scene.faces;
  let projected=new Float32Array(p.length), image, depth;
  return {
    paint(w,h,t,fit) {
      if (!image || image.width!==w || image.height!==h) {
        image=ctx.createImageData(w,h);
        depth=new Float32Array(w*h);
      }
      const rgba=image.data;
      rgba.fill(0);
      depth.fill(-Infinity);
      const q=projected, factor=fit*.5;
      for (let i=0; i<p.length; i+=3) {
        const x=p[i], y=p[i+1], z=p[i+2];
        q[i]=w*.5+factor*(t[0]*x+t[3]*y);
        q[i+1]=h*.5-factor*(t[1]*x+t[4]*y+t[7]*z);
        q[i+2]=factor*(t[2]*x+t[5]*y+t[8]*z);
      }
      for (const {first,count,tint} of scene.groups) {
        for (let i=first; i<first+count; i+=3) {
          const a=index?3*index[i]:3*i, b=index?3*index[i+1]:a+3, c=index?3*index[i+2]:a+6;
          const x=q[a], y=q[a+1], z=q[a+2];
          const ux=q[b]-x, uy=q[b+1]-y, uz=q[b+2]-z;
          const vx=q[c]-x, vy=q[c+1]-y, vz=q[c+2]-z;
          const det=ux*vy-uy*vx;
          if (Math.abs(det)<1e-6) continue;
          const x0=Math.max(0,Math.ceil(Math.min(x,q[b],q[c])-.5));
          const y0=Math.max(0,Math.ceil(Math.min(y,q[b+1],q[c+1])-.5));
          const x1=Math.min(w-1,Math.floor(Math.max(x,q[b],q[c])-.5));
          const y1=Math.min(h-1,Math.floor(Math.max(y,q[b+1],q[c+1])-.5));
          if (x1<x0 || y1<y0) continue;
          const du=vy/det, dv=-uy/det;
          let lit=false, red=0, green=0, blue=0;
          for (let row=y0; row<=y1; row++) {
            let u=((x0+.5-x)*vy-(row+.5-y)*vx)/det;
            let v=((row+.5-y)*ux-(x0+.5-x)*uy)/det;
            let k=row*w+x0;
            for (let col=x0; col<=x1; col++,u+=du,v+=dv,k++) {
              if (u<-.00001 || v<-.00001 || u+v>1.00001) continue;
              const pixelZ=z+u*uz+v*vz;
              if (depth[k]>=pixelZ) continue;
              if (!lit) {
                const rx=uy*vz-uz*vy, ry=ux*vz-uz*vx;
                const m=Math.sign(det)/Math.sqrt(rx*rx+ry*ry+det*det);
                const nx=rx*m, ny=ry*m, nz=det*m;
                const key=Math.max(0,-.54*nx+.70*ny+.48*nz);
                const fill=Math.max(0,.91*nx+.34*ny+.23*nz);
                const back=Math.max(0,.49*nx+.78*ny-.39*nz);
                const glint=Math.pow(Math.max(0,-.326*nx+.395*ny+.86*nz),14);
                const glow=.11*glint+.18*back+.035*(1-nz)**3;
                let light=.49+.09*ny+.47*key+.24*fill+.065*pixelZ/factor;
                if (scene.reliefScale) {
                  const height=(p[a+2]+p[b+2]+p[c+2])*scene.reliefScale/3;
                  const mix=Math.min(1,Math.max(0,(height-.64)/.32));
                  light+=.29*mix*mix*(3-2*mix)-.06;
                }
                red=(tint[0]*light+.91*glow)*255;
                green=(tint[1]*light+.95*glow)*255;
                blue=(tint[2]*light+glow)*255;
                lit=true;
              }
              depth[k]=pixelZ;
              rgba[4*k]=red; rgba[4*k+1]=green; rgba[4*k+2]=blue; rgba[4*k+3]=255;
            }
          }
        }
      }
      ctx.putImageData(image,0,0);
    },
    dispose() { image=depth=projected=null; }
  };
}

export async function renderThumbnail(file,color) {
  const scene=await sceneFor(file,color);
  const canvas=document.createElement("canvas");
  const w=canvas.width=960, h=canvas.height=720;
  const ctx=canvas.getContext("2d");
  if (!ctx) meshError();
  const renderer=softwareRenderer(ctx,scene);
  renderer.paint(w,h,orientation(scene.azimuth,scene.pitch),screenFit(scene,w,h)*.98);
  renderer.dispose();
  const out=document.createElement("canvas");
  out.width=w/1.5; out.height=h/1.5;
  const sm=out.getContext("2d");
  sm.imageSmoothingQuality="high";
  sm.filter="drop-shadow(0px 8px 10px rgba(0,0,0,.13))";
  sm.drawImage(canvas,0,0,out.width,out.height);
  return new Promise((resolve,reject)=>out.toBlob(blob=>blob?resolve(blob):reject(new Error("Aperçu indisponible.")),"image/webp",.9));
}

export async function show3d(container,file,color,{emphasizeRelief=false}={}) {
  const scene=await sceneFor(file,color,emphasizeRelief);
  let canvas=document.createElement("canvas");
  // Some browsers expose WebGL via a software driver. For those contexts
  // use the bounded CPU renderer to avoid duplicating large buffers.
  let gl=canvas.getContext("webgl2",{alpha:true,antialias:true,powerPreference:"low-power",failIfMajorPerformanceCaveat:true});
  if (gl) {
    const ext=gl.getExtension("WEBGL_debug_renderer_info");
    const device=ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : "";
    if (/swiftshader|llvmpipe|mesa offscreen|software rasterizer/i.test(device)) {
      gl.getExtension("WEBGL_lose_context")?.loseContext();
      canvas=document.createElement("canvas");
      gl=null;
    }
  }
  canvas.tabIndex=0;
  canvas.setAttribute("aria-label","Modèle 3D. Glisser pour tourner, pincer ou utiliser la molette pour zoomer. Double clic pour réinitialiser.");
  canvas.style.cssText="display:block;width:100%;height:100%;touch-action:none;cursor:grab;user-select:none;filter:drop-shadow(0 10px 12px rgb(0 0 0 / 10%))";

  const events=new AbortController();
  let renderer, observer, pending=0, disposed=false;
  function cleanup() {
    if (disposed) return;
    disposed=true;
    events.abort();
    observer?.disconnect();
    if (pending) cancelAnimationFrame(pending);
    renderer?.dispose();
    canvas.remove();
  }
  try {
    renderer=gl?gpuRenderer(gl,scene):softwareRenderer(canvas.getContext("2d"),scene);
    const initialAzimuth=scene.azimuth, initialPitch=scene.pitch;
    let azimuth=initialAzimuth,pitch=initialPitch,zoom=1;
    function draw() {
      pending=0;
      if (disposed) return;
      const ratio=Math.min(window.devicePixelRatio || 1,gl?2:1.5,(gl?2304:1024)/Math.max(1,canvas.clientWidth,canvas.clientHeight));
      const w=Math.max(1,Math.round(canvas.clientWidth*ratio));
      const h=Math.max(1,Math.round(canvas.clientHeight*ratio));
      if (canvas.width!==w || canvas.height!==h) { canvas.width=w; canvas.height=h; }
      renderer.paint(w,h,orientation(azimuth,pitch),screenFit(scene,w,h)*zoom);
    }
    function redraw() {
      if (!pending && !disposed) pending = requestAnimationFrame(draw);
    }
    const clampZoom = value => Math.max(.25, Math.min(7, value));
    function reset() { azimuth = initialAzimuth; pitch = initialPitch; zoom = 1; redraw(); }
    const pointers = new Map();
    function separation() {
      const [a,b] = pointers.values();
      return b ? Math.max(1, Math.hypot(a.x-b.x, a.y-b.y)) : 0;
    }
    const on = (name, fn) => canvas.addEventListener(name, fn, { passive:false, signal:events.signal });
    on("pointerdown", e => {
      if (e.button !== 0) return;
      canvas.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, { x:e.clientX, y:e.clientY });
      canvas.style.cursor = "grabbing";
    });
    on("pointermove", e => {
      const previous = pointers.get(e.pointerId);
      if (!previous) return;
      const gap = separation();
      pointers.set(e.pointerId, { x:e.clientX, y:e.clientY });
      if (gap) zoom = clampZoom(zoom * separation()/gap);
      else {
        const speed = 3.8 / Math.max(240, Math.min(canvas.clientWidth,canvas.clientHeight));
        azimuth -= (e.clientX-previous.x)*speed;
        pitch += (e.clientY-previous.y)*speed;
      }
      redraw();
    });
    function release(e) {
      pointers.delete(e.pointerId);
      if (!pointers.size) canvas.style.cursor = "grab";
    }
    for (const event of ["pointerup","pointercancel","lostpointercapture"]) on(event, release);
    on("dblclick", reset);
    on("wheel", e => {
      e.preventDefault();
      zoom = clampZoom(zoom * Math.exp(-e.deltaY * (e.deltaMode ? .035 : .0015)));
      redraw();
    });
    on("keydown", e => {
      switch (e.key) {
        case "ArrowLeft": azimuth += .15; break;
        case "ArrowRight": azimuth -= .15; break;
        case "ArrowUp": pitch -= .15; break;
        case "ArrowDown": pitch += .15; break;
        case "+": case "=": zoom = clampZoom(zoom*1.15); break;
        case "-": zoom = clampZoom(zoom/1.15); break;
        case "0": case "Home": reset(); break;
        default: return;
      }
      e.preventDefault(); redraw();
    });
    cleanup.reset = reset;
    cleanup.top = () => {
      azimuth=0;pitch=Math.PI/2;
      const w=canvas.width,h=canvas.height;
      zoom=clampZoom(screenFit(scene.above,w,h)/screenFit(scene,w,h));
      redraw();
    };
    cleanup.zoom = factor => {
      if (Number.isFinite(factor) && factor>0) { zoom=clampZoom(zoom*factor); redraw(); }
    };
    observer = new ResizeObserver(redraw);
    container.replaceChildren(canvas);
    observer.observe(canvas);
    draw();
    return cleanup;
  } catch (error) {
    cleanup();
    throw error;
  }
}
