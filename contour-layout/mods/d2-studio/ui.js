import { div, image, PathBuilder } from "gpui-kit";
import { h_flex } from "gpui-base";

import { UI } from "./design.js";
import { shortcut } from "./platform.js";

const LINES = {
  more: [[4,11,4,13],[12,11,12,13],[20,11,20,13]],
  check: [[4,12,10,18],[10,18,20,6]],
  play: [[6,3,20,12],[20,12,6,21],[6,21,6,3]],
  robot: [[9,3,12,3],[12,3,12,7],[1,12,1,16],[23,12,23,16],[9,12,9,16],[15,12,15,16]],
  line: [[4,20,20,4]],
  sticky: [[4,4,20,4],[20,4,20,14],[20,14,14,20],[14,20,4,20],[4,20,4,4],[14,20,14,14],[14,14,20,14]],
  sliders: [[3,7,8,7],[8,4,8,10],[8,7,21,7],[3,17,16,17],[16,14,16,20],[16,17,21,17]],
  duplicate: [[4,15,4,4],[4,4,15,4],[9,9,20,9],[20,9,20,20],[20,20,9,20],[9,20,9,9]],
  inspector: [[3,4,21,4],[21,4,21,20],[21,20,3,20],[3,20,3,4],[15,4,15,20]],
  search: [[15,15,21,21]],
  focus: [[4,9,4,4],[4,4,9,4],[15,4,20,4],[20,4,20,9],[20,15,20,20],[20,20,15,20],[9,20,4,20],[4,20,4,15],[9,12,15,12]],
  down: [[6,9,12,15],[12,15,18,9]],
  close: [[5,5,19,19],[19,5,5,19]],
  plus: [[12,5,12,19],[5,12,19,12]],
  minus: [[5,12,19,12]],
  arrow: [[4,19,19,4],[9,4,19,4],[19,4,19,14]],
  select: [[5,3,5,19],[5,3,18,13],[5,19,10,14],[10,14,18,13],[10,14,14,21]],
  rectangle: [[4,5,20,5],[20,5,20,19],[20,19,4,19],[4,19,4,5]],
  diamond: [[12,3,21,12],[21,12,12,21],[12,21,3,12],[3,12,12,3]],
  hexagon: [[7,4,17,4],[17,4,22,12],[22,12,17,20],[17,20,7,20],[7,20,2,12],[2,12,7,4]],
  text: [[5,5,19,5],[12,5,12,20],[8,20,16,20]],
  image: [[3,4,21,4],[21,4,21,20],[21,20,3,20],[3,20,3,4],[3,17,9,11],[9,11,14,16],[14,16,17,13],[17,13,21,17],[15,8,17,8],[17,8,17,10],[17,10,15,10],[15,10,15,8]],
  library: [[3,3,10,3],[10,3,10,10],[10,10,3,10],[3,10,3,3],[14,3,21,3],[21,3,21,10],[21,10,14,10],[14,10,14,3],[3,14,10,14],[10,14,10,21],[10,21,3,21],[3,21,3,14],[14,14,21,14],[21,14,21,21],[21,21,14,21],[14,21,14,14]],
  canvas: [[3,3,21,3],[21,3,21,21],[21,21,3,21],[3,21,3,3],[7,7,11,7],[11,7,11,11],[11,11,7,11],[7,11,7,7],[13,13,17,13],[17,13,17,17],[17,17,13,17],[13,17,13,13],[9,11,9,15],[9,15,13,15]],
  code: [[8,6,2,12],[2,12,8,18],[16,6,22,12],[22,12,16,18],[14,4,10,20]],
  edit: [[4,16,4,20],[4,20,8,20],[8,20,20,8],[20,8,16,4],[16,4,4,16],[13,7,17,11]],
  export: [[12,3,12,15],[7,10,12,15],[12,15,17,10],[4,16,4,21],[4,21,20,21],[20,21,20,16]],
  undo: [[8,5,3,10],[3,10,8,15],[3,10,13,10],[13,10,19,14],[19,14,19,20]],
  redo: [[16,5,21,10],[21,10,16,15],[21,10,11,10],[11,10,5,14],[5,14,5,20]],
  fit: [[4,9,4,4],[4,4,9,4],[15,4,20,4],[20,4,20,9],[20,15,20,20],[20,20,15,20],[9,20,4,20],[4,20,4,15]],
  folder: [[3,7,3,20],[3,20,21,20],[21,20,21,7],[21,7,12,7],[12,7,9,4],[9,4,3,4],[3,4,3,7]],
  save: [[4,3,18,3],[18,3,21,6],[21,6,21,21],[21,21,3,21],[3,21,3,3],[7,3,7,9],[7,9,17,9],[17,9,17,3],[7,21,7,14],[7,14,17,14],[17,14,17,21]],
  trash: [[5,7,19,7],[9,3,15,3],[9,3,9,7],[15,3,15,7],[7,7,8,21],[8,21,16,21],[16,21,17,7],[10,10,10,18],[14,10,14,18]],
  sun: [[12,1,12,4],[12,20,12,23],[1,12,4,12],[20,12,23,12],[4,4,6,6],[18,18,20,20],[4,20,6,18],[18,6,20,4]],
  moon: [[16,3,12,5],[12,5,10,10],[10,10,12,15],[12,15,17,17],[17,17,21,15]],
  hand: [[5,13,5,9],[5,9,8,9],[8,9,8,4],[8,4,11,4],[11,4,11,2],[11,2,14,2],[14,2,14,5],[14,5,17,5],[17,5,17,8],[17,8,20,8],[20,8,20,17],[20,17,16,22],[16,22,10,22],[10,22,4,15],[4,15,5,13]],
};

