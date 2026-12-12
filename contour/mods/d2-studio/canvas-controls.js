import { div } from "gpui-kit";
import { h_flex, v_flex, Input } from "gpui-base";
import { button, surface, scrollBoundary } from "./ui.js";
import { textControls } from "./controls.js";
import { shapeStyle } from "./studio-tools.js";
import { colorHex } from "./color-picker.js";
import { MONO } from "./design.js";
import { SEP } from "./hierarchy.js";

export function selectionBar(view, colors) {
  const box=view.graphBounds(true,true);
  if (!box) return div();
  const edge=view.selectedEdge && view.edges.find(e=>e.id===view.selectedEdge);
  const node=view.selectionSize===1 ? view.nodeById.get(view.inspectorId) : null;
  const bar=surface(colors).absolute().gap(2).on_mouse_down("left",(_,cx)=>cx.stop_propagation());
  let width=10;
  const add=(icon,title,fn,label=null)=>{
    const control=button("quick-"+icon,title,fn,colors,{icon:label?null:icon,iconOnly:true}).size(32).px(3);
    if (label) control.child(label);
    bar.child(control);width+=34;
  };
  for (const field of ["fill","stroke","fontColor"]) {
    const target=view.colorTarget(field);
    if (!target || (field==="fontColor" && (edge || node?.shape!=="text")) || (field==="stroke" && node?.shape==="image")) continue;
    const value=colorHex(view.colorValue(target.item,target.kind,field));
    add(field,field==="fill"?"Fill color":field==="stroke"?"Stroke color":"Text color",cx=>view.colorPicker.open(field,cx),
      div().size(17).rounded(field==="stroke"?4:9).border(field==="stroke"?2:1).border_color(field==="stroke"?value:colors.muted).bg(field==="stroke" || value==="transparent" ? colors.panel : value));
  }
  if (node?.shape==="image") add("image","Replace image",cx=>cx.spawn(async cx=>view.chooseImage(cx,node.id)));
  if (node?.shape==="image" && view.size.width>=390) {
    const alpha=node.opacity??1;
    add("alpha","Cycle opacity",cx=>view.changeNode(node.id,{opacity:alpha<=.25?1:alpha-.25},cx),div().text_size(11).child(Math.round(alpha*100)+"%"));
    add("fit","Restore proportions",cx=>view.restoreImageSize(node.id,cx));
  } else if (node && node.shape!=="image" && view.size.width>=390) {
    add("bold","Bold",cx=>view.applyText({bold:!node.bold},cx),div().font_bold().text_color(node.bold?colors.accent:colors.fg).child("B"));
    const align=node.textAlign??"center",next={left:"center",center:"right",right:"left"}[align];
    const lines=v_flex().w(14).gap(3);
    for (const w of [14,9,12]) lines.child(div().w(w).ml(align==="left"?0:(14-w)/(align==="center"?2:1)).h(1).bg(colors.fg));
    add("align","Align "+next,cx=>view.applyText({textAlign:next},cx),lines);
    if (node.shape==="text") {
      const size=node.fontSize??14;
      add("size","Cycle font size",cx=>view.applyText({fontSize:[12,14,16,20,24,32].find(n=>n>size)??12},cx),div().child(String(size)));
    }
  }
  if (view.selection.size>1) add("group","Group · ⌘G",cx=>view.group("group",cx),div().child("G"));
  if (edge) {
    const next={adaptive:"straight",straight:"curved",curved:"adaptive"}[edge.routing];
    add("arrow","Route: "+edge.routing+" · change to "+next,cx=>view.setRouting(next,cx));
    add("dash","Toggle dashed line",cx=>view.changeEdge(edge.id,{dash:!edge.dash},cx),div().child(edge.dash?"—":"- -"));
    if (view.size.width>=390) {
      const size=edge.width??1.5;
      add("weight","Cycle line width",cx=>view.changeEdge(edge.id,{width:size<2?2:size<3?3:1},cx),div().w(15).h(Math.min(8,size)).bg(colors.fg));
      const head=edge.endHead??"triangle",next={triangle:"diamond",diamond:"circle",circle:"box"}[head]??"triangle";
      if(edge.operator!=="--") add(head==="box"?"rectangle":head==="triangle"?"arrow-tip":head,"Change tip to "+next,cx=>view.changeEdge(edge.id,{endHead:next},cx),head==="triangle"?div().child("▷"):null);
    }
  }
  if (view.selectionSize===1) add("edit","Edit label · F2",cx=>view.startLabelEdit(cx),div().text_size(14).child("Aa"));
  else add("library","Arrange selection",cx=>view.toggleMenu("arrange",cx));
  if (view.size.width>360) {
    add("duplicate","Duplicate · ⌘D",cx=>view.duplicateSelection(cx));
    add("trash","Delete",cx=>view.deleteSelection(cx));
  }
  add("sliders","Properties",cx=>view.toggleInspector(cx,true));
  const {x,y,zoom}=view.camera, top=box.y*zoom+y, lower=top+box.height*zoom;
  const min=view.dock==="top"?76:12, max=view.size.height-(view.dock==="bottom"?118:65);
  const left=Math.max(8,Math.min(view.size.width-width-8,x+(box.x+box.width/2)*zoom-width/2));
  const anchor=top-72>=min ? top-72 : lower+26<=max ? lower+26 : min;
  return bar.left(left).top(Math.max(8,Math.min(max,anchor)));
}

