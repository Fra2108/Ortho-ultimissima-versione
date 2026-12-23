# Implementation checkpoints



## A/B — Baseline, manifest and forensic audit



- Development branch: ortholearn-v5-dev, derived from c2fa073.

- Frozen core and public v1 namespaces are unchanged.

- Complete baseline regression: 2051 passed (22.26 seconds).

- Manifest records all nine STEP/reference pairs, explicit orientations, reference view subsets, scale evidence, section requests, auxiliary-view scope and drafting requirements.

- Orientation entries are provisional until aligned visual review; raster references have no calibrated printing scale.

- Exact and Poly diagnostic reports completed for all nine models, six views each; raw HLR classification is preserved.

- Product continues to use Exact HLR. Poly is diagnostic only.

- New runtime geometry lives in orthocore_v5 and additive public APIs will use v2. Existing tag-protected directories are not edited.



## C–G — Exact emission, overlap, drafting and engine RC baseline



- Full regression: **2075 passed**, 51.75 s (`results/F-final-tests.log`).

- All nine aligned comparisons completed, including real sections and deterministic SVG/PDF exports. PDF renders inspected: `results/F-final/pdf-contact.png`.

- Five semantic HLR classes, each with independent visible/hidden decisions. Exact HLR remains authoritative.

- Partial line, circular and general B-Rep curve coincidences normalized; visible fragments dominate only coincident hidden intervals. Regression includes curved rational B-splines and preserved crossing/tails.

- CAD-derived centerlines, centermarks and regular pitch circles; partial cylindrical fillets excluded. Section hatching is clipped to actual material.

- Thickness: one continuous .35 mm visible stroke, .18 mm hidden dashed stroke. Profile is OrthoLearn STANDARD_V1, without a claim of ISO/UNI conformity.

- Version `ortholearn-v5.0-engine-rc1` is a reproducible engineering checkpoint, not final product acceptance.

- Residuals: supplied annotations/cutting-plane arrows/cartigli differ; auxiliary A remains explicitly outside canonical views; valid hidden details omitted manually in references remain, especially in valves. Tangent removal remains a named candidate policy.

- Raster references have no calibrated scale. Valve 2 uses explicit A3 fit candidate 1:4; comparisons use 1:2 consistently.

- H–N (mesh, cuboid, face projections, application integration and end-to-end/device verification) remain pending.


## H–J — Real mesh, rectangular box and face-local projections

- Full regression: **2092 passed**, 35.64 s.
- Real OCCT triangulation and separate exact CAD clipping; source shape remains unchanged.
- Three independent half extents from exact TeachingFrame bounds and explicit margins.
- Tests at six progress values, both REAR parents: shared hinge endpoints, rigid dimensions/bases, FRONT fixed, first-angle coplanar final net.
- Face adapter preserves model millimetres independently of sheet scale and placement.

## K–M — Additive API and frontend integration checkpoint

- Full regression: **2099 passed**, 75.72 s (`K-M-tests.log`).
- Nine-model direct API verification: **9/9 passed** (`M-api/summary.json`), including distinct section meshes and deterministic SVG/PDF.
- HTTP boundary verified on a real STEP: import, completion, cancellation and path validation.
- Frontend source preserves supplied components/layout and replaces normal-workflow mocks, duplicated unfolding, DOM SVG export and browser printing.
- Samples now load real supplied STEP files. Model/orientation changes invalidate pending results; worker processes keep CAD computation separate from UI.
- Actual GUI behavior remains unverified: TypeScript reports missing `three`; native-config production build fails on the same missing module. Network installation failed with EACCES, offline installation with ENOTCACHED; cached build tools were installed locally.
- Performance: seven simple models take approximately 0.5–1.3 s through direct API; valve 1 476.4 s and valve 2 189.7 s, with all six canonical views and an additional section.

## N — Pending, blocked by frontend dependency availability

- No desktop/tablet browser acceptance has been performed.
- No finished application release or Definition of Done claim.
- Remaining work: install Three.js/types, complete type/build checks, inspect actual app on desktop/tablet, exercise nine STEP files in UI, test selection/navigation/stale-state/cancellation/export, finish drawing annotations and assess residual clutter/performance.
