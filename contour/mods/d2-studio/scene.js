// D2 node keys are identities. Edge selectors, on the other hand, are only
// addresses in one revision. Keep a session identity separate from that address.
export class SceneIds {
  constructor() { this.serial = 0; }

  reconcile(previous, next, selected, saved, sourceEdit = false) {
    const picked = new Set(previous.filter(e => selected.has(e.id)).map(e => e.uid));
    const used = new Set();
    if (saved) {
      next.forEach((edge, index) => { edge.uid = saved[index]; });
    } else if (!sourceEdit && previous.length === next.length) {
      // Attribute edits, reverse and reconnect preserve declaration order.
      next.forEach((edge, index) => { edge.uid = previous[index].uid; });
    } else {
      // Match unchanged parallel connections before matching renamed labels.
      for (const withLabel of [true, false]) {
        const buckets = new Map();
        const key = e => JSON.stringify([e.source, e.target, withLabel ? e.label : null]);
        for (let i = previous.length - 1; i >= 0; i--) {
          const e = previous[i];
          if (used.has(e.uid)) continue;
          const k = key(e);
          if (!buckets.has(k)) buckets.set(k, []);
          buckets.get(k).push(e.uid);
        }
        for (const edge of next) if (!edge.uid) {
          const uid = buckets.get(key(edge))?.pop();
          if (uid) { edge.uid = uid; used.add(uid); }
        }
      }
    }
    const selection = new Set();
    for (const edge of next) {
      if (!edge.uid) edge.uid = ++this.serial;
      if (picked.has(edge.uid)) selection.add(edge.id);
    }
    return selection;
  }
}

export function snapshot(view, source) {
  return { source, origin: { ...view.coordinateOrigin }, uids: view.edges.map(e => e.uid),
    nodes: [...view.selection], edges: [...view.edgeSelection] };
}
