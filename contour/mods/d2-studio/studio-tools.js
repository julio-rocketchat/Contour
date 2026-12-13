import {shortcuts} from "./commands.js";
import { PALETTES } from "./design.js";
import { backgrounds } from "./paper.js";
import { library } from "./library.js";
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { button, scrollBoundary } from "./ui.js";
import { shapes } from "./shapes.js";

export function choices(colors, id, options, current, action) {
  const row = h_flex().gap(4);
  for (const [value, label] of options) row.child(button(id + "-" + value, label, cx => action(value, cx), colors, { selected: value === current }).flex_1().px(4).text_size(12));
  return row;
}

export function shapeStyle(view, item, colors) {
  const change = (values,cx) => view.applyStyle({ kind:"any", values },cx);
  const panel = v_flex().gap(6).child(div().text_size(12).text_color(colors.muted).child("Border & depth"))
    .child(choices(colors,"border",[[0,"None"],[1,"1 px"],[2,"2 px"],[4,"4 px"]],item.strokeWidth,(strokeWidth,cx)=>change({strokeWidth},cx)))
    .child(h_flex().gap(4).child(button("dashed-border","Dashed",cx=>change({dashed:!item.dashed},cx),colors,{selected:item.dashed}))
      .child(button("shape-shadow","Shadow",cx=>change({shadow:!item.shadow},cx),colors,{selected:item.shadow})));
  if (item.shape === "rectangle" || view.selectionSize > 1) panel.child(choices(colors,"radius",[[0,"Sharp"],[8,"Soft"],[24,"Round"]],item.borderRadius ?? 0,(borderRadius,cx)=>change({borderRadius},cx)));
  return panel;
}

export function connectorControls(view,edge,colors) {
  const change = (values,cx) => view.changeEdge(edge.id,values,cx);
  const group = v_flex().gap(6).child(choices(colors,"direction",[["--","Line"],["->","Arrow"],["<->","Both"]],edge.operator,(operator,cx)=>change({operator},cx)));
  const heads = [["triangle","Tip"],["diamond","Diamond"],["circle","Dot"],["box","Box"]];
  for (const key of edge.operator === "--" ? [] : edge.operator === "<->" ? ["startHead","endHead"] : ["endHead"]) {
    group.child(div().text_size(12).text_color(colors.muted).child(key === "startHead" ? "Start" : "End"));
    group.child(choices(colors,key,heads,edge[key]||"triangle",(head,cx)=>change({[key]:head},cx)));
  }
  if (edge.routing==="adaptive" || edge.waypoints?.length) group.child(choices(colors,"elbow",[[0,"Sharp"],[10,"Soft"],[22,"Round"]],edge.cornerRadius??10,(cornerRadius,cx)=>change({cornerRadius},cx)));
  if (edge.operator!=="--") group.child(choices(colors,"head-size",[[7,"Small tip"],[10,"Medium"],[15,"Large"]],edge.headSize??10,(headSize,cx)=>change({headSize},cx)));
  if (edge.label) group.child(button("plate","Label background",cx=>change({labelPlate:!edge.labelPlate},cx),colors,{selected:edge.labelPlate}));
  group.child(button("add-waypoint","Add waypoint",cx=>{view.reconnect={id:edge.id,end:"waypoint"};view.focus.focus();cx.notify();},colors,{tooltip:"Click on the canvas to place a point. Drag its handle to adjust."}));
  if (edge.via || edge.waypoints?.length) group.child(button("clear-points","Reset route",cx=>change({via:null,waypoints:[]},cx),colors));
  return group;
}