export function contourMark(colors, width) {
  return image(colors.light ? "mods/d2-studio/contour-light.svg" : "mods/d2-studio/contour-dark.svg")
    .w(width).h(Math.round(width * 136 / 168)).flex_none();
}

const glyphs = new Map();
function glyph(name) {
  const path = PathBuilder.stroke(1.6);
  for (const [x1,y1,x2,y2] of LINES[name] || []) path.move_to(`${x1 / 24 * 100}%`, `${y1 / 24 * 100}%`).line_to(`${x2 / 24 * 100}%`, `${y2 / 24 * 100}%`);
  if (name === "search") path.move_to("71%","42%").arc_to("29%","29%",0,true,true,"13%","42%").arc_to("29%","29%",0,true,true,"71%","42%");
  if (name === "robot") {
    path.move_to("29%","29%").line_to("71%","29%").arc_to("12%","12%",0,false,true,"83%","41%")
      .line_to("83%","75%").arc_to("12%","12%",0,false,true,"71%","87%")
      .line_to("29%","87%").arc_to("12%","12%",0,false,true,"17%","75%")
      .line_to("17%","41%").arc_to("12%","12%",0,false,true,"29%","29%");
  }
  if (name === "oval" || name === "circle" || name === "sun" || name === "cylinder") {
    const cy = name === "cylinder" ? 6 : 12, ry = name === "cylinder" ? 3 : name === "sun" ? 5 : 8, rx = name === "sun" ? 5 : 9;
    path.move_to(`${(12 + rx) / 24 * 100}%`, `${cy / 24 * 100}%`)
      .arc_to(`${rx / 24 * 100}%`, `${ry / 24 * 100}%`, 0, true, true, `${(12-rx)/24*100}%`, `${cy/24*100}%`)
      .arc_to(`${rx/24*100}%`, `${ry/24*100}%`, 0, true, true, `${(12+rx)/24*100}%`, `${cy/24*100}%`);
    if (name === "cylinder") path.move_to("12.5%","25%").line_to("12.5%","75%").curve_to("87.5%","75%","50%","110%").line_to("87.5%","25%");
  }
  const geometry = path.build();
  glyphs.set(name, geometry);
  return geometry;
}

export function icon(name, color, size = 18) {
  return window.paint_path(glyphs.get(name) ?? glyph(name), color).w(size).h(size).flex_none();
}

export function button(id, title, action, colors, options = {}) {
  if (typeof title === "string" && title.includes(" ")) title = shortcut(title);
  const selected = options.selected === true, primary = options.primary === true;
  const foreground = primary ? colors.bg : selected ? colors.accent : options.ink || colors.muted;
  return h_flex().id(id).h(options.large ? UI.tool : UI.control).px(options.iconOnly ? 8 : 10).gap(6).items_center().justify_center().rounded(options.large?9:7)
    .bg(primary ? colors.fg : selected ? colors.selection : "#00000000")
    .text_color(foreground).text_size(UI.body).cursor_pointer().tooltip(options.tooltip || title).accessibility_label(title).role("button")
    .opacity(primary || selected ? 1 : .94)
    .hover(style => style.bg(primary ? colors.fg : selected ? colors.selection : colors.hover).text_color(primary?colors.bg:colors.fg).opacity(1))
    .when(!colors.reducedMotion,el=>el.transition("opacity",100))
    .on_mouse_down("left", (_event, cx) => cx.stop_propagation())
    .on_click((_event, cx) => { cx.stop_propagation(); action(cx); })
    .when(Boolean(options.icon), element => element.child(icon(options.icon, foreground)))
    .when(!options.iconOnly, element => element.child(div().child(title)));
}

export function surface(colors) {
  return h_flex().p(UI.step).gap(2).items_center().bg(colors.panel).border(1).border_color(colors.border).rounded(UI.radius).shadow_sm();
}

export function scrollBoundary(id, content) {
  // Keep the native scroller inside this boundary so it scrolls normally,
  // but cannot pass wheel or pinch gestures to the canvas at its limits.
  return div().id(id)
    .on_scroll_wheel((_event, cx) => cx.stop_propagation())
    .on_pinch((_event, cx) => cx.stop_propagation())
    .child(content);
}
