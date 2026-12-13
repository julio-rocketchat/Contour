import { div, image, PathBuilder } from "gpui-kit";
import { canvasFont } from "./platform.js";
import { edgeGeometry, edgeLabelBox, primitiveBounds, routePrimitives, screenPoint, shapePrimitives } from "./geometry.js";

function paintPath(primitive, b, position, zoom, window, fill) {
  const builder = fill ? PathBuilder.fill() : PathBuilder.stroke(primitive.width * zoom);
  const px = x => (x - b.x) * zoom, py = y => (y - b.y) * zoom;
  for (const command of primitive.commands) {
    if (command[0] === "M") builder.move_to(px(command[1]), py(command[2]));
    else if (command[0] === "L") builder.line_to(px(command[1]), py(command[2]));
    else if (command[0] === "C") builder.cubic_bezier_to(px(command[5]), py(command[6]),
      px(command[1]), py(command[2]), px(command[3]), py(command[4]));
    else builder.close();
  }
  if (!fill && primitive.dash) builder.dash_array(primitive.dash.map(length => length * zoom));
  const path = window.paint_path(builder.build(), fill ? primitive.fill : primitive.stroke).absolute()
    .left(position.x).top(position.y).w(b.width * zoom).h(b.height * zoom);
  return primitive.opacity == null ? path : path.opacity(primitive.opacity);
}

function paintPrimitives(primitives, camera, window) {
  const result = [], zoom = camera.zoom;
  for (const primitive of primitives) {
    const b = primitiveBounds(primitive), position = screenPoint(b, camera);
    if (primitive.type === "image") {
      result.push(image(primitive.path).absolute().left(position.x).top(position.y)
        .w(b.width * zoom).h(b.height * zoom).opacity(primitive.opacity??1));
      continue;
    }
    if (primitive.type === "text") {
      const box = div().absolute().left(position.x).top(position.y).w(b.width * zoom).h(b.height * zoom).overflow_hidden();
      for (const line of primitive.lines) {
        let text = div().absolute().left((line.x - b.x) * zoom).top((line.y - b.y) * zoom)
          .w(line.width * zoom).h(line.height * zoom).font_family(canvasFont(primitive.fontFamily))
          .text_size(primitive.fontSize * zoom).line_height(primitive.lineHeight / primitive.fontSize)
          .font_weight(primitive.bold ? 700 : 400).text_color(primitive.color).whitespace_nowrap();
        if (primitive.italic) text = text.italic();
        if (primitive.textAlign === "left") text = text.text_left();
        else if (primitive.textAlign === "right") text = text.text_right();
        else text = text.text_center();
        box.child(text.child(line.text));
      }
      result.push(primitive.opacity == null ? box : box.opacity(primitive.opacity));
      continue;
    }
    if (primitive.fill) result.push(paintPath(primitive, b, position, zoom, window, true));
    if (primitive.stroke && primitive.width > 0) result.push(paintPath(primitive, b, position, zoom, window, false));
  }
  return result;
}

export function renderShape(node, camera, colors, window) {
  return paintPrimitives(shapePrimitives(node, colors), camera, window);
}

// Pan, zoom and hover don't change world-space paths. A new graph gives us
// new edge objects; during a gesture only geometry, offsets and ink can vary.
const paintCache = new WeakMap();

function measureEdge(edge, source, target, allNodes, geometry) {
  const label = edge.label && !edge.editing ? edgeLabelBox(edge, source, target, allNodes, geometry) : null;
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
  return { geometry, label, left, top, right, bottom, editing: edge.editing,
    dx: edge.labelOffset?.x, dy: edge.labelOffset?.y };
}

export function renderEdge(edge, sourceNode, targetNode, camera, colors, window, allNodes = [sourceNode, targetNode], painted = null, size = null) {
  const geometry = edgeGeometry(edge, sourceNode, targetNode, allNodes);
  let item = paintCache.get(edge);
  if (item?.geometry !== geometry || item.editing !== edge.editing ||
      item.dx !== edge.labelOffset?.x || item.dy !== edge.labelOffset?.y) {
    item = measureEdge(edge, sourceNode, targetNode, allNodes, geometry);
    paintCache.set(edge, item);
  }
  const { zoom, x, y } = camera;
  if (size && (item.right*zoom+x < 0 || item.bottom*zoom+y < 0 ||
      item.left*zoom+x > size.width || item.top*zoom+y > size.height)) return [];
  const stroke = edge.selected ? colors.accent : edge.stroke ?? colors.stroke;
  const text = edge.fontColor ?? colors.muted;
  if (!item.primitives || item.stroke !== stroke || item.text !== text ||
      item.border !== colors.border || item.panel !== colors.panel) {
    item.primitives = routePrimitives(geometry.route, colors, edge, geometry.curve, false, item.label);
    item.stroke = stroke; item.text = text; item.border = colors.border; item.panel = colors.panel;
  }
  if (painted) painted.set(edge.id, item);
  return paintPrimitives(item.primitives, camera, window);
}