function appearance(view,panel,colors) {
  const section=label=>panel.child(div().mt(4).text_size(12).text_color(colors.muted).child(label));
  panel.child(button("diagram-themes","Diagram themes…",cx=>view.toggleMenu("themes",cx),colors));
  function choose(key,options,columns=3,fn=(value,cx)=>view.preference(key,value,cx)) {
    for (let i=0;i<options.length;i+=columns) panel.child(choices(colors,key,options.slice(i,i+columns),view[key],fn).flex_none());
  }
  section("Interface");
  choose("appearance",[...Object.entries(PALETTES).map(([id,p])=>[id,p.name]),["system","System"]],2,(id,cx)=>view.setAppearance(id,cx));
  section("Canvas paper");
  choose("background",backgrounds);
  if (view.background!=="plain") choose("gridStrength",[[12,"Faint"],[24,"Soft"],[44,"Defined"]]);
  section("Drawing aids");
  panel.child(h_flex().gap(4).child(button("snap-grid","Snap to grid",cx=>view.toggleSnapping("grid",cx),colors,{selected:view.gridEnabled}))
    .child(button("snap-guides","Smart guides",cx=>view.toggleSnapping("guides",cx),colors,{selected:view.guidesEnabled})));
  section("Toolbar position");
  choose("dock",[["bottom","Bottom"],["top","Top"],["left","Left"]]);
  panel.child(button("motion","Reduce motion",cx=>view.preference("reducedMotion",!view.reducedMotion,cx),colors,{selected:view.reducedMotion}));
}

function collaboration(view,panel,colors) {
  const live=view.live;
  const caption=text=>div().text_size(12).text_color(colors.muted).child(text);
  if (live.id) {
    panel.child(caption("Paste the instructions into your agent tab, then add your task. You review each proposal here."));
    panel.child(button("copy-live","Copy agent instructions",cx=>live.copyInstructions(cx),colors,{primary:true}));
    panel.child(button("stop-live","Stop sharing",cx=>live.toggle(cx),colors));
  } else {
    panel.child(caption("Local agents can read the entire canvas, including unsaved edits. Your agent may send content to its provider."));
    panel.child(caption("You decide which changes to apply."));
    if (live.starting) panel.child(caption("Starting live sharing…"));
    else panel.child(button("share-live","Share this canvas",cx=>live.toggle(cx),colors,{primary:true}));
  }
}

