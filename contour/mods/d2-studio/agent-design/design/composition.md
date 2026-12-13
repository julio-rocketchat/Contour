# Plan before placing nodes

Do this briefly, not as a questionnaire. Use the user's brief and the diagram itself. Ask only when a missing fact changes the story. Never invent behavior to fill a row.

1. Write one sentence for the intended reader: “After looking, I can explain ...”. Identify the entry, subject, exit, primary direction, independent actors, and what can be omitted. Verify interactions against the user's evidence. Mark illustrative assumptions explicitly.
2. Sketch the relationships without styling. Use one column per responsibility for an architecture, lanes for handoffs, a central hub for actual convergence, time order for a sequence or a single decision axis for branches. A return path may run against the reading direction. Label it instead of reversing it.
3. Compare two plausible arrangements for a new composition, redesign or subsystem addition. Start an edit with the current layout. Compare a lower lane with a side column: which leaves a larger readable main path and fewer bends at the target size? Don't simply append the last thing requested to the bottom. Keep the existing layout for local changes.
4. Use the actual destination aspect ratio. For a live board, `viewport.width / viewport.height` gives its shape; `viewport.zoom` gives the current scale. Inspect a fit-sized render as well as a close-up. Empty side margins plus cramped vertical labels suggest spending width instead of shrinking type. Don't stretch boxes to fill the screen or change the user's camera.
5. Measure the longest names with their icons. Start with peer cards around 180 x 116, similar 18 px corners, 30-60 px gaps within a group, 32-48 px frame padding and a separate heading strip. Reserve 120-190 px between columns carrying labels, more for long verbs. These are starting points in logical units. Use consistent increments and optically balance the outside margins.
6. Choose one emphasis device first: size, isolation or contrast. Tint a container lightly only if it explains a boundary or phase. Leave air around a meeting point. Don't give every card a halo, every group a nested box or every edge a legend.
7. Place the geometry, connect it, then render. If routing looks tangled, swap two peer positions or change the overall arrangement before nudging every label. Recheck accuracy. Remove elements that no longer answer the question.

## Compose the negative space

Start with the busiest actor and the longest caption. Align the centers of communicating cards, even when their sizes differ. Then align the headers and outside edges of comparable groups. A frame should describe a real boundary, not a way to fill a gap. Leave the external actors unframed when the main system boundaries are already clear.

Assign empty spaces jobs: an outgoing action, a separate return, a signal channel or a pause between responsibilities. In [Checkout](../references/checkout-graphite/README.md) the empty area above Stripe makes the payment loop readable. The telemetry path travels farther along the bottom to avoid cutting through the purchase flow. An extra bend is worthwhile when it removes ambiguity. Don't invent a node to balance a column.

## Translating a plan into Contour

- Inspect the selected example's D2 for exact `left`, `top`, `width`, `height`, `style.*`, dotted child IDs and `# @d2-studio` metadata. The examples use world coordinates. Preserve existing metadata and relative assets. Other D2 engines may lay out the document differently; judge the Contour render.
- For a new set of operations, add parents before children, nodes before connections. Use explicit `x` and `y` together for planned columns, or `near` for a new neighbor, never both. Prefer the current style of peers to hard-coded colors in edits. Keep labels short enough for the final display size.
- Example: a pipeline with separate build and deploy responsibilities can use two lanes. Put the registry directly over the cluster to shorten its pull request. If the user instead asks **when** each step runs, keep the same facts but lay them out in time order. Reusing the GitOps palette is optional; preserving who initiates each action is not.
