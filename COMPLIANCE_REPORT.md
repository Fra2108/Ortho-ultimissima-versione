# COMPLIANCE REPORT — Capitolato Esecutivo Motore CAD Rev. 3.0

**Progetto:** OrthoLearn (`ortholearn@5.0.0`, `engine_version: 5.0-rev3`)  
**Data verifica finale:** 2026-12-04  
**Esito complessivo di qualificazione:** **`PARTIAL`**

> **Dichiarazione di trasparenza (Capitolato Parte I & Parte IX):**  
> Il progetto **NON** dichiara lo stato `QUALIFIED` per due cause oggettive documentate:  
> 1. **SolidCore (`Gate F1 — Opzione A`):** `BLOCKED` per assenza della toolchain `rustc`/`cargo` nel container di esecuzione. Il sistema utilizza il backend esatto alternativo **`OcctBackend` (`replicad-opencascadejs@1.2.1`, B-Rep reale `HLRBRep_Algo` + taglio solido `BRepAlgoAPI_Cut`)** come kernel `EXACT_FIRST`.  
> 2. **Modelli STEP esterni `Componente_1.step`, `Componente_2.step`, `Componente_3.step`:** non inclusi nella consegna né in `validation/dataset/`. Pertanto i test **`G29`, `G30`, `G31`** sono marcati esplicitamente **`NOT_RUN`** (`SKIP`) e mai simulati o marcati `PASS`.

---

## 1. Stato dei Gate F0–F8 (Capitolato Parte VI & IX)

| Gate | Descrizione | Stato | Evidenza verificabile |
|---|---|---|---|
| **F0** | Baseline, inventario file, SHA-256 input, pulizia fixture | **PASS** | Sezioni 5 e 6 sotto; `validation/results/rev3/` |
| **F1** | Scelta backend: SolidCore (`BLOCKED`) → `OcctBackend` B-Rep reale (`READY`) | **PASS (Opzione B)** | `GET /api/v2/health` → `OCCT READY` (2 worker, `replicad-opencascadejs@1.2.1`), `SOLIDCORE UNAVAILABLE` |
| **F2** | Import STEP B-Rep, unità, placement e feature reali | **PASS** | `server/cad/backend/occtWorker.ts`, `brepAnalysis.ts`, `G06–G08`, `G18`, `G32`, `G33` |
| **F3** | HLR B-Rep reale, silhouette analitiche, intervalli modulari & copertura | **PASS** | `server/cad/geometry/*`, `G01–G10`, `G20`, `Q02–Q10`, `Q13–Q14` |
| **F4** | Sezioni B-Rep reali, hatching solo materiale, assi & pattern adattivi | **PASS** | `sectionCap.ts`, `section.ts`, `drafting.ts`, `G11–G16`, `G21`, `Q11–Q12`, `Q24` |
| **F5** | `PaperScene` unificata, export SVG/PDF-1.4 e audit decodificato | **PASS** | `paperScene.ts`, `stylePolicy.ts`, `export.ts`, `G19`, `G22–G23`, `Q15` |
| **F6** | Suite completa `npm test`, `npm run smoke`, `npm run lint`, `npm run build:all` | **PARTIAL** | `npm test`: **92 PASS, 0 FAIL, 3 SKIP (`G29–G31` `NOT_RUN`)**; `smoke`: **PASS**; `lint` & `build:all`: **PASS** |
| **F7** | Verifica end-to-end headless browser Playwright + runtime API v2 + benchmark | **PASS** | `playwright-cli` 1440×900 (`0` errori console), `Q20–Q23`, `FINAL_BENCHMARKS.json` |
| **F8** | Packaging riproducibile, `package-lock.json`, licenze, `COMPLIANCE_REPORT.md`, ZIP | **PASS** | `package-lock.json`, `README.md`, `THIRD_PARTY_LICENSES.md`, `OrthoLearn_Rev3_Release.zip` |

---

## 2. Stato degli interventi M01–M28

