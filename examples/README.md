# Try Contour

Open [delivery.d2](delivery.d2) with the D2 CLI or in Split view. For the positions shown in the gallery, open the [canvas version](canvas/delivery.d2) in Contour. Both describe the same delivery pipeline. Build and tests must finish before the package goes to staging. A readiness decision either promotes it or sends it to review.

[Checkout](checkout.d2) follows an order from storefront to receipt. [Publish](publish.d2) is a review loop. All three top-level files use ordinary D2 and need no image assets.

```sh
d2 --layout=elk examples/delivery.d2 delivery.svg
d2 --layout=dagre examples/publish.d2 publish.png
```

Use **Export → D2 · Auto layout** to make a portable version after arranging objects in Contour. The positioned file in `canvas/` uses native D2 `left` and `top`, which stock Dagre and ELK cannot lay out directly.
