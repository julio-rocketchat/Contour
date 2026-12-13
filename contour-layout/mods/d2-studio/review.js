import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { readTextFile } from "herdr";
import { button } from "./ui.js";
import { parseDocument } from "./model.js";
import { operationSteps, diagramIds } from "./operations.js";
import { analyze, improve } from "./quality.js";
import { createScene, fitCamera } from "./geometry.js";
import { renderShape, renderEdge } from "./painting.js";

// A review owns a second graph, never a speculative edit to the current document.
// In particular, drafts, autosave, selection, the camera and undo are untouched.
export class Review {
  constructor(view) { this.view = view; }

  requireIdle() {
    const v = this.view;
    if (this.pending || v.conflict || !v.loaded || v.mode !== 'diagram' || v.presentation || v.drag || v.textFocus ||
        v.activeMenu || v.labelEdit || v.importingImages || v.connectFrom || v.reconnect || v.commands.active ||
        v.title.active || v.title.busy || v.saveDialog.active || v.iconPicker.active || v.colorPicker.active) {
      throw new Error('Finish the current edit or review and return to Canvas first.');
    }
  }

  check(cx) {
    const v = this.view;
    if (!v.prepareSelection(cx)) return;
    cx.spawn(async cx => {
      try { await this.propose({ fix:true }, cx); }
      catch (error) { v.error = error.message; cx.notify(); }
    });
  }

  async propose(request, cx) {
    this.requireIdle();
    const v = this.view, base = v.source, revision = v.live.token;
    const checkCurrent = () => {
      if (revision !== v.live.token || base !== v.source || (request.expires && Date.now() >= request.expires)) {
        throw new Error('The review is stale. Inspect the canvas again.');
      }
      this.requireIdle();
    };
    let candidate;
    if (request.fix) candidate = improve(base, request.ids);
    else {
      // Herdr interrupts long QuickJS continuations. Yield between slices,
      // never between commits: the entire batch is still one proposal.
      const steps = operationSteps(base, request.operations);
      let until = Date.now() + 12;
      for (;;) {
        const step = steps.next();
        if (step.done) { candidate = step.value; break; }
        if (Date.now() >= until) {
          await cx.sleep(0);
          checkCurrent();
          until = Date.now() + 12;
        }
      }
    }
    // Check legacy assets too. Repairs are part of the reviewed source, never a
    // mutation of the open document, its assets or its undo history.
    const {source:next, notices} = request.nonce
      ? await v.imageStore.d2.document(candidate, v.documentPath, 'repair')
      : {source:candidate, notices:[]};
    checkCurrent();
    const changed = next !== base;
    const graph = parseDocument(next), issues = analyze(graph);
    if (!changed && !issues.length) {
      v.flash('No layout issues found', cx);
      return { changed, issues, pending:false };
    }
    if (changed) await v.validateSource(next);
    for (const n of graph.nodes) if (n.icon) n.imageState = v.imageStore.state(n.icon, v.documentPath);
    await v.imageStore.ready(graph.nodes);
    checkCurrent();
    const summary = request.fix ? ['Check connector routes and label spacing'] : request.operations.map(({op,id,...fields}) => {
      const name = id || `${fields.from} → ${fields.to}`;
      if (!id) { delete fields.from; delete fields.to; }
      const details = Object.entries(fields).map(([field,value]) => `${field}: ${JSON.stringify(value)}`);
      return [`${op} ${name}`, ...details].join(' · ');
    });
    summary.push(...notices);
    const title = request.title?.trim() || (request.fix ? 'Layout review' : 'Agent proposal');
    const before = parseDocument(base);
    for (const n of before.nodes) n.imageState = v.nodeById.get(n.id)?.imageState;
    const bounds = [before,graph].map(g => createScene(g.nodes,g.edges,v.colors).bounds);
    this.pending = { title, revision, base, next, graph, before, bounds, changed, summary, issues,
      session:request.nonce ? v.live.id : null, original:false, details:!changed };
    v.focus.focus();
    cx.notify();
    return { pending:true, title, changed, issues, ...(notices.length && {imageNotices:notices}),
      review:'Review in Contour and choose Apply or Discard.' };
  }

