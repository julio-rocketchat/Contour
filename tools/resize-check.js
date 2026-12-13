// desktop_check.py installs this entry point only in its disposable profile.
import { View, div } from 'gpui-kit';
import { renderEdge } from './painting.js';

export default class ResizeCheck extends View {
  render() {
    // Resizing a group can put formerly aligned endpoints a fraction apart.
    const from = { id:'a', anchor:true, x:10, y:20 };
    const canvas = div().relative().w(180).h(180);
    for (const [x, y] of [[150, 20.0000000001], [10.0000000001, 150]]) {
      const to = { id:'b', anchor:true, x, y };
      const edge = { id:'e', operator:'->', routing:'straight' };
      for (const zoom of [.53, 1]) {
        const paths = renderEdge(edge, from, to, { x:0, y:0, zoom }, { stroke:'#FFFFFF' }, window);
        if (paths.length !== 2) throw Error('Expected both the arrow shaft and its filled head');
        canvas.children(paths);
      }
    }
    return canvas;
  }
}