export function inspectorPanel(view,c,title) {
  const heading=h_flex().gap(4).items_center().child(div().flex_1().font_medium().child(title))
    .child(button("pin-inspector","Pin",cx=>{view.inspecting=true;view.preference("pinInspector",!view.pinInspector,cx);},c,{selected:view.pinInspector,tooltip:"Keep properties open across selections"}))
    .child(button("close-inspector","Close properties",cx=>view.toggleInspector(cx,false),c,{icon:"close",iconOnly:true}));
  return v_flex().id("properties-"+title).w(view.panelWidth).max_h(Math.max(150,view.size.height-112)).overflow_y_scroll()
    .p(14).gap(10).bg(c.panel).border(1).border_color(c.border).rounded(14).shadow_md().cursor_default()
    .on_mouse_down("left",(_,cx)=>cx.stop_propagation()).on_mouse_down("right",(_,cx)=>cx.stop_propagation()).child(heading);
}

export function inspectorShell(view,panel,c) {
  if(view.selectionSize===1) panel.child(button("jump-source",(view.inspectorId || view.selectedEdge).split(SEP).join("."),cx=>view.revealSource(cx),c,{icon:"code",tooltip:"Reveal declaration in D2"}).font_family(MONO).text_size(12).overflow_hidden());
  return scrollBoundary("inspector-scroll",panel).absolute().right(12).top(view.dock==="top"?76:12).w(view.panelWidth)
    .child(div().id("resize-inspector").absolute().left(-4).top(12).bottom(12).w(10).cursor_col_resize().tooltip("Drag to resize properties")
      .on_mouse_down("left",(e,cx)=>{cx.stop_propagation();view.panelResize={x:e.position.x,width:view.panelWidth};}));
}

export function bulkInspector(view, colors) {
  const item = view.commonStyle;
  const panel=inspectorPanel(view,colors,"Selection")
    .child(textControls(view, item, colors));
  if (view.selection.size) panel.child(shapeStyle(view, item, colors));
  if (view.edgeSelection.size) {
    const row = h_flex().gap(4);
    for (const width of [1, 2, 3]) row.child(button(`bulk-line-${width}`, `${width} px`, cx => view.applyStyle({ kind: "any", values: { width } }, cx), colors, { selected: item.width === width }));
    panel.child(div().text_size(12).text_color(colors.muted).child("Arrows")).child(row)
      .child(button("bulk-dash", item.dash ? "Dashed line" : item.dash === null ? "Mixed line styles" : "Solid line", cx => view.applyStyle({ kind: "any", values: { dash: !item.dash } }, cx), colors, { selected: !!item.dash }));
  }
  return inspectorShell(view,panel,colors);
}