  close(cx) {
    if (this.pending?.busy) return;
    this.pending = null;
    this.view.focus.focus();
    cx.notify();
  }

  accept(cx) {
    const v = this.view, p = this.pending;
    if (!p?.changed || p.busy) return;
    p.busy = true;
    cx.notify();
    cx.spawn(async cx => {
      try {
        if (v.path && await readTextFile(v.path) !== v.diskSource) throw new Error('The file changed on disk. Reopen it before applying this proposal.');
        if (p !== this.pending || v.live.token !== p.revision || v.source !== p.base || v.conflict) throw new Error('The canvas changed. Request a new proposal.');
        v.commit(p.next, cx);
        v.syncInspector();
        this.pending = null;
        v.flash('Applied · Undo to revert', cx);
      } catch (error) { p.error = error.message; }
      finally { p.busy = false; cx.notify(); }
    });
  }

  focus(issue, cx) {
    const v = this.view;
    const ids = diagramIds({nodes:v.allNodes, edges:v.edges}).selection(issue.ids);
    this.close(cx);
    v.selection = ids.nodeIds;
    v.edgeSelection = ids.edgeIds;
    v.syncInspector();
    v.fitSelection(cx);
  }

  render(c) {
    const p = this.pending, v = this.view;
    const narrow = v.size.width < 540;
    const panel = v_flex().flex_1().min_h(0).bg(c.bg);
    const header = h_flex().items_center().p(8).gap(6).flex_none().bg(c.panel).border_b(1).border_color(c.border);
    header.child(div().flex_1().min_w(0).font_medium().px(6).truncate().tooltip(p.title).child(p.title));
    if (p.changed) for (const [label, original] of [['Before',true],['After',false]]) {
      header.child(button('review-'+label,label,cx=>{p.original=original;cx.notify();},c,{selected:p.original===original}));
    }
    const detailTitle = p.issues.length ? `Details · ${p.issues.length} issue${p.issues.length===1?'':'s'}` : 'Details';
    header.child(button('review-details',narrow ? 'Info' : detailTitle,cx=>{p.details=!p.details;cx.notify();},c,{selected:p.details}));
    panel.child(header);
    const graph = p.original ? p.before : p.graph;
    const canvas = div().relative().flex_1().min_h(0).overflow_hidden();
    const camera = fitCamera(p.bounds, {width:v.size.width,height:Math.max(80,v.size.height-64-(p.details?138:0))});
    const byId = new Map(graph.nodes.map(n => [n.id,n]));
    for (const n of graph.nodes) if (n.container) canvas.children(renderShape(n,camera,c,window));
    for (const e of graph.edges) canvas.children(renderEdge(e,byId.get(e.source),byId.get(e.target),camera,c,window,graph.nodes));
    for (const n of graph.nodes) if (!n.container && !n.anchor) canvas.children(renderShape(n,camera,c,window));
    panel.child(canvas);
    if (p.details) {
      const details = v_flex().id('review-info').max_h(138).overflow_y_scroll().bg(c.panel).p(10).gap(5);
      for (const line of p.summary) details.child(div().text_size(12).child(line));
      p.issues.forEach((issue,i) => details.child(p.changed ? div().text_color(c.muted).child(issue.message) :
        button('review-issue-'+i,issue.message,cx=>this.focus(issue,cx),c,{tooltip:'Select and zoom to this issue'}).justify_start().flex_none()));
      panel.child(details);
    }
    if (p.error) panel.child(div().px(12).py(6).text_color(c.error).child(p.error));
    const bar = h_flex().p(8).gap(6).items_center().bg(c.panel).border_t(1).border_color(c.border).flex_none();
    bar.child(div().flex_1().min_w(0).px(6).text_size(12).truncate().text_color(c.muted)
      .child(p.changed ? p.summary.join(' · ') : 'No automatic fix. Select an issue to inspect it.'));
    bar.child(button('review-close',p.changed?'Discard':'Close',cx=>this.close(cx),c));
    if (p.changed) bar.child(button('review-apply',p.busy?'Applying…':'Apply',cx=>this.accept(cx),c,{primary:true}).disabled(!!p.busy));
    return panel.child(bar);
  }
}
