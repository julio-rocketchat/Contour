// The separator cannot collide with a legal canvas key (including quoted dots).
export const SEP = "\u001f";
export const parent = id => id.includes(SEP) ? id.slice(0,id.lastIndexOf(SEP)) : "";
export const leaf = id => id.slice(id.lastIndexOf(SEP)+1);
export const child = (scope,key) => scope ? scope + SEP + key : key;
export const depth = id => id.split(SEP).length;
export function selectedTree(nodes, ids) {
  const result = new Set(ids);
  for (const node of nodes) {
    for (let scope=parent(node.id);scope;scope=parent(scope)) if (ids.has(scope)) {
      result.add(node.id); break;
    }
  }
  return result;
}
export function frameBounds(nodes) {
  let x=Infinity, y=Infinity, right=-Infinity, bottom=-Infinity;
  for (const node of nodes) {
    x=Math.min(x,node.x-28); y=Math.min(y,node.y-52);
    right=Math.max(right,node.x+node.width+28); bottom=Math.max(bottom,node.y+node.height+28);
  }
  return {x,y,width:right-x,height:bottom-y};
}