| ID | Modulo/i | Stato | Note sintetiche |
|---|---|---|---|
| `M01` | `stepLoader.ts`, `occtWorker.ts` | **COMPLETATO** | Loader B-Rep OCCT con unità STEP, body IDs e `TopoDS_Shape`; `occt-import-js` per mesh e validatore indipendente. |
| `M02` | `facade.ts`, `solidcoreBackend.ts`, `occtBackend.ts`, `meshBackend.ts` | **COMPLETATO** | Routing `EXACT_FIRST` su `OCCT`, `preview` veloce e `fallback_to_mesh` esplicito senza falsi `PASS`. |
| `M03` | `session.ts` | **COMPLETATO** | Cache async LRU + budget byte, lease tracking (`acquireLease`), coalescenza in-flight (`coalesceInFlight`), contatore generazione. |
| `M04` | `occtWorker.ts`, `projection.ts` | **COMPLETATO** | HLR B-Rep (`HLRBRep_Algo`) su geometria esatta con classificazione `OUTLINE`, `SHARP`, `FILLET_BOUNDARY`, `PARAMETRIC_SEAM`. |
| `M05` | `projection.ts`, `tolerances.ts` | **COMPLETATO** | Rimossi margini indiscriminati `1.8 mm` dal definitivo; `eps_v` kernel-driven e tracciamento `UNCERTAIN`. |
| `M06` | `geometry/intervalCoverage.ts`, `projection.ts` | **COMPLETATO** | Preservazione visibilità locale e sliver sub-`0.35 mm` (`G09`: `0.22 mm`). |
| `M07` | `geometry/exactCurve.ts`, `intervalCoverage.ts` | **COMPLETATO** | Curve analitiche (`LINE`, `CIRCLE`, `ARC`, `ELLIPTIC_ARC`, `RATIONAL_CONIC`, `BSPLINE`), intervalli modulari `[0, 2π)` e `stitchCircularFamilyG01`. |
| `M08` | `geometry/intervalCoverage.ts`, `relevance.ts` | **COMPLETATO** | Deduplicazione rigorosa per coincidenza di supporto e intersezione intervalli; archi disgiunti preservati (`G02`). |
| `M09` | `relevance.ts` | **COMPLETATO** | Modalità `raw` non distruttiva e `intelligent` con protezione di silhouette/aperture/spigoli reali. |
| `M10` | `geometry/silhouetteValidator.ts` | **COMPLETATO** | Validatore indipendente dell'impronta proiettata e fori passanti/ciechi (`G08`, `Q13`, fault injection `Q14`). |
| `M11` | `geometry/topologyGraph.ts` | **COMPLETATO** | Rilevazione gap `0.1 mm`, `1.5 mm`, `20 mm` senza soglia superiore artificiale; T-junction valide accettate (`G05`). |
| `M12` | `geometry/topologyGraph.ts`, `exactCurve.ts` | **COMPLETATO** | Ricomposizione verificata senza segmenti fittizi (`G01`, `G05`). |
| `M13` | `projection.ts` | **COMPLETATO** | Rimossa `lookupPrecomputedExactViews` dal percorso produttivo (`grep` pulito). |
| `M14` | `types.ts`, `geometry/sourceProvenance.ts` | **COMPLETATO** | Contratti `ProjectedPiece`, `SourceRef`, `Accuracy`, `ProjectionQuality`, `StageSnapshot` (`A`–`F`). |
| `M15` | `brepAnalysis.ts`, `occtWorker.ts` | **COMPLETATO** | Feature B-Rep reali (cilindri, coni, sfere, tori, raccordi, nervature, fori interrotti `G15`). |
| `M16` | `drafting.ts`, `brepAnalysis.ts` | **COMPLETATO** | Raggruppamento 3D coassiale (`axialGroups`) distinto dalla coincidenza 2D (`G14`). |
| `M17` | `drafting.ts` | **COMPLETATO** | Diametri misti (`Ø6` + `Ø12`) ammessi su stessa primitiva (`G11`). |
| `M18` | `drafting.ts` | **COMPLETATO** | Riconoscimento flange rettangolari invariante a rotazione `0°/30°/90°` (`G12`). |
| `M19` | `drafting.ts` | **COMPLETATO** | Primitive concentriche ravvicinate (`R=24` vs `R=27`) preservate distinte (`G13`). |
| `M20` | `drafting.ts` | **COMPLETATO** | Collinearità assi vincolata senza clustering transitivo distruttivo (`G04`, `Q05`). |
| `M21` | `drafting.ts` | **COMPLETATO** | Pianificatore assi adattivo globale/diametrale/locale (`R001–R009`, `R020–R022`, `R028`, `R039`, `Q11`). |
| `M22` | `tolerances.ts` | **COMPLETATO** | Registro unico `deriveTolerances` (`eps_p`, `eps_theta`, `eps_c`, `eps_v`, `eps_t`, `eps_a`, `eps_g` separata in `paper_mm`). |
| `M23` | `frames.ts`, `orientationAdvisor.ts`, `crossViewCheck.ts` | **COMPLETATO** | Terna destrorsa ortonormale (`G18`, `Q09`) e verifica incrociata multi-vista (`G32`, `G33`). |
| `M24` | `sectionCap.ts`, `section.ts` | **COMPLETATO** | Taglio booleano B-Rep OCCT reale e tratteggio 45° solo materiale (`G21`, `Q24`). |
| `M25` | `drafting/paperScene.ts`, `stylePolicy.ts`, `export.ts` | **COMPLETATO** | Scena unica `PaperScene`, pattern in `paper_mm` (`Q12`), export SVG + PDF-1.4, audit `F_EXPORT_DECODED` (`G23`). |
| `M26` | `CadViewport.tsx`, `FrontPreviewPanel.tsx`, `SheetPreview.tsx` | **COMPLETATO** | UI collegata agli endpoint v2 con badge `PREVIEW · MESH` / `ESATTA · OCCT (PASS)` e toggle `Diagnostico`/`Tecnico`. |
| `M27` | `engine.test.ts`, `rules46.test.ts`, `relevance.test.ts`, `sectionCap.test.ts`, `complianceRev3.test.ts` | **PARTIAL** | 92 PASS, 0 FAIL, 3 SKIP (`G29–G31` `NOT_RUN` per STEP assenti). |
| `M28` | `server.ts`, `package.json`, `package-lock.json`, `occtBackend.ts` | **COMPLETATO** | Worker pool limitato + coda (`503 OVERLOADED`), abort cooperativo (`G26`), isolamento sessione (`403`), check pre-decode (`400`/`413`). |

