// Both helpers center a 24 px em with 3 px of horizontal bleed. A 4 MP
// budget caps decoded RGBA data at 16 MiB per board.
export const LABEL_EM = 24, LABEL_HEIGHT = 36, LABEL_PAD = 3;
const MAX_WIDTH = 2048;
const MAX_PIXELS = 4 * 1024 * 1024, MAX_LINES = 512;
const MIN_LINES = 40, BATCH = 192;
export const OVERVIEW_ZOOM = .75;

export class LabelCache {
  constructor(store) {
    this.store = store;
    this.entries = new Map();
    this.pending = new Map();
    this.pixels = 0;
  }

  begin(zoom, collect) {
    this.zoom = zoom;
    this.collect = collect && !this.busy && !this.disabled && this.entries.size < MAX_LINES;
    this.pending.clear();
  }

  lookup(p, line) {
    const size = p.fontSize * this.zoom;
    // Fade back to native type before magnifying the cache. Complex scripts,
    // emoji, italics and clipped lines keep the host's shaping and fallback.
    if (p.italic || size >= 14 || this.zoom >= OVERVIEW_ZOOM || line.text.length > 138) return null;
    const key = `${p.fontFamily}|${+p.bold}|${p.color}|${line.text}`;
    const entry = this.entries.get(key);
    if (entry === undefined && this.collect && this.pending.size < BATCH &&
        this.entries.size + this.pending.size < MAX_LINES && /^#[\da-f]{6}$/i.test(p.color) &&
        /^[ -~\u00a1-\u00ff\u2013-\u2014\u2018-\u201a\u201c-\u201e\u2022\u2026\u2190-\u2199]+$/.test(line.text)) {
      this.pending.set(key, { text:line.text, mono:p.fontFamily === 'Geist Mono', bold:p.bold, color:p.color });
    }
    if (!entry || entry.advance * p.fontSize / LABEL_EM > line.width) return null;
    // Mount invisibly first so GPUI can decode the texture. A completed job
    // must never swap the type under a stationary camera, even after a pinch.
    entry.origin ??= this.zoom;
    if (entry.travel < 1) entry.travel = Math.min(1, Math.max(entry.travel, Math.abs(this.zoom / entry.origin - 1) * 40));
    entry.alpha = Math.min(entry.travel, (14 - size) / 2, (OVERVIEW_ZOOM - this.zoom) / .15);
    return entry;
  }

  get ready() {
    return this.pending.size >= (this.entries.size ? 1 : MIN_LINES);
  }

  finish(cx) {
    if (this.timer || !this.ready) return;
    this.timer = cx.timer.after(120, cx => {
      this.timer = null;
      if (!this.ready) return;
      cx.spawn(async cx => {
        if (await this.prepare()) cx.notify();
      });
    });
  }

  async prepare() {
    this.busy = true;
    const batch = this.pending;
    this.pending = new Map();
    const first = this.entries.size;
    try {
      const rows = await this.store.draw([...batch.values()], first, MAX_PIXELS - this.pixels);
      if (this.closed) return false;
      let index = 0;
      for (const key of batch.keys()) {
        const pathIndex = first + index;
        const row = rows[index++];
        if (!row) { this.entries.set(key, null); continue; }
        const [width, advance] = row;
        this.pixels += width * LABEL_HEIGHT;
        this.entries.set(key, { path:this.store.path(pathIndex), width, advance, travel:0 });
      }
      if (this.pixels + MAX_WIDTH * LABEL_HEIGHT > MAX_PIXELS) this.disabled = true;
      return true;
    } catch (error) {
      // The document stays usable on native text if acceleration fails.
      this.disabled = true;
      if (!this.closed) console.warn('Contour: using native labels:', String(error));
      return false;
    } finally { this.busy = false; }
  }

  close() {
    this.closed = true;
    this.timer?.cancel();
    return this.store.close();
  }
}
