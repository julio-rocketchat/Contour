import { div, image, PathBuilder } from "gpui-kit";
import { canvasFont } from "./platform.js";
import { draftPrimitives, edgeGeometry, primitiveBounds, routePrimitives, screenPoint, shapePrimitives } from "./geometry.js";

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
      result.push(box);
      continue;
    }
    const builder = primitive.fill ? PathBuilder.fill() : PathBuilder.stroke(primitive.width * zoom);
    const px = x => (x - b.x) * zoom, py = y => (y - b.y) * zoom;
    for (const command of primitive.commands) {
      if (command[0] === "M") builder.move_to(px(command[1]), py(command[2]));
      else if (command[0] === "L") builder.line_to(px(command[1]), py(command[2]));
      else if (command[0] === "C") builder.cubic_bezier_to(px(command[5]), py(command[6]),
        px(command[1]), py(command[2]), px(command[3]), py(command[4]));
      else builder.close();
    }
    if (primitive.dash) builder.dash_array(primitive.dash.map(length => length * zoom));
    result.push(window.paint_path(builder.build(), primitive.fill ?? primitive.stroke).absolute()
      .left(position.x).top(position.y).w(b.width * zoom).h(b.height * zoom));
  }
  return result;
}

export function renderShape(node, camera, colors, window) {
  return paintPrimitives(shapePrimitives(node, colors), camera, window);
}

export function renderEdge(edge, sourceNode, targetNode, camera, colors, window, allNodes = [sourceNode, targetNode], painted = null, size = null) {
  const geometry = edgeGeometry(edge, sourceNode, targetNode, allNodes);
  if (size && !edge.label) {
    const points=geometry.curve || geometry.route;
    if (points.every(p=>p.x*camera.zoom+camera.x < -24) || points.every(p=>p.x*camera.zoom+camera.x > size.width+24) ||
        points.every(p=>p.y*camera.zoom+camera.y < -24) || points.every(p=>p.y*camera.zoom+camera.y > size.height+24)) return [];
  }
  const primitives = routePrimitives(geometry.route, colors, false, edge, geometry.curve);
  if (painted) {
    // Hover should not reroute the graph or lay out every label on each mouse move.
    const box = edge.label && !edge.editing ? primitives[primitives.length - 1]?.box : null;
    const label = box && { x: box.x - 7, y: box.y - 4, width: box.width + 14, height: box.height + 8 };
    painted.set(edge.id, { geometry, label });
  }
  return paintPrimitives(primitives, camera, window);
}

export function renderDraft(fromNode, targetWorld, camera, colors, window, routingMode = "adaptive") {
  return paintPrimitives(draftPrimitives(fromNode, targetWorld, colors, routingMode), camera, window);
}