---

## 3. Matrice di tracciabilità delle 46 regole attive (`R001`–`R050`)

> **Esclusioni tassative rispettate (`ESCLUSA` — non implementate come nuove funzionalità):**
> - **`R012`** (`ESCLUSA`): nessuna nuova scelta automatica o selettiva di visibilità dei nascosti.
> - **`R014`** (`ESCLUSA`): nessuna proposta/generazione automatica dei piani di sezione.
> - **`R015`** (`ESCLUSA`): nessuna generazione automatica di tracce, frecce o lettere di sezione.
> - **`R029`** (`ESCLUSA`): nessuna modifica forzata alla telecamera o alla vista 3D rispetto alle impostazioni utente.

| Regola | Modulo/i e simboli principali | Rif. SolidCraft | Test di riferimento | Tolleranza chiave | Esito | Log |
|---|---|---|---|---|---|---|
| `R001` | `drafting.ts::projectedDistinctAxialPositions`, `buildAdaptiveDrafting` | S14 | `T01`, `G14` | `eps_p <= 0.04mm` | PASS | `test_suite.log` |
| `R002` | `drafting.ts::recognizeSupportedPatterns` | S14 | `T03`, `G11`, `G27`, `G32`, `G33` | residuo radiale `<= eps_p` | PASS | `test_suite.log` |
| `R003` | `drafting.ts::buildAdaptiveDrafting` | S14 | `T04`, `G27` | `eps_theta <= 0.02rad` | PASS | `test_suite.log` |
| `R004` | `drafting/stylePolicy.ts::computeAdaptiveDash` | S13 | `T05`, `Q12` | `eps_dash_paper_mm=0.05` | PASS | `test_suite.log` |
| `R005` | `drafting.ts::recognizeSupportedPatterns` | S14 | `T03`, `G11`, `G32` | `eps_p` | PASS | `test_suite.log` |
| `R006` | `drafting.ts::buildAdaptiveDrafting` | S14 | `T04`, `G12`, `G33` | `eps_theta` | PASS | `test_suite.log` |
| `R007` | `drafting.ts::buildAdaptiveDrafting`, `tolerances.ts` | S13/S14 | `T06`, `G33` | `axis_overshoot=2.0mm` carta | PASS | `test_suite.log` |
| `R008` | `drafting.ts::resolveDraftingCollinearity` | S14 | `T06`, `G04`, `Q05` | `eps_theta_axis=0.008rad` | PASS | `test_suite.log` |
| `R009` | `drafting/stylePolicy.ts::computeAdaptiveDash` | S13 | `T05`, `Q12` | `eps_dash_paper_mm=0.05` | PASS | `test_suite.log` |
| `R010` | `occtWorker.ts`, `projection.ts`, `relevance.ts` | S06/S12 | `T07`, `G10` | `eps_theta=0.02rad` | PASS | `test_suite.log` |
| `R011` | `geometry/intervalCoverage.ts::resolvePieceIntervalCoverage` | S10/S17 | `T08`, `G02`, `G03`, `G09` | `eps_c <= 0.03mm` | PASS | `test_suite.log` |
| `R013` | `drafting.ts::buildAdaptiveDrafting`, `relevance.ts` | S13 | `T09`, `G20` | `eps_p` | PASS | `test_suite.log` |
| `R016` | `sectionCap.ts`, `section.ts::generate45DegreeHatches` | S16 | `T10`, `G21`, `G33`, `Q24` | step hatch `2.4mm` carta | PASS | `test_suite.log` |
| `R017` | `drafting/stylePolicy.ts`, `paperScene.ts`, `export.ts` | S13 | `T11`, `G22`, `Q15` | invariante geom. `0` HLR | PASS | `test_suite.log` |
| `R018` | `export.ts::makeSheet`, `paperScene.ts` | S13/S15 | `T11`, `G22`, `Q15` | `0` ricalcoli HLR | PASS | `test_suite.log` |
| `R019` | `drafting.ts::recognizeSupportedPatterns` | S15 | `T12`, `G12`, `G33` | support check + ortog. | PASS | `test_suite.log` |
| `R020` | `drafting.ts::buildAdaptiveDrafting` | S14 | `T13`, `G32`, `G33` | `eps_p` | PASS | `test_suite.log` |
| `R021` | `drafting.ts::buildAdaptiveDrafting` | S14 | `T13`, `G33` | `eps_p` | PASS | `test_suite.log` |
| `R022` | `drafting.ts::buildAdaptiveDrafting` | S14 | `T06`, `G33` | ambito feature 3D | PASS | `test_suite.log` |
| `R023` | `drafting/stylePolicy.ts::strokeStyle`, `paperScene.ts` | S13 | `T14`, `G23` | `eps_g=0.12mm` carta | PASS | `test_suite.log` |
| `R024` | `geometry/intervalCoverage.ts`, `tolerances.ts` | S10 | `T15`, `G04`, `G13` | `eps_c <= 0.03mm << 0.3` | PASS | `test_suite.log` |
| `R025` | `occtWorker.ts`, `geometry/intervalCoverage.ts` | S09/S10 | `T16`, `G03`, `G07`, `G09` | `eps_v <= 0.025mm` | PASS | `test_suite.log` |
| `R026` | `drafting.ts::projectedDistinctAxialPositions` | S14 | `T16`, `G15` | `eps_p` | PASS | `test_suite.log` |
| `R027` | `brepAnalysis.ts`, `relevance.ts` | S06/S12 | `T07`, `G10` | `eps_theta` | PASS | `test_suite.log` |
| `R028` | `drafting/stylePolicy.ts::computeAdaptiveDash` | S13 | `T05`, `Q12` | `secondaryMultiHub` | PASS | `test_suite.log` |
| `R030` | `frames.ts::resolveFrame`, `orientationAdvisor.ts` | S15 | `T17`, `G18`, `G33` | ortonorm. `1e-6` | PASS | `test_suite.log` |
| `R031` | `frames.ts::canonicalViewFrame`, `export.ts::makeSheet` | S15 | `T17`, `G18`, `G19`, `Q09` | matrice rigida `det=+1` | PASS | `test_suite.log` |
| `R032` | `occtWorker.ts`, `geometry/silhouetteValidator.ts` | S08 | `T18`, `G06`, `Q13`, `Q14` | `eps_v`, `eps_p` | PASS | `test_suite.log` |
| `R033` | `geometry/topologyGraph.ts::auditProjectedTopology` | S17 | `T18`, `G05` | `eps_p=0.015mm` | PASS | `test_suite.log` |
| `R034` | `geometry/exactCurve.ts::stitchCircularFamilyG01` | S06/S17 | `T19`, `G01` | `eps_p`, `eps_theta` | PASS | `test_suite.log` |
| `R035` | `occtWorker.ts`, `relevance.ts` | S06/S12 | `T07`, `G10` | `TANGENT_FILLET` distinta | PASS | `test_suite.log` |
| `R036` | `occtWorker.ts`, `brepAnalysis.ts` | S14 | `T19`, `G15` | sweep & asse B-Rep | PASS | `test_suite.log` |
| `R037` | `brepAnalysis.ts::groupVerifiedCoaxialFeatures` | S14 | `T01`, `G04`, `G14`, `Q05` | `eps_theta_axis`, `eps_p` | PASS | `test_suite.log` |
| `R038` | `drafting.ts::recognizeSupportedPatterns` | S14 | `T12`, `G12`, `Q11` | verifica supporto / 120° | PASS | `test_suite.log` |
| `R039` | `drafting.ts::buildAdaptiveDrafting` | S14 | `T04`, `G32`, `G33` | politica adattiva | PASS | `test_suite.log` |
| `R040` | `brepAnalysis.ts`, `drafting.ts` | S14 | `T01`, `G14` | `physicalCount` separato | PASS | `test_suite.log` |
| `R041` | `occtWorker.ts`, `geometry/silhouetteValidator.ts` | S09 | `T16`, `G07`, `G08`, `Q08`, `Q13` | ray-trim B-Rep `eps_v` | PASS | `test_suite.log` |
| `R042` | `facade.ts`, `occtBackend.ts` | S06/S15 | `T20`, `G20` | HLR indipendente per `-d` | PASS | `test_suite.log` |
| `R043` | `drafting.ts`, `tolerances.ts` | S13 | `T06`, `G33` | `s_min/s_max + delta` | PASS | `test_suite.log` |
| `R044` | `geometry/intervalCoverage.ts`, `drafting/stylePolicy.ts` | S10/S13 | `T08`, `G03`, `G09` | `eps_c`, `eps_dash_paper_mm` | PASS | `test_suite.log` |
| `R045` | `tolerances.ts::deriveTolerances` | S10/S13 | `T15`, `G04`, `G09`, `Q05` | 7 tolleranze disaccoppiate | PASS | `test_suite.log` |
| `R046` | `geometry/exactCurve.ts`, `occtWorker.ts` | S07/S13 | `T19`, `G06`, `Q07` | `eps_a <= 0.06mm` | PASS | `test_suite.log` |
| `R047` | `relevance.ts`, `geometry/intervalCoverage.ts` | S08/S10 | `T07`, `G10` | `OUTLINE > TANGENT_FILLET` | PASS | `test_suite.log` |
| `R048` | `crossViewCheck.ts::validateCrossViewConsistency` | S15 | `T20`, `G18`, `G32`, `G33`, `Q09` | `<= 0.15mm` inter-vista | PASS | `test_suite.log` |
| `R049` | `geometry/sourceProvenance.ts`, `types.ts` | S02/S06 | `G03`, `Q02`, `Q03`, `Q10` | ID canonici A–F | PASS | `test_suite.log` |
| `R050` | `drafting.ts::resolveDraftingCollinearity`, `paperScene.ts` | S14 | `T13`, `G16` | nessun clipping da contorno | PASS | `test_suite.log` |

