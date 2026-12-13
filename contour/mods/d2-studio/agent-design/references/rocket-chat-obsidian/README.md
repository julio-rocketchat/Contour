# Rocket.Chat / Obsidian

[Open the render](preview.png) and [inspect the D2](diagram.d2). Use this for a product flanked by clients and dependencies. Avoid this treatment when three independent stages should carry equal weight.

**Question:** How do clients reach Rocket.Chat and what does the server use? Trace the horizontal axis from Desktop through Cloudflare to Rocket.Chat and MongoDB. In this example Cloudflare proxies HTTPS and WSS to an origin using TLS. It is not a chat client. Check the actual deployment before reusing that label.

**Composition:** Peer centers sit at y = 108, 252, 396. Both 258 x 480 groups have a muted dashed outline and modest uppercase title. Peers are roughly 180 x 114; Cloudflare is 180 x 132. Only Rocket.Chat gets 224 x 156, a 27 px radius and a 23 px name. Compare `chat` with `services.db`: extra area and brighter edges, not a gratuitous shadow, signal ownership of the story. The two outer elbows meet the top and bottom, leaving the center route straight.

**Palette:** Background `#101113`. Focal fill / edge / ink `#361D29` / `#EF6788` / `#FFE2E9`. Gateway `#2E231C` / `#A57247` / `#FFDDBB`. Client frame `#16191F` / `#393F4A` / `#9FA9BD`. The warm central connection `#F0A772` separates transit from quiet blue client links. Outbound labels describe actual uses, not just vendor names.

**Adapt:** Keep the gateway visually subordinate. If only one client exists, omit the empty frame. If adding another dependency, protect existing labels and the center route; extend only the needed group. Don't imply every deployment uses Okta or S3.

Run from this directory: `contour render diagram.d2 --theme obsidian --scale 2 --padding 48 -o sample.png`. Copy the whole directory to experiment. Marks recovered from the original Contour gallery export are illustrative, not licensed here as reusable icons. Check rights before redistribution.
