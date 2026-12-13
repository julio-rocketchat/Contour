import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { button, contourMark, surface } from "./ui.js";
import { MONO } from "./design.js";
import { shapes } from "./shapes.js";

export function header(view,c,overlay) {
  const width=view.size.width, small=width<820, narrow=width<500;
  const dirty=view.diskSource!==view.source, canvas=view.mode==="diagram";
  const bar=h_flex().id("d2-header").h(46).flex_none().px(narrow?5:12).gap(4).items_center().bg(c.panel).border_b(1).border_color(c.border);
  if (view.title.active && small) return bar.child(view.title.render(c));
  let group=h_flex().flex_1().min_w(0).items_center().gap(4);
  const add=(icon,title,action,selected=false)=>group.child(button("header-"+icon,title,action,c,{icon,iconOnly:true,selected}).flex_none());
  if (!narrow) group.child(button("header-home","Contour · Workspace home",cx=>view.showHome(cx),c,{iconOnly:true})
    .child(contourMark(c,24)).flex_none());
  add("more","File and editing commands",cx=>view.toggleMenu("edit",cx),view.activeMenu==="edit");
  const title=h_flex().items_center().flex_1().min_w(0).gap(4).overflow_hidden().child(view.title.render(c));
  if (!small && !view.title.active) title.child(div().px(5).py(2).rounded(4).font_family(MONO).text_size(10).bg(c.raised).text_color(c.muted).child("D2"));
  bar.child(group.child(title));
  const modes=h_flex().gap(2).p(3).bg(c.bg).rounded(10).flex_none();
  for(const [id,title,icon] of [["diagram","Canvas","canvas"],["split","Split","inspector"],["source","Source","code"]]) {
    const selected=id===(view.split?"split":view.mode);
    modes.child(button("mode-"+id,title,cx=>view.setMode(id,cx),c,{selected,icon:small?icon:null,iconOnly:small}).h(28).text_size(12));
  }
  bar.child(modes);
  group=h_flex().flex_1().min_w(0).items_center().justify_end().gap(narrow?1:4);
  if (canvas && !small) {
    add("undo","Undo · ⌘Z",cx=>view.history("undo",cx));add("redo","Redo · ⇧⌘Z",cx=>view.history("redo",cx));
    group.child(div().w(1).h(17).bg(c.border).mx(5));
    add("play","Present",cx=>view.present(cx));
  }
  if (canvas && width >= (overlay ? 420 : 350)) {
    add("robot","Live collaboration",cx=>view.toggleMenu("agents",cx),view.activeMenu==="agents" || !!view.live.id);
  }
  add(dirty||!view.path?"save":"check",(view.status || "Save")+" · ⌘S",cx=>cx.spawn(async cx=>view.save(cx)),dirty);
  if (canvas) group.child(button("export-menu",view.exporting?"Exporting…":"Export",cx=>view.toggleMenu("export",cx),c,
    {icon:"export",iconOnly:small||(overlay&&width<910),selected:view.activeMenu==="export",ink:c.fg,tooltip:"Export and share"}).bg(c.raised).flex_none());
  if (overlay) add("close","Close Contour",cx=>view.requestClose(cx));
  return bar.child(group);
}

