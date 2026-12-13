# Color and surfaces

Choose the background first. Give it the lowest visual weight. Prefer plain paper for exports. If a grid helps during editing, keep it barely perceptible. Never change a user's canvas settings to make an export look good.

- Start with a neutral surface, readable foreground and quiet structural stroke. Pick one emphasis color for the main actor or a small set for different kinds of flow. The reference notes give exact fill, stroke and text values. Sample a complete group of values, not an isolated bright hex code.
- Light: white cards, dark ink, very pale tinted groups, thin borders. Dark: lift the card slightly off the background, tint the fill toward its accent, use a mid-tone stroke and near-white text. A saturated logo rarely needs a saturated card.
- Give color a job. In Midnight the coral, gold and pink lines go to matching backends. Neutral dashed lines distinguish queries. Names, direction, position or line style must preserve meaning in grayscale.
- Separate brand recognition from diagram hierarchy. A bright mark can sit on a restrained tinted surface. Give the primary card a little more area, stronger ink and a clearer outline; keep peer borders thin. Compare the 2 px checkout outline with the 1 px peers in [Graphite](../references/checkout-graphite/README.md). The infrastructure header should not overpower the work inside it.
- Use the same color for the same role across the diagram. A green success path should not double as an unrelated secondary path. Avoid gradients, large shadows and borders louder than the content unless the user established them.
- Check small text against its actual fill (aim for 4.5:1) and necessary strokes against adjoining surfaces (aim for 3:1). Switch to a compatible foreground or lighten/darken its surface, not the whole diagram. Do not claim measured contrast without measuring it.

`--theme paper`, `--theme obsidian` and `--theme midnight` set the canvas palette, not every explicit D2 color. When changing themes, inspect fixed fills, labels, marks and connectors together. Preserve theme inheritance on an existing board where possible.
