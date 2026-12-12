import { div } from "gpui-kit";
import { button, surface } from "./ui.js";
import { worldPoint, screenPoint } from "./geometry.js";

export function minimap(view, colors) {
  const width=178,height=110,box=view.graphBounds();
  const zoom=Math.min((width-20)/Math.max(1,box.width),(height-20)/Math.max(1,box.height));
  const map={zoom,x:width/2-(box.x+box.width/2)*zoom,y:height/2-(box.y+box.height/2)*zoom};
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
  for (const n of view.nodes) {
    const color=view.selection.has(n.id)?colors.accent:colors.muted;
    panel.child(n.container?rect(n).border(1).border_color(color):rect(n).rounded(1).bg(color));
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