export function dock(view,c) {
  const vertical=!view.focusMode && view.dock==="left", extent=vertical?view.size.height-82:view.size.width;
  const compact=extent<500, capacity=Math.max(0,Math.floor((extent-(extent>=760?366:extent>=610?326:extent>=500?286:232))/(compact?35:40)));
  const tools=vertical?v_flex().gap(2).p(5).rounded(14).border(1).border_color(c.border).bg(c.panel).shadow_sm():surface(c).p(5).rounded(14);
  tools.on_mouse_down("left",(_,cx)=>cx.stop_propagation());
  const add=(id,label,key,action,selected=view.tool===id,icon=id)=>{
    const b=button("tool-"+id,label,action,c,{icon,iconOnly:true,large:true,selected,tooltip:label+(key?" · "+key:"")}).size(compact?33:38).relative();
    if (key && !compact) b.child(div().absolute().bottom(1).right(4).text_size(9).font_family(MONO).text_color(selected?c.accent:c.muted).opacity(.8).child(key));
    tools.child(b);
  };
  const separator=()=>tools.child((vertical?div().h(1).w(22).my(3).mx(8):div().w(1).h(22).mx(3)).bg(c.border));
  add("select","Select","V",cx=>view.setTool("select",cx));
  if (extent>=360) add("hand","Pan","H",cx=>view.setTool("hand",cx));
  if (!compact) separator();
  const favorites=[...new Set([...view.favorites,"rectangle","oval","diamond","cylinder","hexagon"])].filter(id=>id!=="text");
  for (const id of favorites.slice(0,Math.min(5,capacity))) {
    const shape=shapes.find(s=>s[0]===id);
    if (!shape) continue;
    if (!shape[2]) tools.child(button("pinned-"+id,shape[1].slice(0,2),cx=>view.setTool(id,cx),c,{selected:view.tool===id,tooltip:shape[1]}).size(38).px(1));
    else add(...shape,cx=>view.setTool(id,cx));
  }
  add("shapes","All shapes and favorites",null,cx=>view.toggleMenu("shapes",cx),view.activeMenu==="shapes","down");
  if (!compact) separator();
  add("arrow","Connector","A",cx=>view.setTool("arrow",cx));
  if (extent>=380) add("text","Text","T",cx=>view.setTool("text",cx));
  if (extent>=610) add("sticky","Sticky note","N",cx=>view.insertBlock("sticky",cx));
  if (extent>=760) add("image","Import image","I",cx=>cx.spawn(async cx=>view.chooseImage(cx)));
  add("studio","Insert, arrange and use components",null,cx=>view.toggleMenu("studio",cx),view.activeMenu==="studio","library");
  if (vertical) return v_flex().absolute().top(8).bottom(66).left(12).justify_center().child(tools);
  const wrap=h_flex().absolute().left(6).right(6).justify_center().child(tools);
  return !view.focusMode && view.dock==="top"?wrap.top(14):wrap.bottom(14);
}

export function footer(view,c) {
  const root=div().absolute().inset_0(), {width}=view.size;
  const raised=(view.focusMode || view.dock==="bottom") && width<940;
  const zoom=surface(c).absolute().left(14).bottom(raised?76:16);
  const control=(name,title,fn)=>zoom.child(button("zoom-"+name,title,fn,c,{icon:name,iconOnly:true}).size(29));
  if (width>=460) control("minus","Zoom out",cx=>view.zoom(1/1.2,cx));
  zoom.child(button("actual-size",Math.round(view.camera.zoom*100)+"%",cx=>view.zoom(1/view.camera.zoom,cx),c,{tooltip:"Reset zoom to 100%"}).w(52).px(2).font_family(MONO).text_size(12));
  if (width>=460) control("plus","Zoom in",cx=>view.zoom(1.2,cx));
  control("fit","Fit content · 1",cx=>view.fit(cx));
  root.child(zoom);
  const right=surface(c).absolute().right(14).bottom(raised?76:16);
  right.child(button("preferences","Appearance and snapping",cx=>view.toggleMenu("appearance",cx),c,{icon:"sliders",iconOnly:true,selected:view.activeMenu==="appearance"}));
  right.child(button("quick-commands","Commands · ⌘K",cx=>view.commands.open(cx),c,{icon:"search",iconOnly:true}));
  if (width>=350 || view.focusMode) right.child(button("focus-mode",view.focusMode?"Exit focus · Esc":"Focus mode · ⌘.",cx=>view.toggleFocus(cx),c,{icon:"focus",iconOnly:true,selected:view.focusMode}));
  root.child(right);
  const hint=view.labelEdit?"Enter for a new line · Esc to cancel":view.reconnect?.end==="waypoint"?"Click to place waypoint":view.reconnect?"Click to reconnect":view.connectFrom?"Click to finish connector":null;
  if (hint && width>=520) root.child(div().absolute().left(width/2-145).top(view.dock==="top"?80:14).w(290).text_center().py(6).rounded(8).bg(c.panel).text_color(c.muted).text_size(12).child(hint));
  return root;
}
