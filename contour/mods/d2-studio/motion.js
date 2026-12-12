export function animate(view,key,ms,cx,frame) {
  view[key]?.cancel();
  const start=Date.now();
  function step(cx) {
    const t=view.reducedMotion ? 1 : Math.min(1,Math.max(0,(Date.now()-start)/ms));
    frame(1-(1-t)**3);
    view[key]=t===1 ? null : cx.timer.after(16,step);
    cx.notify();
  }
  step(cx);
}
export function mixPalette(from,to,t) {
  if (t===1) return null;
  const mixed={...to};
  for (const [k,v] of Object.entries(to)) {
    if (!/^#[a-f0-9]{6}$/i.test(v) || !/^#[a-f0-9]{6}$/i.test(from[k])) continue;
    mixed[k]="#"+[1,3,5].map(i=>Math.round(parseInt(from[k].slice(i,i+2),16)*(1-t)+parseInt(v.slice(i,i+2),16)*t).toString(16).padStart(2,"0")).join("");
  }
  return mixed;
}
