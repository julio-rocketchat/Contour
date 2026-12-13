# GitOps / Paper

[Open the render](preview.png) and [inspect the D2](diagram.d2). Use this for workflows with distinct responsibilities and a few handoffs. Don't impose two lanes on one simple sequence.

**Question:** What changes when a build ships, and what reconciles the cluster? Follow GitHub to Actions to Docker Hub, then follow the digest change to the config repo. Argo CD watches Git and syncs Kubernetes. Kubernetes initiates the pull from the registry. Reads are dashed; publishing and syncing are solid.

**Composition:** The 1090 x 220 lanes begin at y = 5 and 315. The 90 px gutter is working space for `Pin digest`, not wasted margin. Card centers align at x = 173, 550 and 927. The two center cards widen to 232 px together; the outer cards stay at 206. All six use 132 px height, 18 px corners and 20 px names. The registry sits directly above the cluster, giving `Pull image` a short vertical route. `Watch` points left on purpose.

**Palette:** Paper `#F7F7F5`, card `#FFFFFF`, name `#212733`. Build fill / border / ink `#F1F4F9` / `#B9C9DB` / `#516784`; release `#F1F5F1` / `#B9CDC3` / `#4A7264`. Blue `#5579AF` carries builds, green `#47836D` carries reconciliation. One warm line `#8E5B3D` marks the handoff.

**Adapt:** Align communicating peers across lanes before adjusting connectors. Let a title and a quiet tint distinguish responsibility. If every second arrow crosses a lane, regroup by actor or use a sequence instead. Don't add a direct CI-to-cluster deployment arrow to make the rows symmetrical.

Run from this directory: `contour render diagram.d2 --theme paper --scale 2 --padding 48 -o sample.png`. Copy the whole directory to experiment. Marks recovered from the original Contour gallery export are illustrative, not licensed here as reusable icons. Check rights before redistribution.
