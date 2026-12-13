# Observability / Midnight

[Open the render](preview.png) and [inspect the D2](diagram.d2). Use this for fan-in, transformation and fan-out. Avoid a central hub if the system has no real intermediary.

**Question:** Where do the three signals land, and how are they read? Sources send OTLP to the collector. Metrics, logs and traces go to different stores. Grafana queries those stores from the right, not through the collector. Trace the arrowheads, not just the colors.

**Composition:** Three 166 x 116 producers align with three 192 x 116 stores, centerlines at y = 65, 244 and 423. A 236 x 152 collector and a 188 x 144 query client share the middle axis. No extra frames: regular columns already announce groups. The center branch stays straight. Broad 32-38 px bends let the outer paths peel away. Compare `worker -> otel` and `dashboard -> logs`: one shared label per family, offset from junctions. Only combine stems where the operation and its direction agree.

**Palette:** Background `#0C1120`. Collector fill / stroke / ink `#242348` / `#9880F2` / `#ECE4FF`. Grafana `#32212A` / `#FC9961` / `#FFE4CE`. Use coral `#F6807E` for Metrics, gold `#EFC56E` for Logs, pink `#E28ACA` for Traces. Preserve explicit signal names. Queries use quiet dashed `#8A92BB` so they never read as another downstream signal.

**Adapt:** Balance visual weight, not node count. A fourth producer need not imply a fourth signal. With many unrelated paths, separate ingestion and querying instead of introducing a rainbow or forcing all arrows through one knot.

Run from this directory: `contour render diagram.d2 --theme midnight --scale 2 --padding 48 -o sample.png`. Copy the whole directory to experiment. Marks recovered from the original Contour gallery export are illustrative, not licensed here as reusable icons. Check rights before redistribution.
