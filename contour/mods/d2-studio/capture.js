import { div } from "gpui-kit";
import { settings, writeTextFile } from "herdr";
import { joinPath } from "./paths.js";
import { requireTextFit } from "./export-scene.js";

// A transient, non-interactive viewport over the normal Studio render tree.
// Move the entire workspace, not the camera: chrome and diagram stay registered.
export class CaptureSurface {
  constructor(view, { theme, paper, width, height }) {
    this.view = view;
    this.width = width;
    this.height = height;
    this.x = this.y = this.index = 0;
    view.appearance = theme;
    view.background = paper;
    view.reducedMotion = true;
  }

  command(command, cx) {
    const tile = /^capture-(\d+)-(\d+)-(\d+)$/.exec(command);
    if (!tile) return;
    this.index = Number(tile[1]);
    this.x = Number(tile[2]);
    this.y = Number(tile[3]);
    cx.notify();
  }

  acknowledge(index, size, cx) {
    this.viewport = size;
    if (this.sent === index) return;
    this.sent = index;
    const view = this.view;
    cx.spawn(async cx => {
      let reply;
      try {
        if (view.error) throw new Error(view.error);
        if (!index) {
          if (view.renderIssues.length) throw new Error(`Cannot capture an incomplete diagram. ${view.renderIssues[0]}`);
          requireTextFit(view.nodes);
          await view.imageStore.ready(view.nodes);
          view.fit(cx);
          // A tiling window manager can move the app during the initial load.
          // Let the fitted frame paint and use the final viewport, not the
          // size from before the image promises resolved.
          do {
            size = this.viewport;
            await cx.sleep(100);
          } while (size !== this.viewport);
        }
        const zoom = settings().zoom || 1;
        reply = { width: size.width / zoom, height: size.height / zoom };
        if (!index) {
          reply.images = view.nodes.some(node => node.imageState);
          reply.warnings = view.warnings;
        }
      } catch (error) { reply = { error: error.message }; }
      await writeTextFile(joinPath(view.home, `capture-${index}.json`), JSON.stringify(reply), null);
    });
  }

  render(root) {
    const { view, index } = this;
    const stop = (_, cx) => cx.stop_propagation();
    const shield = div().absolute().inset_0().on_mouse_down("left", stop).on_mouse_down("middle", stop)
      .on_mouse_down("right", stop).on_scroll_wheel(stop).on_pinch(stop).on_drop(stop);
    // The initial size callback for each new ID runs *after* layout. Do not
    // acknowledge the provisional canvas before it has opened and measured.
    if (view.error || (view.loaded && view.canvasMeasured)) {
      shield.id(`capture-${index}`).on_size_change((size, cx) => this.acknowledge(index, size, cx));
    }
    // The 128-unit registration bar ends outside the crop. It measures the
    // actual backing scale and frame offset, even with desktop decorations.
    return div().relative().size_full().overflow_hidden().bg(view.colors.bg)
      .child(root.absolute().left(16 - this.x).top(48 - this.y).w(this.width).h(this.height))
      .child(div().absolute().left(16).top(32).w(128).h(8).bg(index % 2 ? "#FF00FF" : "#00FF00"))
      .child(shield);
  }
}
