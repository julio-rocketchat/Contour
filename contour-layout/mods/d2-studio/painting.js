import { div, image, PathBuilder } from "gpui-kit";
import { canvasFont } from "./platform.js";
import { primitiveBounds, routePrimitives, screenPoint, shapePrimitives } from "./geometry.js";
import { edgeItem } from "./viewport.js";
import { LABEL_EM, LABEL_HEIGHT, LABEL_PAD } from "./label-cache.js";

// GPUI elements belong to one render pass. Paths are immutable and can be
// reused while panning. Retain only the last scale of each live primitive.
const paths = new WeakMap();

function percentage(offset, span) {
  const value = offset * 100 / span;
  // Fractional resizes can leave nearly aligned arrowhead corners. Herdr
  // accepts decimal percentages, not JS exponent notation below 1e-6.
  return (value > 0 && value < 1e-6 ? value.toFixed(18) : value) + "%";
}

function buildPath(primitive, b, zoom, fill) {
  const builder = fill ? PathBuilder.fill() : PathBuilder.stroke(primitive.width * zoom);
  // Filled paths have no pixel-width stroke. Native relative coordinates
  // let the same geometry follow the element's bounds at every scale.
  const px = x => fill && b.width ? percentage(x - b.x, b.width) : (x - b.x) * zoom;
  const py = y => fill && b.height ? percentage(y - b.y, b.height) : (y - b.y) * zoom;
  for (const command of primitive.commands) {
    if (command[0] === "M") builder.move_to(px(command[1]), py(command[2]));
    else if (command[0] === "L") builder.line_to(px(command[1]), py(command[2]));
    else if (command[0] === "C") builder.cubic_bezier_to(px(command[5]), py(command[6]),
      px(command[1]), py(command[2]), px(command[3]), py(command[4]));
    else builder.close();
  }
  if (!fill && primitive.dash) builder.dash_array(primitive.dash.map(length => length * zoom));
  return builder.build();
}

function paintPath(primitive, b, position, zoom, window, fill) {
  let item = paths.get(primitive);
  if (!item) {
    item = { bounds:b };
    paths.set(primitive, item);
  }
  if (!fill && item.zoom !== zoom) {
    item.stroke = buildPath(primitive, b, zoom, false);
    item.zoom = zoom;
  }
  const geometry = fill ? item.fill ??= buildPath(primitive, b, zoom, true) : item.stroke;
  const path = window.paint_path(geometry, fill ? primitive.fill : primitive.stroke).absolute()
    .left(position.x).top(position.y).w(b.width * zoom).h(b.height * zoom);
  return primitive.opacity == null ? path : path.opacity(primitive.opacity);
}

function paintPrimitives(primitives, camera, window, size, labels) {
  const result = [], zoom = camera.zoom;
  for (const primitive of primitives) {
    const b = primitive.box ?? paths.get(primitive)?.bounds ?? primitiveBounds(primitive);
    const position = screenPoint(b, camera);
    if (size && (position.x > size.width || position.y > size.height ||
        position.x + b.width * zoom < 0 || position.y + b.height * zoom < 0)) continue;
    if (primitive.type === "image") {
      result.push(image(primitive.path).absolute().left(position.x).top(position.y)
        .w(b.width * zoom).h(b.height * zoom).opacity(primitive.opacity??1));
      continue;
    }
    if (primitive.type === "text") {
      const fontSize = primitive.fontSize * zoom;
      const lineHeight = primitive.lineHeight / primitive.fontSize;
      const single = primitive.lines.length === 1 && primitive.height <= b.height;
      const box = single ? null : div().absolute().left(position.x).top(position.y).w(b.width * zoom).h(b.height * zoom).overflow_hidden();
      for (const line of primitive.lines) {
        if (!line.text) continue;
        const x = (line.x - b.x) * zoom, y = (line.y - b.y) * zoom;
        const left = single ? position.x+x : x, top = single ? position.y+y : y;
        const cached = labels?.lookup(primitive, line);
        if (cached) {
          const align = primitive.textAlign === "left" ? 0 : primitive.textAlign === "right" ? 1 : .5;
          const scale = fontSize / LABEL_EM;
          const sprite = image(cached.path).absolute()
            .left(left + (line.width * zoom - cached.advance * scale) * align - LABEL_PAD * scale)
            .top(top + (line.height * zoom - LABEL_HEIGHT * scale) / 2)
            .w(cached.width * scale).h(LABEL_HEIGHT * scale);
          const opacity = cached.alpha * (single ? primitive.opacity ?? 1 : 1);
          if (opacity !== 1) sprite.opacity(opacity);
          if (single) result.push(sprite);
          else box.child(sprite);
          if (cached.alpha === 1) continue;
        }
        let text = div().absolute().left(left).top(top)
          .w(line.width * zoom).h(line.height * zoom).font_family(canvasFont(primitive.fontFamily))
          .text_size(fontSize).line_height(lineHeight)
          .font_weight(primitive.bold ? 700 : 400).text_color(primitive.color).whitespace_nowrap();
        if (primitive.italic) text = text.italic();
        if (primitive.textAlign === "left") text = text.text_left();
        else if (primitive.textAlign === "right") text = text.text_right();
        else text = text.text_center();
        text.child(line.text);
        const opacity = (single ? primitive.opacity ?? 1 : 1) * (cached ? 1 - cached.alpha : 1);
        if (opacity !== 1) text = text.opacity(opacity);
        if (single) result.push(text.overflow_hidden());
        else box.child(text);
      }
      if (box) result.push(primitive.opacity == null ? box : box.opacity(primitive.opacity));
      continue;
    }
    if (primitive.fill) result.push(paintPath(primitive, b, position, zoom, window, true));
    if (primitive.stroke && primitive.width > 0) result.push(paintPath(primitive, b, position, zoom, window, false));
  }
  return result;
}

const shapes = new WeakMap();
export function renderShape(node, camera, colors, window, size, labels = null) {
  // Source edits replace node objects. Gesture geometry, inline editing,
  // loaded images, and palette previews can change without replacing them.
  let item = shapes.get(node);
  const asset = node.imageState?.asset, loading = node.imageState?.loading;
  if (!item || item.x !== node.x || item.y !== node.y || item.w !== node.width || item.h !== node.height ||
      item.editing !== node.editing || item.asset !== asset || item.loading !== loading ||
      item.error !== node.imageState?.error || item.fill !== (node.fill ?? colors.node) || item.stroke !== (node.stroke ?? colors.stroke) ||
      item.text !== (node.fontColor ?? colors.fg) || item.muted !== colors.muted) {
    item = { x:node.x, y:node.y, w:node.width, h:node.height, editing:node.editing, asset, loading,
      error:node.imageState?.error, fill:node.fill ?? colors.node, stroke:node.stroke ?? colors.stroke, text:node.fontColor ?? colors.fg,
      muted:colors.muted, primitives:shapePrimitives(node, colors) };
    shapes.set(node, item);
  }
  return paintPrimitives(item.primitives, camera, window, size, labels);
}

export function renderEdge(edge, sourceNode, targetNode, camera, colors, window, allNodes = [sourceNode, targetNode], painted = null, size = null, labels = null) {
  const item = edgeItem(edge, sourceNode, targetNode, allNodes);
  const { geometry } = item;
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
  return paintPrimitives(item.primitives, camera, window, size, labels);
}
