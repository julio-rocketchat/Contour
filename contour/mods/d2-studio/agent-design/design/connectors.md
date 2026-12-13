# Connectors

Trace each edge aloud: who initiates what, toward whom? Choose the viewpoint explicitly. A pull request for an image runs from the cluster to the registry; the bytes return the other way. Don't reverse an arrow to make the page look tidier.

- Place the endpoints on a shared axis first. Start with a direct route for aligned peers or adaptive elbows for stepped flows. Reserve curves for feedback or a deliberate branching rhythm. Keep similar corners consistent: the references use about 17 px for short bends, 32-38 for long branches, 2 px lines and 9-10 px heads.
- Reserve gutters for arrows **and** their captions. Keep arrowheads clear of cards and group titles. Separate parallel lines. A shared stem only makes sense for the same operation and direction; avoid ambiguous junctions. Move a node or exchange peer rows before adding a chain of waypoints.
- For a request and a separate callback, give each its own channel and arrowhead. In [Checkout](../references/checkout-graphite/README.md) the solid charge goes out above Stripe; the dashed webhook returns inside the loop, clear of the event leaving the API below. A bidirectional arrow would hide the distinction. Do not invent a callback just to copy this pattern.
- Trace routes at display size. Check for a small step between nearly aligned cards, a caption straddling a frame edge, two heads entering the same spot or an arrow that seems to start at a child instead of its group. Fix the axis first, then the attachment and bends, then the label offset. A validator can miss all four.
- Use one consistent distinction, such as solid for publication and dashed for reads. Name the operation too. Label a repeated relationship once only when its scope is unambiguous. Use `Watch`, `Pin digest` or `HTTPS / WSS`, not generic `connects to`.
- Put short labels on the longest unobstructed segment. Keep a little air between ink and stroke. On vertical runs, put the label beside the line. Never cover a bend or make the caption appear to belong to the adjacent arrow.
- When editing, inspect the exact indexed edge. Prefer a small `labelOffset` correction over rerouting. Keep existing manual bends, fixed sides and endpoints unless the task needs a change. Check the opposite end and the full diagram after moving anything.

For example, only if the inspected ID matches, `{"op":"update","id":"(api -> db)[0]","labelOffset":{"x":0,"y":-8}}` sets an absolute offset from the automatic label position, not an incremental nudge.
