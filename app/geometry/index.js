import { analyze, plateThumbnail } from "./parser.js";
import { meshFrom, measure } from "./mesh.js";
import { show3d, renderThumbnail } from "./viewer.js";

export { show3d };

// All slicer values are estimates. Absent values must not turn into zeroes.
export async function inspect(file) {
  const {seconds:s, grams:g, meters:m, ...settings} = await analyze(file);
  const result={s,g,m,...settings};
  if (/\.(3mf|stl|glb)$/i.test(file.name)) {
    try { Object.assign(result,measure(await meshFrom(file))); }
    catch (error) {
      if (!/\.3mf$/i.test(file.name)) throw error;
      // Sliced projects often have settings and toolpaths but no mesh.
    }
  }
  return Object.fromEntries(Object.entries(result).filter(([,v])=>v!=null && (!Array.isArray(v) || v.length)));
}

export async function thumbnail(file, color) {
  if (/\.(3mf|stl|glb)$/i.test(file.name) && typeof document!=="undefined") {
    try { return await renderThumbnail(file,color); } catch { /* try the embedded plate */ }
  }
  if (/\.3mf$/i.test(file.name)) return plateThumbnail(file).catch(()=>null);
  return null;
}
