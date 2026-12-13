# Review the image, not just the code

## Required loop

1. Establish a baseline for edits. Inspect the revision and render the whole current diagram in its actual theme. Record existing issues separately. A selection crop alone cannot show what an adjacent route will hit.
2. Render the **candidate** to a fresh path. New work: create in a scratch directory with its assets, run `contour validate FILE --visual` and `contour render FILE --theme THEME -o candidate.png`. Existing standalone file: `contour edit FILE --ops @changes.json --revision REV --preview candidate.png --theme THEME`. Live: `contour live preview --session ID --revision REV --ops @changes.json -o candidate.png`. Read diagnostics including warnings. Exit 2 from visual validation means visual errors; a clean exit is not proof of good design.
3. Open the image. At a glance, can you see the subject, direction and groups? At reading size, trace every required relationship and check names, icon weight, spacing, labels, strokes, clipping and contrast. Zoom into dense parts; zoom back out. Check the actual target format too when delivering a different export. If the tools cannot show the image, say **not visually verified**, give the render path and specific remaining checks. Do not assign visual scores or claim visual approval.
4. Do the comparison below **before scoring**. Fix accuracy first, then composition, then local spacing and styling. Render and inspect again after each meaningful pass. If a constraint blocks a fix, name the affected object and tradeoff; don't inflate the rating or change unrelated work to pass.
5. Save or propose **only** the reviewed candidate with the same revision, operations and scope. On a stale revision start from a fresh snapshot. A preview is not a proposal. A proposal is not an applied edit. After acceptance or saving, revalidate and inspect the actual result. Keep editable D2 plus local assets. Report what you checked and any exceptions concisely; give the scorecard only if requested.

## Compare before declaring it ready

For substantial visual work, open the closest approved reference beside the candidate at the same display width. Include the baseline when editing. For a small edit, compare just the affected detail and its context. Judge the intended medium, not a giant export viewed at full resolution.

- **Glance:** Without reading the names, what looks most important? If two incidental logos dominate a field of blank cards, resolve the icon set or simplify the treatment. Can you distinguish the primary path from the supporting system?
- **Trace:** Follow the most complicated transaction out and back. Name the actor at each arrowhead. Check captions against group edges and junctions. Can the smallest verb be read without zooming? Look for an unnecessary step between nearly aligned peers.
- **Challenge:** What would stop you from putting this beside the reference in the README? Name the weakest visible decision and its effect on the reader. If an independent visual reviewer is available and permitted, give them the brief and images without your scores. Otherwise do a fresh image-only pass before looking at diagnostics. Never send private material to another service without permission.
- **Resolve:** Correct the strongest in-scope objection, render again and check that the improvement did not create a new collision. Don't make changes just to meet a pass count. If no blocker remains, identify what the image demonstrates. Never claim an independent review when you did the check yourself.

Calibration: the [first checkout pass](../references/checkout-graphite/first-pass.png) had zero diagnostics. The step after Cloudflare and the webhook caption on a boundary still merited another pass. Compare the [final render](../references/checkout-graphite/preview.png). The captions and paths, not the validator's status, are the evidence.

## Evidence-based rubric

Use one observation per applicable dimension. Name a node, edge, alignment, color pairing or constraint, not just “looks good”. These are the agent's judgments, not machine measurements. No averaging away a failure. Mark truly irrelevant dimensions N/A with a reason.

| Dimension | Aim | Evidence to look for |
| --- | ---: | --- |
| Technical accuracy | 10 | Every participant, boundary, protocol and arrow direction follows the brief or a named assumption. |
| Composition | 9 | The important path fits the target surface without panning; grouping answers the question. |
| Visual hierarchy | 9 | The eye finds the intended actor or first step before a container or secondary path. |
| Typography and readability | 9 | Longest names and smallest verbs read at delivery size without clipping or awkward wraps. |
| Spacing and alignment | 9 | Peer baselines, repeated gaps, outer margins and title padding are optically consistent. |
| Color harmony | 9 | Text contrasts with its actual surface; accents have roles that survive grayscale. |
| Connector routing | 9 | Every head and caption belongs unambiguously to its route. No unexplained collisions. |
| Iconography | 9 | Correct recognizable marks, balanced visible weight, compact gaps; no squashed logos. |
| Visual simplicity | 9 | Removing any remaining group, legend or repeated annotation would lose information. |
| Overall aesthetic | 9 | At thumbnail and reading size it feels like one coherent piece, comparable to the chosen reference. |

**Scale:** 10 = no material improvement found after an explicit check; 9 = strong with only optional polish; 8 = readable and correct with a specific minor compromise; 7 or below = a visible or functional problem. Any score below 8 requires another refinement and inspection pass. A wrong relationship, hidden content or new visual error blocks a finished verdict at any score. If the problem is outside the authorized scope, flag it instead of silently expanding the edit.

Example: “Routing 7: `Pin digest` looks attached to `Watch`. Move it into the inter-lane gutter and re-render.” Only raise the rating after observing the new image. A crossing warning can be intentional; explain why the paths remain distinguishable.