> **Nota G29–G31 (`NOT_RUN`):** le regole risultano verificate su tutte le fixture analitiche, sintetiche B-Rep multi-body/fori/raccordi/sfera/toro/flangia rotata (`G01–G28`, `Q01–Q24`) e sui modelli reali disponibili in `validation/dataset/` (`G32`: `componente valvola 2.STEP`; `G33`: `Componente valvola 1.STEP`; `G20`: `Piastra con fori ciechi+.STEP`). La verifica differenziale sui tre componenti PDF originali `Componente_1/2/3.step` (`G29–G31`) resta **`NOT_RUN`**.

---

## 4. Benchmark reali misurati (`validation/results/rev3/FINAL_BENCHMARKS.json`)

Misurati su Node `v22.23.5` (`linux-x64`) con `OcctBackend` (`replicad-opencascadejs@1.2.1`, 2 worker):
- **Cold start (5 processi separati avvio Node + init worker pool OCCT `READY`):** min `1689.34 ms`, **mediana `1736.78 ms`**, p95 `1872.64 ms`, max `1872.64 ms`.
- **`Cilindro+.STEP`** (20 iterazioni ciascuno):
  - Preview (`MESH`): mediana **`0.45 ms`**, p95 `1.36 ms`, max `51.55 ms`
  - HLR a freddo (`OCCT` 6 viste): mediana **`139.57 ms`**, p95 `231.96 ms`, max `295.74 ms`
  - Cambio stile / export tavola (`Diagnostico`/`Tecnico`): mediana **`2.44 ms`**, **`0` chiamate OCCT aggiuntive**, `validation_status: PASS`
