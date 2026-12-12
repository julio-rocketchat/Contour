import { div, image } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { exec } from "herdr";
import { autoLayoutSource } from "./model.js";
import { compile } from "./cli.js";
import { button } from "./ui.js";

export class Preview {
  generation=0;
  engine="dagre";
  async remove(path) {
    if (path) await exec("/bin/rm",["-f",path]);
  }
  async clear() {
    this.generation++;
    const path=this.path;
    this.path=null;this.image=null;this.message=null;
    await this.remove(path);
  }
  async render(view,cx) {
    const version=++this.generation, source=view.source;
    const name="data/d2-preview-"+Date.now()+"-"+Math.random().toString(36).slice(2);
    const cwd=view.documentPath.slice(0,view.documentPath.lastIndexOf("/")) || view.home;
    const current=()=>version===this.generation && source===view.source && view.split;
    this.message="Rendering with D2…";cx.notify();
    let path;
    try {
      const portable=autoLayoutSource(source);
      if (/https?:\/\/|(?:^|\s)@[^\s]+/im.test(portable)) throw new Error("Live preview is paused for external URLs and imports. Render trusted sources directly with D2.");
      // The native SVG painter omits D2's embedded fonts and foreignObject.
      const relative=name+".png";
      path=view.home+"/"+relative;
      await compile(portable,cwd,["--layout="+this.engine,"--target=","-",path],30000);
      if (!current()) return;
      const previous=this.path;
      this.path=path;this.image=relative;path=null;this.message=null;
      await this.remove(previous);
    } catch (error) { if (current()) this.message=error.message; }
    finally { if (current()) cx.notify(); await this.remove(path); }
  }
  pane(view,colors) {
    const bar=h_flex().flex_none().items_center().p(6).gap(4).bg(colors.panel)
      .child(div().text_size(12).flex_1().child("D2 · Auto layout"));
    for (const engine of ["dagre","elk"]) bar.child(button("preview-"+engine,engine.toUpperCase(),cx=>{
      this.engine=engine;view.scheduleDiagnostics(cx);
    },colors,{selected:this.engine===engine}));
    const pane=v_flex().flex_1().min_w(0).h_full().child(bar);
    if (!view.diagnostics || view.diagnostics.error || this.message || !this.image) return pane.child(div().p(16).child(view.diagnostics?.error?"Fix the source to resume preview.":this.message||"Checking D2…"));
    return pane.child(div().relative().flex_1().min_h(0).overflow_hidden().bg("#ffffff").child(image(this.image).absolute().inset_0().size_full()));
  }
}
