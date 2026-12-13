import { div, PathBuilder } from "gpui-kit";
import { button, surface } from "./ui.js";
import { worldPoint, screenPoint } from "./geometry.js";

const width=178, height=110;
const maps = new WeakMap();

function mapGeometry(view) {
  const box=view.graphBounds();
  const zoom=Math.min((width-20)/Math.max(1,box.width),(height-20)/Math.max(1,box.height));
  const map={zoom,x:width/2-(box.x+box.width/2)*zoom,y:height/2-(box.y+box.height/2)*zoom};
  // Batch adjacent shapes with the same ink. Only the viewport rectangle
  // changes on pan/zoom, and colors can still animate independently.
  const layers = [];
  let layer;
  for (const n of view.nodes) {
    const selected = view.selection.has(n.id), outline = !!n.container;
    if (!layer || selected !== layer.selected || outline !== layer.outline) {
      layer = { selected, outline, path:outline ? PathBuilder.stroke(1) : PathBuilder.fill() };
      layers.push(layer);
    }
    const p = screenPoint(n,map), w = Math.max(2,n.width*zoom), h = Math.max(2,n.height*zoom);
    const x = p.x, y = p.y, r = x+w, b = y+h;
    if (outline) layer.path.add_polygon([[x+.5,y+.5],[r-.5,y+.5],[r-.5,b-.5],[x+.5,b-.5]],true);
    else layer.path.move_to(x+1,y).line_to(r-1,y).curve_to(r,y+1,r,y)
      .line_to(r,b-1).curve_to(r-1,b,r,b).line_to(x+1,b).curve_to(x,b-1,x,b)
      .line_to(x,y+1).curve_to(x+1,y,x,y).close();
  }
  for (const item of layers) item.path = item.path.build();
  return { map, layers, selection:new Set(view.selection), source:view.graphSource };
}

export function minimap(view, colors) {
  const preview = view.drag && view.drag.kind !== "pan";
  let geometry = maps.get(view.nodes);
  if (preview || !geometry || geometry.source !== view.graphSource ||
      geometry.selection.size !== view.selection.size || [...view.selection].some(id=>!geometry.selection.has(id))) {
    geometry = mapGeometry(view);
    if (!preview) maps.set(view.nodes, geometry);
  }
  const { map, layers } = geometry, { zoom } = map;
  const navigate=(event,cx)=>{
    cx.stop_propagation();
    if (!event.local_position) return;
    view.flight?.cancel();
    const p=worldPoint(view.eventPoint(event),map);
    view.camera.x=view.size.width/2-p.x*view.camera.zoom;
    view.camera.y=view.size.height/2-p.y*view.camera.zoom;
    view.fitPending=false;cx.notify();
  };
  const panel=div().id("minimap").absolute().right(16).bottom(view.size.width<940 && view.dock==="bottom"?124:66).w(width).h(height).rounded(10).border(1).border_color(colors.border)
    .bg(colors.panel).overflow_hidden().cursor_crosshair().on_mouse_down("left",navigate)
    .on_mouse_move((event,cx)=>{if (event.pressed_button==="left" && !view.drag) navigate(event,cx);});
  function rect(box) {
    const p=screenPoint(box,map);
    return div().absolute().left(p.x).top(p.y).w(Math.max(2,box.width*zoom)).h(Math.max(2,box.height*zoom));
  }
  for (const {path,selected} of layers) {
    panel.child(window.paint_path(path,selected ? colors.accent : colors.muted).absolute().left(0).top(0).w(width).h(height));
  }
  const top=worldPoint({x:0,y:0},view.camera);
  return panel.child(rect({...top,width:view.size.width/view.camera.zoom,height:view.size.height/view.camera.zoom}).border(2).border_color(colors.accent));
}

export function presentationBar(view,colors) {
  const {index,slides}=view.presentation;
  return surface(colors).absolute().bottom(18).left(Math.max(8,view.size.width/2-145))
    .child(button("previous","Previous",cx=>view.slide(-1,cx),colors))
    .child(div().px(8).child(index<0?"Overview":(index+1)+" / "+slides.length))
    .child(button("next","Next",cx=>view.slide(1,cx),colors))
    .child(button("exit","Exit",cx=>view.present(cx),colors,{tooltip:"Exit presentation · Esc"}));
}
