import {forgetFile} from "./workspace.js";
import { div } from "gpui-kit";
import { h_flex,v_flex,Input,InputState } from "gpui-base";
import { button,icon } from "./ui.js";
import { MONO } from "./design.js";
import { THEMES } from "./themes.js";
import { shapes } from "./shapes.js";
import {insertTemplate} from "./library.js";
import {templates} from "./templates.js";
import { basename } from "./paths.js";
import { shortcut } from "./platform.js";

function entries(view) {
  const rows=[];
  const add=(name,action,key="",category="Command",terms="")=>rows.push({name,action,key:shortcut(key),category,match:(name+" "+category+" "+terms).toLowerCase()});
  add("Workspace home",cx=>view.showHome(cx));
  add("Open D2 file…",cx=>cx.spawn(async cx=>view.chooseFile(cx)));
  add("New blank diagram",cx=>cx.spawn(async cx=>view.newDiagram(cx)));
  add("Rename canvas",cx=>view.title.open(cx));
  add("Save",cx=>cx.spawn(async cx=>view.save(cx)),"⌘S");
  add("Save a copy…",cx=>view.requestCopy(cx),"⇧⌘S");
  add("Drafts",cx=>view.showDrafts(cx),"","Command","recovery restore unsaved");
  for(const entry of view.recents) add(basename(entry.path),cx=>view.openRecent(entry.path,cx),"","Recent",entry.path);
  if(view.recents.some(f=>f.path===view.path)) add("Remove current file from recents",cx=>forgetFile(view,view.path,cx));
  for(const [id,title] of [["diagram","Canvas"],["source","D2 source"],["split","Split preview"]]) add(title,cx=>view.setMode(id,cx));
  if (view.mode!=="diagram") return rows;
  add("Focus mode",cx=>view.toggleFocus(cx),"⌘.");
  add("Present",cx=>view.present(cx));
  add("Keyboard shortcuts",cx=>view.toggleMenu("shortcuts",cx),"?");
  add("Find on canvas",cx=>view.openSearch(cx),"⌘F");
  add("Fit diagram",cx=>view.fit(cx),"1");
  add("Export and share",cx=>view.toggleMenu("export",cx));
  add("Copy portable D2",cx=>view.copySource(true,cx));
  add("Appearance and snapping",cx=>view.toggleMenu("appearance",cx));
  add("Live collaboration…",cx=>view.toggleMenu("agents",cx),"","Command","agent sharing instructions");
  add(view.live.id ? "Stop sharing with local agents" : "Share this canvas with local agents",cx=>view.live.toggle(cx),"","Command","live inspect proposals");
  add("Check layout",cx=>view.review.check(cx),"","Command","review overlap labels crossing routes spacing");
  add("Insert component",cx=>view.toggleMenu("library",cx));
  add("Import image",cx=>cx.spawn(async cx=>view.chooseImage(cx)),"I");
  add("Icon library",cx=>view.openIconLibrary(cx),"⇧I");
  add("Select all",cx=>view.selectAll(cx),"⌘A");
  add("Pan",cx=>view.setTool("hand",cx),"H");
  add("Connector",cx=>view.setTool("arrow",cx),"A","Tool","arrow");
  add("Sticky note",cx=>view.insertBlock("sticky",cx),"N");
  for (const id of ["markdown","code"]) add("Insert "+id,cx=>view.insertBlock(id,cx));
  for (const [id,label,key] of shapes) add(label,cx=>view.setTool(id,cx),key,"Shape",id);
  if (view.selectionSize) {
    add("Properties",cx=>view.toggleInspector(cx,true),"⌘I");
    add("Fit selection",cx=>view.fitSelection(cx),"2");
    add("Duplicate",cx=>view.duplicateSelection(cx),"⌘D");
    if (view.selectionSize===1) {
      add("Edit label",cx=>view.startLabelEdit(cx),"F2");
      add("Reveal in D2",cx=>view.revealSource(cx));
    } else add("Arrange selection",cx=>view.toggleMenu("arrange",cx));
    add("Group",cx=>view.group("group",cx),"⌘G");
    add("Ungroup",cx=>view.group("ungroup",cx),"⇧⌘G");
  }
  for (const name of Object.keys(THEMES)) add(name,cx=>view.applyTheme(name,cx),"","Diagram theme");
  templates.forEach(([name,,category],i)=>add(name,cx=>insertTemplate(view,i,cx),"","Template",category));
  for(const n of view.nodes) add(n.label||n.id,cx=>{view.setTool("select",cx);view.select(n.id,cx);view.fitSelection(cx);},"","Object",n.id);
  for(const e of view.edges) add(e.label||e.source+" → "+e.target,cx=>{view.setTool("select",cx);view.selectEdge(e.id,cx);view.fitSelection(cx);},"","Connector",e.source+" "+e.target);
  return rows;
}

