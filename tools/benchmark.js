// Installed only in a disposable Herdr profile by benchmark.py. Drive one
// update per render, not a free-running JS loop that starves native paint.
import Contour from './base.js';
import { div } from 'gpui-kit';
import { appHome, settings, writeTextFile } from 'herdr';
import { parseDocument } from './model.js';
import { data } from './data.js';

export default class Benchmark extends Contour {
  init(props, cx) {
    super.init(props, cx);
    this.results = [];
    cx.timer.after(250, cx => cx.spawn(async cx => {
      while (!this.loaded || !this.canvasMeasured) await cx.sleep(50);
      this.flight?.cancel();
      this.activeMenu = null;
      this.mode = 'diagram';
      this.appearance = 'graphite';
      this.background = 'dots';
      this.gridStrength = 12;
      this.live.toggle(cx);
      await this.imageStore.ready(this.allNodes);
      while (this.live.starting) await cx.sleep(50);
      if (!this.live.id) throw Error(this.error || 'Benchmark session unavailable');
      this.next(cx);
    }));
  }

  next(cx) {
    if (this.results.length === data.tests.length) {
      const output = JSON.stringify(this.results);
      cx.spawn(async () => writeTextFile(appHome()+'/results.json', output, null));
      return;
    }
    this.test = data.tests[this.results.length];
    const [board, gesture, option] = this.test.split(':');
    this.gesture = gesture;
    this.drag = this.hover = null;
    this.activeGuides = [];
    this.selection.clear();
    this.edgeSelection.clear();
    this.replaceSource(data[board]);
    this.loadGraph(this.source);
    this.fitPending = false;
    this.showMap = option === 'map';
    this.guidesEnabled = gesture !== 'drop';
    this.camera = { ...data.view };
    this.homeCam = { ...this.camera };
    this.target = this.nodes.find(n=>n.x===data.target.x && n.y===data.target.y) ?? this.nodes.find(n=>!n.container);
    this.scale = settings().zoom || 1;
    this.previousUndo = this.undoStack.at(-1);
    if (gesture === 'drag') this.beginMove();
    this.index = -5;
    this.samples = [];
    this.breakdown = [];
    this.queue(cx);
  }

  beginMove() {
    const { id, x, y } = this.target;
    this.selection = new Set([id]);
    this.startMove({screen:{x:0,y:0}, point:{x,y}, origin:{x:0,y:0}, source:this.source,
      camera:{...this.camera}, moved:false});
  }

  event(x,y) {
    const pos = {x:x*this.scale,y:y*this.scale};
    return {position:pos, local_position:pos, button:'left', pressed_button:'left', modifiers:{}};
  }

  queue(cx) {
    cx.timer.after(1, cx => {
      const i = ++this.index, phase = i*.29, dx = 18*Math.sin(phase), dy = 10*Math.cos(phase);
      const event = this.event(dx, dy), start = Date.now();
      if (this.gesture === 'pan') {
        this.camera.x = this.homeCam.x+dx;
        this.camera.y = this.homeCam.y+dy;
      } else if (this.gesture === 'zoom') {
        this.zoom(this.homeCam.zoom*(1+.11*Math.sin(phase))/this.camera.zoom, cx);
      } else if (this.gesture === 'drag') this.pointerMove(event, cx);
      else if (this.gesture === 'drop') {
        this.target = this.nodeById.get(this.target.id);
        this.beginMove();
        const ev = this.event(i%2 ? -22 : 22, 0);
        this.pointerMove(ev, cx);
        const before = Date.now();
        this.pointerUp(ev, cx);
        if (i>=0) this.breakdown.push([before, Date.now()]);
        this.saveTask?.cancel();
      } else throw Error('Unknown gesture');
      this.probe = [start, Date.now()-start];
      cx.notify();
    });
  }

  render(cx) {
    const probe = this.probe;
    this.probe = null;
    const t = Date.now(), tree = super.render(cx), end = Date.now();
    if (probe) {
      if (this.index>=0) this.samples.push([t,probe[1],t-probe[0],end-t,this.paintedEdges.size]);
      if (this.index < data.frames) this.queue(cx);
      else cx.timer.after(1, cx => this.finishSample(cx));
    }
    return div().relative().size_full().overflow_hidden().child(div().w(1055).h(647).flex_none().child(tree));
  }

  finishSample(cx) {
    if (this.error) throw Error(this.error);
    if (this.gesture === 'drop') {
      const parsed = parseDocument(this.source);
      if (this.undoStack.at(-1) === this.previousUndo || parsed.nodes.some(n => {
        const displayed = this.nodeById.get(n.id);
        return n.x !== displayed.x || n.y !== displayed.y;
      })) throw Error('Move was not committed to D2');
      const final = this.source;
      this.history('undo',cx);
      if (this.source === final) throw Error('Undo did not change D2');
      this.history('redo',cx);
      if (this.source !== final) throw Error('Redo did not restore D2');
      this.saveTask?.cancel();
    }
    this.results.push({ name:this.test, size:this.size, zoom:this.scale, live:!!this.live.id,
      images:this.nodes.filter(n=>n.imageState?.asset).length, nodes:this.nodes.length, edges:this.edges.length,
      samples:this.samples, breakdown:this.breakdown });
    cx.timer.after(110, cx=>this.next(cx));
  }
}
