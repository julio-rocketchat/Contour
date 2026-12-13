import { magneticTarget } from './geometry.js';
import { snapPoint } from './snapping.js';
import { addArrow } from './model.js';

// Resolve in screen pixels before snapping to the document grid. The preview
// and the committed D2 must agree even just outside a shape or between ticks.
export function connectionEndpoint(nodes, point, zoom, options) {
  if (!options.bypass) {
    const target = magneticTarget(nodes, point, 10 / zoom);
    if (target) return target;
  }
  const { x, y } = snapPoint(point, options);
  return { point: { x: Math.round(x), y: Math.round(y) } };
}

export function endpointNode(endpoint, byId, end) {
  if (endpoint.node) return byId.get(endpoint.node);
  return { id: `\0${end}`, anchor: true, shape: 'text', label: '', ...endpoint.point, width: 1, height: 1 };
}

export function endpointChanges(end, endpoint) {
  return { ...(endpoint.node ? { [end]: endpoint.node } : { [`${end}Point`]: endpoint.point }),
    [`${end}Port`]: endpoint.port ?? null };
}

export function connectionOptions(from, to, style) {
  return { ...style, ...(from.port && { sourcePort: from.port }), ...(to.port && { targetPort: to.port }) };
}

export function connect(source, from, to, style) {
  const ref = endpoint => endpoint.point ? endpoint : { node: endpoint.node };
  return addArrow(source, ref(from), ref(to), connectionOptions(from, to, style));
}
