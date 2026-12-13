# Checkout / Graphite

**Question:** How does an order get paid, fulfilled and observed? Follow the same twelve directed connections through three images. Open them at the same **display width**, not the same zoom percentage. Keep the important names readable at the destination size.

1. [Before](before.png): Hide the labels for a moment. The two visible marks make Kubernetes and OpenTelemetry look like the subjects. The checkout path and payment partner are mostly anonymous boxes. The long row at the bottom reads like an appendix. This version passed visual validation.
2. [First pass](first-pass.png): The product marks, app symbols and dedicated observability column helped immediately. This version also passed. Look closer: the Cloudflare line takes a short step up to Storefront, `Webhook` sits on the cluster boundary and the caption for publishing starts very close to that boundary. The reader still has to resolve small ambiguities.
3. [Final render](preview.png) and [editable D2](diagram.d2): Cover the text again. Checkout is the focal point, the two systems have separate frames, and the rows guide the eye. Follow the solid charge to Stripe, the dashed webhook back, and the amber event to Kafka. Nothing depends on knowing the color code.

## Decisions worth borrowing

- **Spend width where it saves a turn.** The original drawing used about 1.36:1. The revision is about 1.72:1. A separate vertical Observability group uses the available width instead of adding another floor. Kubernetes and Observability share a top, bottom and header rhythm. The external services do not need another frame. For a tall destination, test a lane instead.
- **Make rows carry meaning.** Center Storefront with Cloudflare and Redis at y = 221; Checkout API with PostgreSQL at 415; Fulfillment worker with Kafka at 626. These are axes, not a command to fill every cell. The space above Stripe belongs to the two payment paths. Align *centers* when card heights differ.
- **Give roles different visual weight.** Peer names are 20-21 px, the Storefront name is 22, and Checkout API gets 26 px, a 270 x 144 card and a 2 px outline. Peers use a 1 px outline. The two group headers stay at 18 px. Edge labels increased from 15 to 17-18. Shorten wording or widen gutters before reducing type. At the second pass `Proxy HTTPS` overlapped Cloudflare. Recovering 12 px from the left cards cleared the caption without shrinking it.
- **Finish the icon system.** The initial library had Kubernetes and OpenTelemetry but not every brand. Reuse trusted local marks, source missing ones where permitted, and draw a related family of simple outlines for the shopper, storefront, checkout, worker, storage and monitoring. Center each above its own name. Avoid depicting a generic storage role as a specific database product.
- **Separate the return path.** `Charge card` leaves the left side of Checkout, bends down and enters Stripe. The dashed `Payment webhook` returns through a different channel. The short two-line label sits inside the loop, not across the group border. `Publish OrderPaid` leaves below the API; the returning event terminates at the worker. The OTLP route starts at the cluster, not just the worker. Grafana queries storage, not the collector.
- **Use a quiet palette with one hero.** Graphite `#1A1A1A`, cluster `#1B2230`, observability `#21212F`. Checkout fill / outline / ink `#234677` / `#8CBEFF` / `#F5F9FF`. Reserve violet `#AC9CFA` for payment and amber `#DDB673` for events. The marks provide recognition; muted backgrounds keep the focal card dominant.

Use these decisions for a multi-system architecture, a feedback loop or a new subsystem that strains the old layout. Do not copy its four columns into every diagram. The test is whether the next reader can find the subject, trace both directions and explain the grouping more quickly.

## Reproduce locally

Copy the folder, including `icons/`, before experimenting. From the copy:

```sh
contour validate diagram.d2 --visual
contour render diagram.d2 --theme graphite --paper dots --scale 2 -o checkout.png
```

The PNGs show a Contour canvas, not UI screenshots. Font metrics and grid strength can vary by installation. The D2 and local assets are the editable version.

## Artwork

Cloudflare and Grafana come from the Rocket.Chat and Observability studies. Kubernetes and OpenTelemetry are [CNCF artwork](https://github.com/cncf/artwork/tree/64e9b173afa1ce482702ffa85d3f6cf60b49835a) subject to the [Linux Foundation trademark guidelines](https://www.linuxfoundation.org/trademark-usage/). Redis and PostgreSQL use cropped PNG renders of [Devicon v2.17.0](https://github.com/devicons/devicon/tree/v2.17.0/icons) originals. Stripe and Apache Kafka use light-on-dark PNG renders of [Simple Icons](https://simpleicons.org/) marks. The six other line symbols were drawn for this study. Product marks identify their respective owners; no endorsement or general reuse rights are implied. Check permissions before redistribution.
