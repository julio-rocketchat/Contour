import { div,PathBuilder } from "gpui-kit";
import { h_flex,v_flex } from "gpui-base";
import { button, contourMark } from "./ui.js";
import { templates,templateSource } from "./templates.js";
import { parseDocument } from "./model.js";
import { BLANK_SOURCE } from "./drafts.js";
import { basename } from "./paths.js";

// Only geometry and paint are cached. No file contents, labels or image data.
export function thumbnail(nodes,edges) {
  const sample=nodes.filter(n=>!n.anchor).slice(0,40);
  const ids=new Map(sample.map((n,i)=>[n.id,i]));
  const boxes=sample.map(n=>[n.x,n.y,n.width,n.height,/^#[a-f0-9]{6}$/i.test(n.fill)?n.fill:null,!!n.container]);
  const lines=[];
  for(const e of edges) {
    if (ids.has(e.source) && ids.has(e.target)) lines.push([ids.get(e.source),ids.get(e.target)]);
    if (lines.length===60) break;
  }
  return {boxes,lines};
}
// Herdr gives each render a fixed execution slice. Build one preview per
// callback and cache only the small geometry, never parse D2 during paint.
const previews=[];
export function prepareGallery(view,cx) {
  view.galleryTimer?.cancel();
  function next(cx) {
    if (view.activeMenu!=="home" || previews.length===templates.length) return;
    const {nodes,edges}=parseDocument(templateSource(previews.length));
    previews.push(thumbnail(nodes,edges));
    if (previews.length<templates.length) view.galleryTimer=cx.timer.after(1,next);
    else cx.notify();
  }
  if (previews.length<templates.length) view.galleryTimer=cx.timer.after(1,next);
}
function preview({boxes,lines},width,c) {
  const area=div().relative().w(width).h(96).rounded(9).bg(c.bg).overflow_hidden();
  if (!boxes.length) return area;
  const x=Math.min(...boxes.map(b=>b[0])),y=Math.min(...boxes.map(b=>b[1]));
  const w=Math.max(1,...boxes.map(b=>b[0]+b[2]-x)),h=Math.max(1,...boxes.map(b=>b[1]+b[3]-y));
  const z=Math.min((width-28)/w,70/h),left=(width-w*z)/2,top=(96-h*z)/2;
  const scaled=boxes.map(([a,b,w,h])=>[left+(a-x)*z,top+(b-y)*z,w*z,h*z]);
  const rect=i=>{const [a,b,w,h]=scaled[i];return div().absolute().left(a).top(b).w(Math.max(2,w)).h(Math.max(2,h)).rounded(3).border(1);};
  boxes.forEach((b,i)=>{if(b[5]) area.child(rect(i).border_color(c.border).bg(c.panel));});
  if (lines.length) {
    const path=PathBuilder.stroke(1);
    for (const [a,b] of lines) {
      const [x,y,w,h]=scaled[a],[u,v,l,k]=scaled[b];
      path.move_to(x+w/2,y+h/2).line_to(u+l/2,v+k/2);
    }
    area.child(window.paint_path(path.build(),c.muted).absolute().inset_0());
  }
  boxes.forEach((b,i)=>{if(!b[5]) area.child(rect(i).bg(b[4]||c.raised).border_color(b[4]||c.accent));});
  return area;
}
const key="workspace.files.v1";
export function recentFiles() {
  const raw=localStorage.getItem(key);
  return raw?JSON.parse(raw):[];
}
export function saveRecent(view,entry,oldPath=entry.path) {
  const items=recentFiles(),previous=items.find(r=>r.path===oldPath);
  const updated=[{...previous,...entry},...items.filter(r=>r.path!==oldPath && r.path!==entry.path)];
  let ordinary=0;
  const list=updated.filter(r=>r.favorite || ++ordinary<=12);
  localStorage.setItem(key,JSON.stringify(list));
  view.recents=list;
}
export function forgetFile(view,path,cx) {
  const items=recentFiles().filter(r=>r.path!==path);
  localStorage.setItem(key,JSON.stringify(items));
  if (localStorage.getItem("lastPath")===path) localStorage.removeItem("lastPath");
  view.recents=items;cx.notify();
}
function when(ms) {
  const minutes=Math.floor((Date.now()-ms)/60000);
  return minutes<1?"just now":minutes<60?minutes+"m ago":minutes<1440?Math.floor(minutes/60)+"h ago":new Date(ms).toISOString().slice(0,10);
}
export function workspace(view,c) {
  const width=Math.min(view.size.width,1000),compact=width<570,pad=compact?14:32;
  const body=v_flex().id("workspace-scroll").size_full().overflow_y_scroll().bg(c.bg).items_center();
  const page=v_flex().w(width).p(pad).gap(14).flex_none();
  const close=cx=>{view.activeMenu=null;(view.mode==="source"?view.editor:view.focus).focus();cx.notify();};
  const act=(id,label,fn,opts={})=>button("home-"+id,label,cx=>{close(cx);fn(cx);},c,opts).flex_none();
  page.child(h_flex().items_center().gap(compact?7:10)
    .child(contourMark(c,compact?32:44))
    .child(div().text_size(compact?20:26).font_medium().flex_1().child("Contour"))
    .child(button("home-continue","Continue editing",close,c,{icon:"arrow",iconOnly:compact})));
  page.child(h_flex().gap(6).child(act("new","Blank canvas",cx=>cx.spawn(async cx=>view.newDiagram(cx)),{primary:true,icon:"plus"}))
    .child(act("open","Open D2…",cx=>cx.spawn(async cx=>view.chooseFile(cx)),{icon:"folder"}))
    .child(act("drafts","Drafts",cx=>view.showDrafts(cx),{icon:"edit",iconOnly:compact})));
  const heading=name=>page.child(div().pt(8).font_medium().text_size(15).child(name));
  if (view.homeDrafts.length) {
    heading("Local drafts");
    for(const d of view.homeDrafts.slice(0,3)) page.child(act("draft-"+d.id,d.name,cx=>cx.spawn(async cx=>view.restoreDraft(d.id,cx)),{icon:"edit"}).justify_start().bg(c.panel).child(div().flex_1()).child(div().text_size(11).child(when(d.updated))));
  }
  const usable=width-pad*2,cols=Math.min(4,Math.max(1,Math.floor((usable+12)/205))),cardWidth=Math.floor((usable-12*(cols-1))/cols);
  function cards(entries,render) {
    let row;
    entries.forEach((item,i)=>{
      if (i%cols===0) row=h_flex().gap(12).flex_none();
      row.child(render(item,i));
      if ((i+1)%cols===0 || i===entries.length-1) page.child(row);
    });
  }
  function card(id,name,caption,art,action,file) {
    const block=v_flex().p(9).w(cardWidth).gap(6).bg(c.panel).rounded(13).border(1).border_color(c.border);
    const open=div().id(id).role("button").accessibility_label(name).tooltip(file?.path || name).cursor_pointer().rounded(9).hover(s=>s.opacity(.8)).on_click((_,cx)=>{close(cx);action(cx);});
    block.child(open.child(preview(art,cardWidth-20,c)));
    const row=h_flex().items_center().gap(3).child(act(id,name,action,{iconOnly:true,tooltip:file?.path||name}).flex_1().min_w(0).justify_start().px(3).child(div().text_color(c.fg).truncate().child(name)));
    if (file) row.child(button("fav-"+id,file.favorite?"Unpin file":"Pin file",cx=>{saveRecent(view,{path:file.path,favorite:!file.favorite});cx.notify();},c,{icon:file.favorite?"check":"plus",iconOnly:true,selected:file.favorite}));
    if (file) row.child(button("forget-"+id,"Remove from recent files",cx=>forgetFile(view,file.path,cx),c,{icon:"close",iconOnly:true}).size(26).px(3));
    return block.child(row).child(div().px(3).text_size(12).text_color(c.muted).truncate().child(caption));
  }
  for (const pinned of [true,false]) {
    const group=view.recents.filter(f=>!!f.favorite===pinned);
    if (!group.length) continue;
    heading(pinned?"Favorites":"Recent files");
    cards(group,f=>card("file-"+f.path,basename(f.path),f.modified?"Saved "+when(f.modified):"Opened "+when(f.opened),f.art,cx=>view.openRecent(f.path,cx),f));
  }
  heading("Start from a template");
  if (previews.length<templates.length) page.child(div().text_size(12).text_color(c.muted).child("Preparing previews…"));
  else cards(templates,([name,,kind],i)=>card("template-"+i,name,kind,previews[i],cx=>cx.spawn(async cx=>{
    const source=BLANK_SOURCE+templateSource(i);
    if (!await view.newDiagram(cx)) return;
    view.commit(source,cx);view.fit(cx);
  })));
  return body.child(page);
}
