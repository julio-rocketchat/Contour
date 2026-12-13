import { BoxIndex } from './connectors.js';
import { edgeGeometry, edgeLabelBox, worldPoint } from './geometry.js';
import { nodeTextBox } from './text.js';

// A camera change never changes world-space bounds. Keep the same entry for
// painting and hit testing, including curves and displaced arrow captions.
const edges = new WeakMap();
export function edgeItem(edge, source, target, nodes) {
  const geometry = edgeGeometry(edge, source, target, nodes);
  let item = edges.get(edge);
  if (item?.geometry === geometry && item.editing === edge.editing &&
      item.dx === edge.labelOffset?.x && item.dy === edge.labelOffset?.y) return item;
  const label = edge.label && !edge.editing ? edgeLabelBox(edge, source, target, nodes, geometry) : null;
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  for (const p of geometry.curve || geometry.route) {
    left = Math.min(left, p.x); top = Math.min(top, p.y);
    right = Math.max(right, p.x); bottom = Math.max(bottom, p.y);
  }
  const margin = Math.max(12, (edge.headSize ?? 10) * 2, edge.width ?? 0);
  left -= margin; top -= margin; right += margin; bottom += margin;
  if (label) {
    left = Math.min(left, label.x-1); top = Math.min(top, label.y-1);
    right = Math.max(right, label.x+label.width+1); bottom = Math.max(bottom, label.y+label.height+1);
  }
  item = { geometry, label, left, top, right, bottom, editing:edge.editing,
    dx:edge.labelOffset?.x, dy:edge.labelOffset?.y };
  edges.set(edge, item);
  return item;
}

function nodeBounds(node) {
  if (node.shape !== 'image' || !node.label) return node;
  const label = nodeTextBox(node);
  return { x:label.x, y:node.y, width:label.width, height:label.y+label.height-node.y };
}

const indices = new WeakMap();
export function viewport(view) {
  const { nodes, edges, allNodes, nodeById, graphSource, camera, size } = view;
  const a = worldPoint({x:-24,y:-24},camera), b = worldPoint({x:size.width+24,y:size.height+24},camera);
  // Previews can have private endpoints, temporary bends or in-place edits.
  // Don't install a preview as the index for the committed graph.
  if (nodes.length + edges.length < 128 || view.reconnect || view.labelEdit || view.drag && view.drag.kind !== 'pan') {
    return { nodes:nodes.filter(node => {
      const box = nodeBounds(node);
      return box.x <= b.x && box.y <= b.y && box.x+box.width >= a.x && box.y+box.height >= a.y;
    }), edges };
  }
  let index = indices.get(nodes);
  if (index?.source !== graphSource || !index) {
    index = { source:graphSource, shapes:new BoxIndex(nodes, nodeBounds), arrows:new BoxIndex(edges, edge => {
      const item = edgeItem(edge, nodeById.get(edge.source), nodeById.get(edge.target), allNodes);
      return { x:item.left, y:item.top, width:item.right-item.left, height:item.bottom-item.top };
    }) };
    indices.set(nodes, index);
  }
  return { nodes:index.shapes.ordered(a.x,a.y,b.x,b.y).map(i=>nodes[i]),
    edges:index.arrows.ordered(a.x,a.y,b.x,b.y).map(i=>edges[i]) };
}