- **`Scala+.STEP`** (20 iterazioni ciascuno):
  - Preview (`MESH`): mediana **`0.48 ms`**, p95 `0.60 ms`, max `11.52 ms`
  - HLR a freddo (`OCCT` 6 viste): mediana **`116.30 ms`**, p95 `170.91 ms`, max `173.19 ms`
  - Cambio stile / export tavola: mediana **`1.76 ms`**, **`0` chiamate OCCT aggiuntive**, `validation_status: PASS`
- **`Componente valvola 1.STEP`** (20 iterazioni ciascuno + sezione `A-A`):
  - Preview (`MESH`): mediana **`10.69 ms`**, p95 `15.85 ms`, max `613.06 ms`
  - HLR a freddo (`OCCT` 6 viste): mediana **`10,480.64 ms`**, p95 `11,504.43 ms`, max `11,637.98 ms`
  - Cambio stile / export tavola: mediana **`25.50 ms`**, **`0` chiamate OCCT aggiuntive**, `validation_status: PASS`
- **Memoria processo (`RSS`):** picco `1199.12 MB`, post-cleanup `667.02 MB`.

---

## 5. Manifest input (`validation/dataset/` SHA-256)

| File | SHA-256 |
|---|---|
| `Cilindro+.STEP` | `6b73659cf3fecc3c789bb9a4a1ba7ee79baa3d72874c022fd29ddcfdd2e2adc5` |
| `Cilindro.pdf` | `c50df107d53219b37e5a9e93234cf01f7a6833c85075f1b596a58886f242f098` |
| `Componente valvola 1.STEP` | `d7b050b41c1e1046a3be2a0923a760f3fa36a02c3c35cea55f071de1560cf6e4` |
| `Cubo+.STEP` | `81b1405711aa300b1bb74d1a72716f3d580513f567442bcd7d3e0f2cef052338` |
| `Cubo.pdf` | `9de9c059a2239beb9bbd0ada8d8cda136bea80a989ee9cc5e9a6fee664daae4c` |
| `Parallelepipedo+.STEP` | `e002f165588100d5a5e7652bfdce577b0ea8ae5b22ec86a6f8b9c14366477702` |
| `Parallelepipedo.pdf` | `a0c4ea2ad1b6ecd38974ed650d079bb21afbe0682960cbe6514759a05d026b14` |
| `Pezzo a L+.STEP` | `17539ff4effa0ce31b94c9edf08b980de63bbe576f1a32917e3188d0d2fea8b7` |
| `Pezzo a L.pdf` | `f39340b98fa31fec016bbdbdc0619da95bfab71627b9bbf56b2d668db316b431` |
| `Piastra con fori ciechi+.STEP` | `51271197b7008705787d3e086839e63801567f39dc857b92685e625e5919c019` |
| `Piastra con fori ciechi.pdf` | `83546b3045a138e3b83b7e09d277b31fb95cfc7d90a6cd223facd1a7e0b7095b` |
| `Proiezione componente valvola 1.jpg` | `93a6054134ab42b8cd0b394013e5642b32aa4ba32bc552374cb81f458a7005b7` |
| `Proiezione componente valvola 2.png` | `1a57b6b7dbe35804aca5743f026b68806a2f156671b927bfad1d9b145be750a0` |
| `Scala+.STEP` | `08681f9482872243c6c31d6b0f950d3dccba9c02788d9631e1bdbfac31ac7883` |
| `Scala.pdf` | `969864e79f28b1bc0b030f73bad34f71ec62a3a109361613743e7431b474c479` |
| `componente valvola 2.STEP` | `9ad45658fbcacb6ac8023e3fb632fcb6b518a519e21ffbbff9d871ac6d2868b9` |
| `pezzo con piano inclinato+.STEP` | `75846df73688f4e7dd5285e73923b2951204db66a234acc84b86138b1faf7d8b` |
| `pezzo con piano inclinato.pdf` | `151307ee0d87e0c360936505068435b80b8db8652cdabe7037ba3b6079e30ed5` |

