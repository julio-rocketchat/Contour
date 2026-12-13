import { div, image, Background, PathBuilder } from "gpui-kit";
import { h_flex, v_flex, Input, InputState } from "gpui-base";
import { settings } from "herdr";
import { button, scrollBoundary } from "./ui.js";

const NAMED = Object.fromEntries("aliceblue:f0f8ff antiquewhite:faebd7 aqua:00ffff aquamarine:7fffd4 azure:f0ffff beige:f5f5dc bisque:ffe4c4 black:000000 blanchedalmond:ffebcd blue:0000ff blueviolet:8a2be2 brown:a52a2a burlywood:deb887 cadetblue:5f9ea0 chartreuse:7fff00 chocolate:d2691e coral:ff7f50 cornflowerblue:6495ed cornsilk:fff8dc crimson:dc143c cyan:00ffff darkblue:00008b darkcyan:008b8b darkgoldenrod:b8860b darkgray:a9a9a9 darkgrey:a9a9a9 darkgreen:006400 darkkhaki:bdb76b darkmagenta:8b008b darkolivegreen:556b2f darkorange:ff8c00 darkorchid:9932cc darkred:8b0000 darksalmon:e9967a darkseagreen:8fbc8f darkslateblue:483d8b darkslategray:2f4f4f darkslategrey:2f4f4f darkturquoise:00ced1 darkviolet:9400d3 deeppink:ff1493 deepskyblue:00bfff dimgray:696969 dimgrey:696969 dodgerblue:1e90ff firebrick:b22222 floralwhite:fffaf0 forestgreen:228b22 fuchsia:ff00ff gainsboro:dcdcdc ghostwhite:f8f8ff gold:ffd700 goldenrod:daa520 gray:808080 grey:808080 green:008000 greenyellow:adff2f honeydew:f0fff0 hotpink:ff69b4 indianred:cd5c5c indigo:4b0082 ivory:fffff0 khaki:f0e68c lavender:e6e6fa lavenderblush:fff0f5 lawngreen:7cfc00 lemonchiffon:fffacd lightblue:add8e6 lightcoral:f08080 lightcyan:e0ffff lightgoldenrodyellow:fafad2 lightgray:d3d3d3 lightgrey:d3d3d3 lightgreen:90ee90 lightpink:ffb6c1 lightsalmon:ffa07a lightseagreen:20b2aa lightskyblue:87cefa lightslategray:778899 lightslategrey:778899 lightsteelblue:b0c4de lightyellow:ffffe0 lime:00ff00 limegreen:32cd32 linen:faf0e6 magenta:ff00ff maroon:800000 mediumaquamarine:66cdaa mediumblue:0000cd mediumorchid:ba55d3 mediumpurple:9370db mediumseagreen:3cb371 mediumslateblue:7b68ee mediumspringgreen:00fa9a mediumturquoise:48d1cc mediumvioletred:c71585 midnightblue:191970 mintcream:f5fffa mistyrose:ffe4e1 moccasin:ffe4b5 navajowhite:ffdead navy:000080 oldlace:fdf5e6 olive:808000 olivedrab:6b8e23 orange:ffa500 orangered:ff4500 orchid:da70d6 palegoldenrod:eee8aa palegreen:98fb98 paleturquoise:afeeee palevioletred:db7093 papayawhip:ffefd5 peachpuff:ffdab9 peru:cd853f pink:ffc0cb plum:dda0dd powderblue:b0e0e6 purple:800080 rebeccapurple:663399 red:ff0000 rosybrown:bc8f8f royalblue:4169e1 saddlebrown:8b4513 salmon:fa8072 sandybrown:f4a460 seagreen:2e8b57 seashell:fff5ee sienna:a0522d silver:c0c0c0 skyblue:87ceeb slateblue:6a5acd slategray:708090 slategrey:708090 snow:fffafa springgreen:00ff7f steelblue:4682b4 tan:d2b48c teal:008080 thistle:d8bfd8 tomato:ff6347 turquoise:40e0d0 violet:ee82ee wheat:f5deb3 white:ffffff whitesmoke:f5f5f5 yellow:ffff00 yellowgreen:9acd32".split(" ").map(entry => entry.split(":")));
const SIZE = 208;
const clamp = (value, low = 0, high = 1) => Math.max(low, Math.min(high, value));
const channel = value => Math.round(clamp(value) * 255).toString(16).padStart(2, "0").toUpperCase();
import { TONES,HUES,swatch } from "./themes.js";

