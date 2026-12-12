export const shapes = [
  ["rectangle", "Rectangle", "R"], ["oval", "Ellipse", "O"], ["diamond", "Diamond", "D"],
  ["cylinder", "Database", "B"], ["hexagon", "Hexagon", "X"], ["text", "Text", "T"],
  ["circle", "Circle"], ["square", "Square"], ["parallelogram", "Input / output"], ["step", "Step"],
  ["page", "Page"], ["document", "Document"], ["package", "Package"], ["queue", "Queue"],
  ["cloud", "Cloud"], ["callout", "Callout"], ["stored_data", "Stored data"], ["person", "Person"],
];
export const shapeNames = new Set([...shapes.map(([name]) => name), "image"]);
export const equalSides = shape => shape === "circle" || shape === "square";

// Normalised closed contours used by both the native painter and vector exports.
export function extraOutline(path, shape, w, h, radius) {
  const line = (x, y) => path.line_to(x*w, y*h);
  const move = (x, y) => path.move_to(x*w, y*h);
  const curve = (x1,y1,x2,y2,x,y) => path.cubic_bezier_to(x*w,y*h,x1*w,y1*h,x2*w,y2*h);
  switch (shape) {
    case "rectangle": case "square": {
      if (!radius) return null;
      const r = Math.min(w/2,h/2,radius), d = r * 0.448;
      return path.move_to(r,0).line_to(w-r,0).cubic_bezier_to(w,r,w-d,0,w,d)
        .line_to(w,h-r).cubic_bezier_to(w-r,h,w,h-d,w-d,h).line_to(r,h)
        .cubic_bezier_to(0,h-r,d,h,0,h-d).line_to(0,r).cubic_bezier_to(r,0,0,d,d,0).close().build();
    }
    case "step": move(0,0); line(.82,0); line(1,.5); line(.82,1); line(0,1); line(.16,.5); break;
    case "package": move(0,0); line(.33,0); line(.41,.14); line(1,.14); line(1,1); line(0,1); break;
    case "page": move(0,0); line(.8,0); line(1,.25); line(1,1); line(0,1); break;
    case "document": move(0,0); line(1,0); line(1,.87); curve(.68,.53,.32,1.22,0,.87); break;
    case "callout": move(0,0); line(1,0); line(1,.82); line(.42,.82); line(.23,1); line(.27,.82); line(0,.82); break;
    case "queue": case "stored_data": {
      move(.13,0); line(.87,0); curve(1.04,0,1.04,1,.87,1); line(.13,1);
      const inset = shape === "queue" ? -.04 : .27;
      curve(inset,1,inset,0,.13,0); break;
    }
    case "cloud": move(.2,.94); curve(-.05,.94,-.07,.42,.13,.36); curve(.09,.06,.36,-.09,.49,.12);
      curve(.66,-.08,.88,.08,.87,.34); curve(1.07,.34,1.04,1,.79,.93); curve(.65,1,.35,1,.2,.94); break;
    case "person": move(.42,.42); curve(.24,-.12,.76,-.12,.58,.42); curve(.91,.42,.99,.67,.99,1); line(.01,1); curve(.01,.67,.09,.42,.42,.42); break;
    default: return null;
  }
  return path.close().build();
}