export class Commands {
  constructor(view) {
    this.view=view;
    this.input=InputState.new({placeholder:"Search commands, shapes, objects, files…"});
    this.input.on("change",(_,cx)=>{if(this.active) this.filter(cx);});
    this.input.on("submit",(_,cx)=>this.run(this.index,cx));
  }
  open(cx) {
    const v=this.view;
    if (this.active) return this.close(cx);
    v.finishPendingText(cx);v.cancelDrag(cx);v.activeMenu=null;
    this.rows=entries(v);this.active=true;this.input.set_value("");this.filter(cx);this.input.focus();
    if (!v.iconPicker.library.loaded && v.mode==="diagram") cx.spawn(async cx=>{await v.iconPicker.load(cx);if(this.active) this.filter(cx);});
  }
  close(cx) {
    this.active=false;this.rows=this.matches=null;
    (this.view.mode==="source"?this.view.editor:this.view.focus).focus();cx.notify();
  }
  filter(cx) {
    const q=this.input.value().trim().toLowerCase(), tokens=q.split(/\s+/);
    this.index=0;
    this.matches=q?this.rows.filter(r=>tokens.every(t=>r.match.includes(t))):this.rows;
    const v=this.view;
    if (q && v.mode==="diagram" && v.iconPicker.library.loaded) {
      const {items}=v.iconPicker.library.search({query:q.replace(/^icon\s+/,""),limit:12});
      for(const i of items) this.matches.push({name:i.name,category:"Icon",action:cx=>{
        Object.assign(v.iconPicker,{query:i.name,pack:i.packId,category:"all",mode:"all",page:0});v.openIconLibrary(cx);
      }});
    }
    cx.notify();
  }
  run(index,cx) {
    const row=this.matches?.[index];
    if(row) {this.close(cx);row.action(cx);}
  }
  key(event,cx) {
    if (event.key==="escape" || ["cmd-k","ctrl-k"].includes(event.keystroke)) this.close(cx);
    else if (["up","down","tab"].includes(event.key)) {
      const n=this.matches.length || 1;
      this.index=(this.index+(event.key==="up" || event.modifiers.shift?-1:1)+n)%n;cx.notify();
    } else return;
    cx.stop_propagation();
  }
  render(c) {
    const {width,height}=this.view.size,limit=Math.max(1,Math.min(9,Math.floor((height-129)/37)));
    const top=Math.max(0,Math.min(this.index-Math.floor(limit/2),this.matches.length-limit));
    const panel=v_flex().w(Math.min(538,width-24)).bg(c.panel).border(1).border_color(c.border).rounded(15).p(8).gap(3).shadow_md()
      .on_mouse_down("left",(_,cx)=>cx.stop_propagation())
      .child(h_flex().items_center().gap(10).px(10).child(icon("search",c.muted)).child(Input.new(this.input).h(42).flex_1().min_w(0).text_size(15).text_color(c.fg))
        .child(button("close-commands","Dismiss commands",cx=>this.close(cx),c,{icon:"close",iconOnly:true})))
      .child(div().h(1).bg(c.border));
    for (let i=top;i<Math.min(this.matches.length,top+limit);i++) {
      const r=this.matches[i];
      panel.child(button("command-"+i,r.name,cx=>this.run(i,cx),c,{selected:i===this.index,iconOnly:true,ink:c.fg}).h(34).gap(8)
        .child(div().flex_1().min_w(0).truncate().child(r.name.replace(/\s+/g," ")))
        .child(div().text_size(11).text_color(c.muted).font_family(MONO).child(r.key||r.category)));
    }
    panel.child(div().px(10).py(7).text_size(12).text_color(c.muted).child(this.matches.length?(this.index+1)+" / "+this.matches.length+"     ↑ ↓ Move    Enter Run    Esc Close":"No matches"));
    return v_flex().absolute().inset_0().bg("#00000060").pt(Math.min(84,height*.09)).items_center().on_mouse_down("left",(_,cx)=>{cx.stop_propagation();this.close(cx);}).on_mouse_down("right",(_,cx)=>cx.stop_propagation()).child(panel);
  }
}

export function shortcuts(panel,c) {
  for (const [keys,name] of [["⌘K","Commands"],["⌘.","Focus mode"],["⌘I","Properties"],["V H","Select · pan"],["R O D B X","Box · ellipse · diamond · database · hexagon"],["A T N","Connector · text · note"],["I ⇧I","Image · icons"],["F2","Edit label"],["⌘↵","Apply label"],["Tab ⇧Tab","Next · previous object"],["⌥ Arrow","Add connected shape"],["⌘G ⇧⌘G","Group · ungroup"],["⌥⌘C ⌥⌘V","Copy · paste style"],["1 2","Fit diagram · selection"],["⌘F","Find"],["⌘D","Duplicate"],["⌘S ⇧⌘S","Save · save a copy"],["⌘Z ⇧⌘Z","Undo · redo"],["Esc","Cancel or exit"]]) {
    panel.child(h_flex().items_center().gap(12).flex_none().child(div().flex_1().text_size(12).child(name)).child(div().bg(c.raised).px(7).py(4).rounded(5).font_family(MONO).text_size(12).child(shortcut(keys))));
  }
}
