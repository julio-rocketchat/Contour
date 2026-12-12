import { child, parent, SEP } from "./hierarchy.js";
import { patchNodes } from "./model.js";

// Collapse each edge to siblings at its lowest common ancestor. Layout is
// bottom-up: container dimensions are known before packing the next level.
export function tidy(source,nodes,edges,vertical=false) {
  const children=new Map(), byId=new Map(), updates=new Map();
  for (const n of nodes) {
    if (n.anchor) continue;
    const item={id:n.id,width:n.width,height:n.height,in:new Set(),out:new Set(),rank:0};
    const scope=parent(n.id);
    if (!children.has(scope)) children.set(scope,[]);
    children.get(scope).push(item);
    byId.set(n.id,item);
  }
  for (const e of edges) {
    const a=e.source.split(SEP), b=e.target.split(SEP);
    let i=0, scope="";
    while(i<a.length && a[i]===b[i]) scope=child(scope,a[i++]);
    if (i===a.length || i===b.length) continue;
    const from=byId.get(child(scope,a[i])), to=byId.get(child(scope,b[i]));
    if (from && to) {from.out.add(to);to.in.add(from);}
  }
  const main=vertical?"height":"width", cross=vertical?"width":"height";
  function pack(scope) {
    const items=children.get(scope), queue=[], layers=[];
    for (const n of items) {
      if (children.has(n.id)) pack(n.id);
      n.pending=n.in.size;
      if (!n.pending) queue.push(n);
    }
    let cursor=0;
    for(let i=0;i<items.length;i++) {
      // A stalled frontier is a cycle. Break it at the first unplaced node.
      if (!queue[i]) {
        while(items[cursor].placed) cursor++;
        queue.push(items[cursor]);
      }
      const n=queue[i]; n.placed=true;
      (layers[n.rank] ??= []).push(n);
      for (const next of n.out) if (!next.placed) {
        next.rank=Math.max(next.rank,n.rank+1);
        if (!--next.pending) queue.push(next);
      }
    }
    let span=0;
    for (const layer of layers) {
      layer.span=layer.reduce((sum,n)=>sum+n[cross]+52,-52);
      span=Math.max(span,layer.span);
    }
    let offset=0;
    for (const layer of layers) {
      let size=0;
      for (const n of layer) {
        let count=0,sum=0;
        for (const before of n.in) if (before.middle!=null) {sum+=before.middle;count++;}
        n.order=count ? sum/count : 0;
        size=Math.max(size,n[main]);
      }
      layer.sort((a,b)=>a.order-b.order);
      let pos=(span-layer.span)/2;
      for (const n of layer) {
        const start=offset+(size-n[main])/2;
        n.x=Math.round(vertical?pos:start);n.y=Math.round(vertical?start:pos);
        n.middle=pos+n[cross]/2;pos+=n[cross]+52;
      }
      offset+=size+96;
    }
    if (scope) {
      const container=byId.get(scope);
      container.width=(vertical?span:offset-96)+64;
      container.height=(vertical?offset-96:span)+88;
    }
  }
  function place(scope,x,y) {
    for (const item of children.get(scope)) {
      const point={x:item.x+x,y:item.y+y};
      if (children.has(item.id)) {
        point.width=item.width;point.height=item.height;
        place(item.id,point.x+32,point.y+56);
      }
      updates.set(item.id,point);
    }
  }
  if (!children.has("")) return source;
  pack("");place("",64,64);
  return patchNodes(source,updates);
}