export function parseColor(value) {
  const text = String(value).trim().toLowerCase();
  if (text === "transparent" || text === "none") return { r: 0, g: 0, b: 0, a: 0 };
  let hex = text.startsWith("#") ? text.slice(1) : NAMED[text];
  if (!hex || !/^(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/.test(hex)) throw new Error("Use a color name or a hex color such as #0070F3.");
  if (hex.length === 3) hex = [...hex].map(part => part + part).join("");
  return { r: parseInt(hex.slice(0, 2), 16) / 255, g: parseInt(hex.slice(2, 4), 16) / 255,
    b: parseInt(hex.slice(4, 6), 16) / 255, a: hex.length === 8 ? parseInt(hex.slice(6), 16) / 255 : 1 };
}

export function colorHex(value) {
  const rgb = typeof value === "string" ? parseColor(value) : value;
  if (rgb.a === 0) return "transparent";
  return `#${channel(rgb.r)}${channel(rgb.g)}${channel(rgb.b)}${rgb.a < 1 ? channel(rgb.a) : ""}`;
}

export function rgbToHsv({ r, g, b, a = 1 }) {
  const max = Math.max(r, g, b), min = Math.min(r, g, b), delta = max - min;
  let h = 0;
  if (delta) h = 60 * (max === r ? ((g - b) / delta) % 6 : max === g ? (b - r) / delta + 2 : (r - g) / delta + 4);
  return { h: (h + 360) % 360, s: max ? delta / max : 0, v: max, a };
}

export function hsvToHex({ h, s, v, a = 1 }) {
  h = ((h % 360) + 360) % 360; s = clamp(s); v = clamp(v);
  const c = v * s, x = c * (1 - Math.abs((h / 60) % 2 - 1)), m = v - c;
  const rgb = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return colorHex({ r: rgb[0] + m, g: rgb[1] + m, b: rgb[2] + m, a });
}

export function wheelPoint(point, size = SIZE) {
  const radius = size / 2, dx = point.x - radius, dy = point.y - radius;
  return { h: (Math.atan2(dy, dx) * 180 / Math.PI + 360) % 360, s: clamp(Math.hypot(dx, dy) / radius) };
}

function paintBox(width, height, background) {
  const path = PathBuilder.fill().add_polygon([[0, 0], [width, 0], [width, height], [0, height]], true).build();
  return window.paint_path(path, background).absolute().left(0).top(0).w(width).h(height);
}

function colorSwatch(value, colors, size) {
  const chip = div().relative().size(size).rounded(4).border(1).border_color(colors.border).overflow_hidden();
  return value === "transparent" ? chip.bg(colors.panel).child(paintBox(size, size, Background.checkerboard(colors.muted, 4))) : chip.bg(value);
}

export function appearanceControls(view, item, kind, colors) {
  const fields = [["fontColor", "Text"]];
  if (kind === "selection") {
    if (view.colorTarget("stroke")) fields.push(["stroke", "Stroke"]);
    if (view.colorTarget("fill")) fields.push(["fill", "Fill"]);
  } else if (kind === "edge") fields.push(["stroke", "Line"]);
  else if (item.shape !== "text") fields.push(["stroke", "Border"], ["fill", "Background"]);
  const section = v_flex().gap(6).child(div().text_size(12).text_color(colors.muted).child("Colors"));
  for (const [field, label] of fields) {
    const mixed = kind === "selection" && item[field] === null;
    const normalized = mixed ? "Mixed" : colorHex(view.colorValue(item, kind, field));
    const swatch = mixed ? div().size(18).rounded(4).border(1).border_color(colors.border).child("–") : colorSwatch(normalized, colors, 18);
    const control = button(`color-${field}`, `${label} color`, cx => view.colorPicker.open(field, cx), colors, { iconOnly: true })
      .w(132).justify_start().child(swatch).child(div().text_size(12).truncate().child(normalized === "transparent" ? "None" : normalized));
    // The accessible name stays descriptive; the swatch and value are the visible label.
    section.child(h_flex().gap(6).items_center().child(div().w(78).text_size(12).text_color(colors.muted).child(label))
      .child(control));
  }
  return section;
}

export class ColorPicker {
  constructor(view) {
    this.view = view;
    this.active = null;
    this.drag = null;
    this.hex = InputState.new({ placeholder: "#0070F3" });
    this.hex.on("focus", () => { view.textFocus = "colorHex"; });
    this.hex.on("blur", (_event, cx) => { if (this.active && !this.drag) this.applyHex(cx); view.textFocus = null; });
    this.hex.on("submit", (_event, cx) => this.applyHex(cx));
  }

  open(field, cx) {
    if (this.active) {
      this.done(cx);
      if (this.active) return;
    }
    if (!this.view.prepareSelection(cx)) return;
    const target = this.view.colorTarget(field);
    if (!target) return;
    const value = this.view.colorValue(target.item, target.kind, field), rgb = parseColor(value);
    this.active = { field, kind: target.kind, id: target.item.id, linked:field==="fill" && target.item.shape!=="image", ...rgbToHsv(rgb), error: null };
    if (rgb.a === 0) Object.assign(this.active, { h: 0, s: 0, v: 1, a: 1 });
    this.hex.set_value(colorHex(rgb));
    this.active.initial = this.hex.value();
    cx.notify();
  }

  target() {
    if (!this.active) return null;
    return this.active.kind === "node" ? this.view.nodeById.get(this.active.id) : this.view.edges.find(edge => edge.id === this.active.id);
  }


  restore(drag) {
    for (const { item, original, hadValue } of drag.targets) {
      if (hadValue) item[this.active.field] = original;
      else delete item[this.active.field];
    }
  }

  cancelDrag(cx) {
    if (!this.drag) return;
    const drag = this.drag;
    this.drag = null;
    this.restore(drag);
    Object.assign(this.active, drag.hsv);
    this.hex.set_value(drag.hex);
    cx.notify();
  }

  dismiss(cx) {
    if (!this.active) return;
    this.cancelDrag(cx);
    this.active = null;
    if (this.view.textFocus === "colorHex") {
      this.view.textFocus = null;
      this.view.focus.focus();
    }
    cx.notify();
  }

  done(cx) {
    if (this.drag) this.finish(this.drag.kind, {}, cx);
    if (this.applyHex(cx)) this.dismiss(cx);
  }

  begin(kind, event, cx) {
    cx.stop_propagation();
    if (!event.local_position) return;
    const p = this.point(event);
    if (kind === "wheel" && Math.hypot(p.x - SIZE / 2, p.y - SIZE / 2) > SIZE / 2) return;
    this.view.focus.focus();
    const targets = this.view.colorItems(this.active.field).map(item => ({
      item, original: item[this.active.field], hadValue: Object.prototype.hasOwnProperty.call(item, this.active.field),
    }));
    this.drag = { kind, targets,
      hsv: { h: this.active.h, s: this.active.s, v: this.active.v, a: this.active.a }, hex: this.hex.value() };
    this.update(kind, event, cx);
  }

  point(event) {
    const scale = settings().zoom || 1;
    return { x: event.local_position.x / scale, y: event.local_position.y / scale };
  }

  update(kind, event, cx) {
    if (!this.drag || this.drag.kind !== kind || !event.local_position) return;
    const point = this.point(event);
    if (kind === "wheel") Object.assign(this.active, wheelPoint(point));
    else this.active.v = clamp(point.x / SIZE);
    const value = hsvToHex(this.active);
    for (const { item } of this.drag.targets) item[this.active.field] = value;
    this.hex.set_value(value);
    this.active.error = null;
    cx.notify();
  }

  move(kind, event, cx) {
    if (!this.drag || this.drag.kind !== kind) return;
    if (!event.pressed_button) this.cancelDrag(cx);
    else this.update(kind, event, cx);
  }

  finish(kind, event, cx) {
    if (!this.drag || this.drag.kind !== kind) return;
    this.update(kind, event, cx);
    const value = this.hex.value(), drag = this.drag;
    this.drag = null;
    this.restore(drag);
    if (!this.commitValue(value, cx)) {
      Object.assign(this.active, drag.hsv);
      this.hex.set_value(value);
    }
  }

  commitValue(value, cx) {
    if (!this.active) return false;
    try {
      const normalized = colorHex(value);
      if (this.active.field === "fontColor" && normalized === "transparent") throw new Error("Choose a solid text color.");
      if (normalized.length === 9) throw new Error("D2 requires an opaque RGB hex color. Use No background or No border for transparency.");
      if (!this.view.applyColor(this.active.kind, this.active.id, this.active.field, normalized, cx)) return false;
      const rgb = parseColor(normalized);
      const hsv = rgbToHsv(rgb);
      if (hsv.s === 0) hsv.h = this.active.h;
      if (hsv.v === 0) hsv.s = this.active.s;
      Object.assign(this.active, hsv, { error: null });
      if (rgb.a === 0) Object.assign(this.active, { h: 0, s: 0, v: 1, a: 1 });
      this.hex.set_value(normalized);
      this.active.initial = normalized;
      cx.notify();
      return true;
    } catch (error) { this.active.error = error.message; cx.notify(); return false; }
  }

  applyHex(cx) {
    // Closing an untouched picker must not flatten mixed colors to its first swatch.
    if (this.active && this.hex.value() === this.active.initial) return true;
    return this.commitValue(this.hex.value(), cx);
  }

  keyDown(event, cx) {
    if (!this.active) return false;
    if (event.key === "escape" || event.keystroke === "escape") { this.dismiss(cx); cx.stop_propagation(); return true; }
    if (event.keystroke === "cmd-s" || event.keystroke === "ctrl-s") {
      this.done(cx);
      if (!this.active) cx.spawn(async cx => this.view.save(cx));
      cx.stop_propagation();
      return true;
    }
    if (this.view.textFocus === "colorHex") return true;
    if (["cmd-z", "ctrl-z", "cmd-shift-z", "ctrl-shift-z", "ctrl-y"].includes(event.keystroke)) {
      const redo = event.keystroke.includes("shift") || event.keystroke === "ctrl-y";
      this.dismiss(cx);
      this.view.history(redo ? "redo" : "undo", cx);
      cx.stop_propagation();
      return true;
    }
    const key = event.key, delta = event.modifiers?.shift ? 10 : 1;
    if (["left", "right", "up", "down"].includes(key)) {
      if (key === "left" || key === "right") this.active.h += key === "left" ? -delta : delta;
      else this.active.v = clamp(this.active.v + (key === "up" ? delta : -delta) / 100);
      this.commitValue(hsvToHex(this.active), cx);
      cx.stop_propagation();
    } else if (key === "enter") { this.done(cx); cx.stop_propagation(); }
    return true;
  }

  render(colors) {
    if (!this.active) return null;
    const state = this.active, item = this.target();
    const name = state.field === "fontColor" ? "Text color" : state.field === "fill" ? "Background color" : state.kind === "edge" ? "Line color" : "Border color";
    const geometry = state.kind === "edge" ? this.view.edgeGeometry(item) : null;
    const center = state.kind === "node" ? item.x + item.width / 2 :
      (geometry.handles.bend?.x ?? (geometry.handles.source.x + geometry.handles.target.x) / 2);
    const left=center*this.view.camera.zoom+this.view.camera.x<this.view.size.width/2?Math.max(8,this.view.size.width-280):12;
    const panel = v_flex().id("color-picker").w(264).max_h(Math.max(240, this.view.size.height - 32)).overflow_y_scroll().p(14).gap(10).items_center()
      .bg(colors.panel).border(1).border_color(colors.border).rounded(9)
      .on_mouse_down("left", (_event, cx) => cx.stop_propagation())
      .on_mouse_down_out((_event, cx) => { if (!this.drag) this.done(cx); })
      .child(h_flex().w_full().justify_between().items_center().child(div().font_medium().child(name))
        .child(button("close-color-picker", "Close color picker", cx => this.done(cx), colors, { icon: "close", iconOnly: true })));
    for (let tone=0;tone<TONES.length;tone++) {
      const row=h_flex().gap(4).flex_none();
      for(let hue=0;hue<HUES.length;hue++) {
        const paint=swatch(hue,tone),name=HUES[hue][0]+" · "+TONES[tone];
        row.child(button("tone-"+hue+"-"+tone,name,cx=>{
          if (state.field!=="fill" || !state.linked) this.commitValue(paint.fill,cx);
          else if (this.view.applyStyle({kind:"node",values:paint},cx)) this.dismiss(cx);
        },colors,{iconOnly:true}).size(23).px(1).rounded(6).bg(paint.fill).border(1).border_color(colors.border));
      }
      panel.child(row);
    }
    if (state.field==="fill") panel.child(button("linked-paint","Match border and text",cx=>{state.linked=!state.linked;cx.notify();},colors,{selected:state.linked}));
    panel.child(button("advanced-colors","Custom color…",cx=>{state.advanced=!state.advanced;cx.notify();},colors,{selected:state.advanced}));
    if (state.advanced) {
    const point = { x: SIZE / 2 + Math.cos(state.h * Math.PI / 180) * state.s * SIZE / 2,
      y: SIZE / 2 + Math.sin(state.h * Math.PI / 180) * state.s * SIZE / 2 };
    const wheel = div().id("color-wheel").relative().size(SIZE).cursor_pointer().role("slider").accessibility_label("Hue and saturation color wheel")
      .child(image("mods/d2-studio/color-wheel.svg").absolute().inset_0().size(SIZE))
      .child(div().absolute().left(point.x - 6).top(point.y - 6).size(12).rounded(6).bg("#171717")
        .child(div().absolute().left(2).top(2).right(2).bottom(2).border(2).border_color("#FFFFFF").rounded(4)))
      .on_mouse_down("left", (event, cx) => this.begin("wheel", event, cx))
      .on_window_mouse_move((event, cx) => this.move("wheel", event, cx))
      .on_window_mouse_up("left", (event, cx) => this.finish("wheel", event, cx));
    panel.child(wheel).child(h_flex().w(SIZE).justify_between().child(div().text_size(12).text_color(colors.muted).child("Brightness"))
      .child(div().text_size(12).text_color(colors.muted).child(`${Math.round(state.v * 100)}%`)));
    panel.child(div().id("color-brightness").relative().w(SIZE).h(18).cursor_pointer().role("slider").accessibility_label("Color brightness")
      .child(div().absolute().inset_0().rounded(4).overflow_hidden()
        .child(paintBox(SIZE, 18, Background.linear_gradient(90, "#000000", hsvToHex({ ...state, v: 1, a: 1 })))))
      .child(div().absolute().left(state.v * SIZE - 3).top(-2).w(6).h(22).rounded(3).bg("#FFFFFF").border(1).border_color("#171717"))
      .on_mouse_down("left", (event, cx) => this.begin("value", event, cx))
      .on_window_mouse_move((event, cx) => this.move("value", event, cx))
      .on_window_mouse_up("left", (event, cx) => this.finish("value", event, cx)));
    panel.child(h_flex().w(SIZE).gap(8).items_center().child(colorSwatch(this.hex.value() === "transparent" ? "transparent" : hsvToHex(state), colors, 24))
      .child(Input.new(this.hex).w(176).h(32).px(8).bg(colors.bg).border(1).border_color(colors.border).rounded(6).tooltip("Hex color · Enter to apply")));
    if (state.error) panel.child(div().w(SIZE).text_size(12).text_color(colors.error).child(state.error));
    }
    if (state.field !== "fontColor") panel.child(button("color-transparent", state.field === "fill" ? "No background" : state.kind === "edge" ? "No line" : "No border",
      cx => this.commitValue("transparent", cx), colors).w(SIZE));
    if (state.advanced) panel.child(div().w(SIZE).text_size(11).text_color(colors.muted).child("Drag to preview · Release to apply · Esc cancels an active drag"));
    return scrollBoundary("color-picker-scroll", panel).absolute().top(16).left(left).w(264);
  }

  release(cx) {
    this.dismiss(cx);
    this.hex.release();
  }
}