export function studioPanel(view, colors) {
  const mode = view.activeMenu;
  const titles={shapes:"Shape library",types:"Change shape",library:"Components",agents:"Live collaboration",studio:"Insert & arrange",appearance:"Appearance",themes:"Diagram themes",shortcuts:"Keyboard shortcuts"};
  if (!titles[mode]) return null;
  const width = Math.min(364, view.size.width - 24);
  const panel = v_flex().id("studio-panel-"+mode).w(width).max_h(Math.max(120,view.size.height-104)).overflow_y_scroll().p(14).gap(8)
    .bg(colors.panel).border(1).border_color(colors.border).rounded(14).shadow_md().cursor_default()
    .on_mouse_down("left",(_,cx)=>cx.stop_propagation()).on_mouse_down("right",(_,cx)=>cx.stop_propagation());
  const close = cx => { view.activeMenu = null; view.focus.focus(); cx.notify(); };
  const action = (id,title,fn) => button("studio-"+id,title,cx=>{close(cx);fn(cx);},colors).justify_start().w_full().flex_none();
  panel.child(h_flex().items_center().justify_between().flex_none().child(div().font_medium().child(titles[mode]))
    .child(button("studio-close","Close",close,colors,{icon:"close",iconOnly:true})));
  if (mode === "library") library(view,panel,action,colors);
  else if (mode==="shortcuts") shortcuts(panel,colors);
  else if (mode === "appearance") appearance(view,panel,colors);
  else if (mode==="themes") {
    panel.child(div().text_size(12).text_color(colors.muted).child("Restyle this diagram in one undoable edit. Layout, images and labels stay in place."));
    for (const [name,preset] of Object.entries(THEMES)) {
      const row=action("theme-"+name,name,cx=>view.applyTheme(name,cx)).h(52).gap(8).child(div().flex_1());
      for (const hue of preset.hues) {
        const {fill,stroke}=swatch(hue,preset.tone);
        row.child(div().size(22).rounded(Math.min(9,preset.radius)).bg(fill).border(preset.width).border_color(stroke));
      }
      panel.child(row);
    }
  }
  else if (mode === "agents") collaboration(view,panel,colors);
  else if (mode === "shapes" || mode === "types") {
    const pick=(shape,cx)=>{close(cx);if(mode==="types") view.changeNode(view.inspectorId,{shape},cx);else view.setTool(shape,cx);};
    if (view.recentShapes.length) {
      panel.child(div().text_size(12).text_color(colors.muted).child("Recent"));
      panel.child(choices(colors,"recent",view.recentShapes.slice(0,3).map(id=>shapes.find(s=>s[0]===id)).filter(Boolean),view.tool,pick));
    }
    panel.child(div().text_size(12).text_color(colors.muted).child("Pin up to five shapes to the toolbar"));
    for (let i=0;i<shapes.length;i+=2) {
      const row=h_flex().gap(3).flex_none();
      for (const [id,label] of shapes.slice(i,i+2)) {
        const pinned=view.favorites.includes(id);
        row.child(button("choose-"+id,label,cx=>pick(id,cx),colors,{selected:view.tool===id}).flex_1().text_size(12).px(1));
        if (id!=="text") row.child(button("pin-"+id,(pinned?"Unpin ":"Pin ")+label,cx=>view.preference("favorites",pinned?view.favorites.filter(v=>v!==id):[id,...view.favorites].slice(0,5),cx),colors,{icon:pinned?"check":"plus",iconOnly:true,selected:pinned}).w(25).px(2));
      }
      panel.child(row);
    }
  } else {
    panel.child(action("shapes","Shape library",cx=>view.toggleMenu("shapes",cx)));
    panel.child(choices(colors,"asset",[["image","Image…"],["icons","Icons…"],["library","Components"]],null,(id,cx)=>{
      close(cx);if(id==="image") cx.spawn(async cx=>view.chooseImage(cx));else if(id==="icons") view.openIconLibrary(cx);else view.toggleMenu("library",cx);
    }));
    panel.child(choices(colors,"content",[["sticky","Sticky note"],["markdown","Markdown"],["code","Code"]],null,(kind,cx)=>{close(cx);view.insertBlock(kind,cx);}));
    if (view.selection.size) {
      panel.child(action("group","Group selection · Cmd G",cx=>view.group("group",cx)));
      panel.child(action("boundary","Wrap in trust boundary",cx=>view.group("boundary",cx)));
      if (view.nodeById.get([...view.selection][0])?.container) panel.child(action("ungroup","Ungroup · Shift Cmd G",cx=>view.group("ungroup",cx)));
    }
    if (view.warnings.some(w=>w.startsWith("Nested block "))) panel.child(action("expand","Edit nested blocks · convert & arrange",cx=>view.expandContainers(cx)));
    panel.child(div().text_size(12).text_color(colors.muted).child("Auto layout · whole diagram"));
    panel.child(choices(colors,"layout",[[false,"Left to right"],[true,"Top to bottom"]],null,(vertical,cx)=>{close(cx);view.tidy(vertical,cx);}));
    panel.child(action("map",view.showMap?"Hide minimap":"Show minimap",cx=>view.toggleMap(cx)));
    panel.child(action("present",view.selection.size?"Present selection":"Present diagram",cx=>view.present(cx)));
    panel.child(action("appearance","Appearance",cx=>view.toggleMenu("appearance",cx)));
    panel.child(action("themes","Diagram themes",cx=>view.toggleMenu("themes",cx)));
    panel.child(action("agents","Live collaboration…",cx=>view.toggleMenu("agents",cx)));
  }
  const popup=scrollBoundary("studio-scroll",panel).absolute().w(width);
  if(mode==="appearance" || mode==="agents") return popup.right(12).top(12);
  return popup.left(Math.max(12,(view.size.width-width)/2)).top(view.dock==="top"?78:16);
}
import { THEMES, swatch } from "./themes.js";
