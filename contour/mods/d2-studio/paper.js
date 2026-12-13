// All patterns share the document origin, even across negative pan offsets.
export const backgrounds = [["plain","Plain"],["dots","Dots"],["grid","Grid"],["iso","Isometric"],["cross","Crosshair"]];
export function paperLines(kind, camera, size, segment, dash) {
  if (kind === "plain") return;
  const {width:w,height:h}=size, base=16*camera.zoom;
  if (!(w>0 && h>0 && base>0)) return;
  const minimum=Math.max(15,Math.sqrt(w*h/4800));
  const pitch=base*2**Math.ceil(Math.log2(minimum/base));
  const mod=(a,b)=>((a%b)+b)%b;
  const x=mod(camera.x,pitch), y=mod(camera.y,pitch);
  if (kind === "iso") {
    const slope=1/Math.sqrt(3), dy=2*pitch*slope;
    for (const sign of [-1,1]) {
      const shift=sign*slope*w, origin=camera.y-sign*slope*camera.x;
      for (let b=mod(origin,dy)-Math.ceil(Math.max(0,shift)/dy)*dy;b<h+Math.max(0,-shift);b+=dy) segment(0,b,w,b+shift);
    }
  }
  if (kind === "grid" || kind === "iso") {
    for (let i=x;i<w;i+=pitch) segment(i,0,i,h);
    if (kind === "grid") for (let j=y;j<h;j+=pitch) segment(0,j,w,j);
    return;
  }
  if (dash) {
    // Let GPUI repeat the marks. A dense grid otherwise crosses the JS/native
    // boundary thousands of times on every pan. Export still uses segments.
    const length=kind==="cross"?4:1.4, r=length/2;
    dash([length,pitch-length]);
    for (let j=y;j<h;j+=pitch) segment(x-r,j,w,j);
    if (kind==="cross") for (let i=x;i<w;i+=pitch) segment(i,y-r,i,h);
    return;
  }
  for (let i=x;i<w;i+=pitch) for (let j=y;j<h;j+=pitch) {
    if (kind==="cross") {segment(i-2,j,i+2,j);segment(i,j-2,i,j+2);}
    else segment(i-.7,j,i+.7,j);
  }
}
export function paperWeight(kind) {return kind==="dots" ? 1.4 : kind==="cross" ? 1 : .65;}

// Flatten against the paper once so intersecting strokes never darken each other.
// Keep the saved Faint / Soft / Defined values as relative strengths.
export function paperColor(kind, colors, strength, zoom = 1) {
  const density = kind === "dots" ? 0.4 : kind === "cross" ? 0.32 : 0.25;
  const alpha = strength / 100 * density * Math.min(1, Math.sqrt(zoom));
  let stroke = "#";
  for (let i = 1; i < 7; i += 2) {
    const bg = parseInt(colors.bg.slice(i, i + 2), 16);
    const ink = parseInt(colors.muted.slice(i, i + 2), 16);
    stroke += Math.round(bg + (ink - bg) * alpha).toString(16).padStart(2, "0");
  }
  return stroke;
}