---

## 6. Inventario file principali e artefatti generati

- **Root & Packaging:** `package.json`, `package-lock.json`, `server.ts`, `README.md`, `THIRD_PARTY_LICENSES.md`, `COMPLIANCE_REPORT.md`
- **Backend & Motore CAD (`server/cad/`):** `backend/projectionBackend.ts`, `backend/occtBackend.ts`, `backend/occtWorker.ts`, `backend/solidcoreBackend.ts`, `backend/meshBackend.ts`, `geometry/exactCurve.ts`, `geometry/intervalCoverage.ts`, `geometry/sourceProvenance.ts`, `geometry/topologyGraph.ts`, `geometry/silhouetteValidator.ts`, `drafting/paperScene.ts`, `drafting/stylePolicy.ts`, `facade.ts`, `session.ts`, `tolerances.ts`, `types.ts`, `brepAnalysis.ts`, `crossViewCheck.ts`, `drafting.ts`, `export.ts`, `frames.ts`, `orientationAdvisor.ts`, `projection.ts`, `relevance.ts`, `section.ts`, `sectionCap.ts`, `stepLoader.ts`, `smoke.ts`
- **Test (`server/cad/`):** `complianceRev3.test.ts`, `engine.test.ts`, `rules46.test.ts`, `relevance.test.ts`, `orientationAdvisor.test.ts`, `sectionCap.test.ts`, `testHelpers/stepSynth.ts`
- **Frontend (`client/src/`):** `api.ts`, `types.ts`, `App.tsx`, `components/FrontPreviewPanel.tsx`, `components/CadViewport.tsx`, `components/SheetPreview.tsx`
- **Evidenze & Artefatti (`validation/results/rev3/`):** `smoke.log`, `test_suite.log`, `complianceRev3.log`, `FINAL_BENCHMARKS.json`, `Cilindro+_sheet.svg`, `Cilindro+_sheet.pdf`, `Cilindro+_trace_ABCF.json`, `Valvola1_sheet.svg`, `Valvola1_sheet.pdf`, `Valvola1_trace_ABCF.json`