export function contextMenu(view, colors) {
  const actions = [];
  if (!view.selectionSize) {
    actions.push(["paste", "Paste here", cx => view.pasteSelection(cx, view.menuPoint)],
      ["select-all", "Select all", cx => view.selectAll(cx)], ["fit", "Fit to content", cx => view.fit(cx)],
      ["find", "Find on canvas", cx => view.openSearch(cx)]);
    actions.push(["commands","Commands…   ·   ⌘K",cx=>view.commands.open(cx)],["themes","Diagram themes…",cx=>view.toggleMenu("themes",cx)]);
  } else {
    if (view.selectionSize === 1) {
      actions.push(["label", "Edit label   ·   F2", cx => view.startLabelEdit(cx)]);
      if (view.selection.size) actions.push(["connect", "Add connected shape   ·   ⌥→", cx => view.addConnected([1, 0], cx)]);
      const edge = view.edges.find(e => e.id === view.selectedEdge);
      if (edge?.labelOffset) actions.push(["reset", "Reset label position", cx => view.positionArrowLabel(edge, null, cx)]);
      actions.push(["copy-style", "Copy style   ·   ⌥⌘C", cx => view.copyStyle(cx)]);
      actions.push(["source","Reveal in D2",cx=>view.revealSource(cx)]);
    } else {
      actions.push(["arrange", "Arrange…", cx => view.toggleMenu("arrange", cx)]);
      if (view.selection.size>1) actions.push(["group","Group   ·   ⌘G",cx=>view.group("group",cx)]);
    }
    actions.push(["style","Properties…",cx=>view.toggleInspector(cx,true)]);
    if (view.copiedStyle) actions.push(["paste-style", "Paste style   ·   ⌥⌘V", cx => view.pasteStyle(cx)]);
    actions.push(["fit-selection", "Zoom to selection   ·   2", cx => view.fitSelection(cx)],
      ["copy", "Copy", cx => view.copySelection(cx)], ["cut", "Cut", cx => view.cutSelection(cx)],
      ["duplicate", "Duplicate", cx => view.duplicateSelection(cx)], ["delete", "Delete", cx => view.deleteSelection(cx)]);
  }
  const width = 246, height = Math.min(actions.length * 32 + 14, view.size.height - 16);
  const left = Math.max(8, Math.min(view.menuScreen.x, view.size.width - width - 8));
  const top = Math.max(8, Math.min(view.menuScreen.y, view.size.height - height - 8));
  const menu = v_flex().id("canvas-context").w(width).max_h(height).overflow_y_scroll().p(6)
    .bg(colors.panel).border(1).border_color(colors.border).rounded(12).shadow_md().cursor_default()
    .on_mouse_down("left", (_, cx) => cx.stop_propagation()).on_mouse_down("right", (_, cx) => cx.stop_propagation())
    .on_mouse_down_out((_, cx) => { if (view.activeMenu === "context") { view.activeMenu = null; cx.notify(); } });
  for (const [id, label, action] of actions) menu.child(button(`context-${id}`, label, cx => {
    view.activeMenu = null;
    action(cx);
    cx.notify();
  }, colors).flex_none().w_full().justify_start().text_color(id === "delete" ? colors.error : colors.fg));
  return scrollBoundary("context-scroll", menu).absolute().left(left).top(top).w(width);
}

export function searchBar(view, colors) {
  const count = view.matches.length;
  return surface(colors).absolute().top(76).right(16).gap(4).cursor_default()
    .on_mouse_down("left", (_, cx) => cx.stop_propagation()).on_mouse_down("right", (_, cx) => cx.stop_propagation())
    .child(Input.new(view.searchInput).h(32).w(Math.max(110, Math.min(214, view.size.width - 236))).bg(colors.bg).px(8).rounded(6).text_color(colors.fg))
    .child(div().px(4).text_size(12).text_color(colors.muted).child(count ? `${view.matchIndex + 1} / ${count}` : view.searchInput.value().trim() ? "No results" : ""))
    .child(button("find-prev", "Prev", cx => view.findStep(-1, cx), colors))
    .child(button("find-next", "Next", cx => view.findStep(1, cx), colors))
    .child(button("find-close", "Close search", cx => view.closeSearch(cx), colors, { icon: "close", iconOnly: true }));
}
