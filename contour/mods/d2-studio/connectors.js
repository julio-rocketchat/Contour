// Lanes are derived, never serialized. A manual bend always wins.
export function distributeRoutes(edges) {
  const pairs=new Map(), outgoing=new Map(),incoming=new Map();
  for (const edge of edges) {
    if (edge.routing!=="adaptive" || edge.source===edge.target || edge.waypoints?.length || edge.via || edge.sourcePort || edge.targetPort) continue;
    const {source:a,target:b}=edge;
    if (edge.label) {
      outgoing.set(a,(outgoing.get(a)||0)+1);
      incoming.set(b,(incoming.get(b)||0)+1);
    }
    const key=a<b?a+"\0"+b:b+"\0"+a;
    if (!pairs.has(key)) pairs.set(key,[]);
    pairs.get(key).push(edge);
  }
  for (const group of pairs.values()) if (group.length>1) {
    group.forEach((e,i)=>{e.lane=i-(group.length-1)/2;e.lanes=group.length;});
  }
  for (const group of pairs.values()) {
    const edge=group[0];
    if (group.length!==1 || !edge.label) continue;
    if (outgoing.get(edge.source)>1) edge.branch="out";
    else if (incoming.get(edge.target)>1) edge.branch="in";
  }
  return edges;
}

// Prefer the independent leg of a fork over its shared trunk. Manual
// displacement remains relative to this same anchor through drag and reload.
export function labelLeg(route,branch) {
  const last=route.length-1;
  if (branch && last>=3) {
    const i=branch==="out"?last:1;
    if (Math.hypot(route[i].x-route[i-1].x,route[i].y-route[i-1].y)>=36) return i;
  }
  let length=-1,index=1;
  for (let i=1;i<=last;i++) {
    if (last>1 && (i===1 && branch==="out" || i===last && branch==="in")) continue;
    const d=Math.hypot(route[i].x-route[i-1].x,route[i].y-route[i-1].y);
    if (d>length) {length=d;index=i;}
  }
  return index;
}

// Emit true cubics, not a sampled polyline, through the same clipping code
// used for curved arrows. Bound every radius by half of both adjacent legs.
export function roundedRoute(route,radius,line,cubic) {
  let cursor=route[0];
  for (let i=1;i<route.length;i++) {
    const a=route[i-1], b=route[i], c=route[i+1];
    if (!radius || !c) {line(cursor,b);cursor=b;continue;}
    const dx=a.x-b.x,dy=a.y-b.y,ex=c.x-b.x,ey=c.y-b.y;
    if (Math.abs(dx*ey-dy*ex)<1e-6) {line(cursor,b);cursor=b;continue;}
    const first=Math.hypot(dx,dy), second=Math.hypot(ex,ey), r=Math.min(radius,first/2,second/2);
    const from={x:b.x+dx*r/first,y:b.y+dy*r/first}, to={x:b.x+ex*r/second,y:b.y+ey*r/second};
    line(cursor,from);
    cubic([from,{x:b.x+dx*r*.448/first,y:b.y+dy*r*.448/first},{x:b.x+ex*r*.448/second,y:b.y+ey*r*.448/second},to]);
    cursor=to;
  }
}
