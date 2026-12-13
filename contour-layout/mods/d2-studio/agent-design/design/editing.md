# Editing an approved canvas

Treat the existing arrangement as a design decision. Preserve what the user approved, not every accidental gap. For advice only, inspect and explain; do not propose edits.

**Choose the scope first.** A local correction preserves the surrounding layout. A new subsystem warrants a whole-canvas preview: test whether a side panel, lane or extension best preserves the main story. A requested redesign permits a new arrangement, not a new architecture. If a broad reflow is out of scope or would move pinned content without permission, explain the option first.

1. Inspect the live selection or standalone file and render the full baseline. Identify the exact public IDs, neighbors, shared endpoints, active theme and existing diagnostics. Note which elements must stay still. Never substitute a saved file for a live draft.
2. Infer a small local style sheet from two nearby peers: footprint, gaps, corner radius, name size, accent strength, icon treatment, route sides and caption offset. Match the user's choices over any reference. If a lone object differs intentionally, leave it alone.
3. Make the smallest effective change for that scope. Preserve IDs, layer order, asset paths, comments, manual bends, pinned geometry and unrelated styles unless the request requires changing them. For a regrouping, use real parent and child IDs, not a decorative rectangle. Map old IDs to their new qualified names. Check every incoming and outgoing relationship, including links to the group itself, before removing superseded nodes. Comparing counts alone won't catch a reversed or misattached edge.
4. Compare both images at the same reading size. Check the silhouette, neighboring labels and affected endpoints. Keep baseline issues separate from regressions. Never run global layout or `--fix` for a local edit. Scope route fixes with `--selection` or explicit IDs; for operations include only the affected objects.
5. For a live edit, render with `live preview` first. Submit one `live propose` with the same revision and operations only after review. Leave Apply and Discard to the user. For a file, use a preview, then a new copy or a revision-guarded write only when authorized. Never replace an open document on disk.

## Two different scopes

**“Add Redis to Rocket.Chat.”** Establish what Redis actually does here. If unclear, don't invent a cache, queue or connection. Use an approved mark if available. Match the service column's proportions and 18 px labels, give Redis a subdued role-appropriate accent, and leave the focal card dominant. Prefer an unused slot or extend just the affected frame. If the change requires moving pinned content or a major reflow, show the tradeoff first.

**“Move the Messages label up a bit.”** Inspect the indexed connection and its current offset. Adjust only its y offset while preserving x. The gateway, card positions, side bindings, line style and other labels must remain untouched. Don't use the opportunity to switch themes or rebalance the frame.
