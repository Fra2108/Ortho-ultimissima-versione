# CAPITOLATO ESECUTIVO — Motore di proiezioni ortogonali CAD
**Revisione 3.0 — consolidata | 3 dicembre 2026 | Destinatario: Google AI Studio / agente di sviluppo software**

Documento unico di istruzioni, audit del codice, riferimenti sorgente, requisiti, architettura, collaudo e consegna. Il registro completo delle 46 regole è incorporato nella Parte VII: non occorre allegare il precedente Markdown separatamente. La Parte IX contiene precisazioni vincolanti che prevalgono su formulazioni incompatibili delle Parti I–VIII. I riferimenti visivi sono file esterni, non immagini incorporate nel Markdown.

## PARTE I — Mandato vincolante per l'AI

Agisci come responsabile dell'implementazione e del collaudo di un motore CAD. Lavora sul progetto allegato `remix-ortholearn.zip`, non creare una semplice demo sostitutiva. Il risultato richiesto è l'applicazione completa, eseguibile, con il nuovo motore realmente collegato alle funzioni esistenti. Usa SolidCraft/SolidCore come riferimento primario per la proiezione geometrica, le tavole ideali come riferimento per la rappresentazione e le 46 regole come contratto funzionale. In caso di conflitto, privilegia la geometria corretta e le regole esplicite del committente. Non copiare le convenzioni grafiche di SolidCraft automaticamente.

**Priorità:** P0 = correttezza e assenza di perdita geometrica; P1 = completezza delle funzioni e qualità di disegno; P2 = ottimizzazione e rifinitura. Tutte sono richieste per la consegna completa, non facoltative. Non dichiarare una garanzia di infallibilità per qualsiasi STEP: gestisci input non supportati, errori numerici e casi ambigui con diagnostica verificabile. Nessun fallback silenzioso, nessun falso positivo di validazione.

### 1. Input da allegare e download del codice

1. Il presente capitolato, lo ZIP della propria app, i PDF ideali e i cinque modelli STEP corrispondenti (se non già nello ZIP). Allegare le schermate aggiornate e, facoltativamente, il vecchio report PDF illustrato. I tre PDF `Componente_1_proiezioni.pdf`, `Componente_2_proiezioni.pdf`, `Componente_3_proiezioni.pdf` e le due tavole ideali in immagine sono i riferimenti di accettazione.
2. **SolidCraft completo, revisione fissata:** [Download ZIP](https://github.com/tangency-labs/solidcraft/archive/d28911c8bb97f4be8190043606174f5a87ee0f4b.zip). [Pagina della revisione](https://github.com/tangency-labs/solidcraft/tree/d28911c8bb97f4be8190043606174f5a87ee0f4b). [Repository](https://github.com/tangency-labs/solidcraft). Il link ZIP usa il formato standard degli archivi GitHub; non è stato scaricato per intero in questo audit. Usare il commit fissato, non aggiornare al ramo main durante il lavoro senza registrare la variazione.
3. Il kernel SolidCore è incluso nel sottoalbero `solidcore/` dell'archivio SolidCraft. [Sorgenti SolidCore alla revisione fissata](https://github.com/tangency-labs/solidcraft/tree/d28911c8bb97f4be8190043606174f5a87ee0f4b/solidcore). [Repository SolidCore autonoma](https://github.com/tangency-labs/solidcore), [ZIP ramo main](https://github.com/tangency-labs/solidcore/archive/refs/heads/main.zip) (opzionale, non necessariamente identico al sottoalbero fissato). Preferire il sottoalbero della revisione SolidCraft indicata.
4. Se l'archivio SolidCraft è troppo grande per AI Studio, estrarre in locale i percorsi indicati nella Parte II. Per compilare il kernel includere l'intero workspace `solidcore/`, i manifest, la lockfile se presente, le licenze e le dipendenze necessarie, non soltanto alcuni file HLR isolati. Per lo studio della parte applicativa allegare i moduli Rust indicati e i loro test. Non presumere che AI Studio possa acquisire un repository da un link o compilare Rust/C++ senza verificare l'ambiente; se manca questa possibilità, produrre il codice reale e una procedura riproducibile, segnalando la verifica non eseguita.

### 2. Requisiti non negoziabili

- Preservare UI, selezione orientamento, box, import STEP, preview, sei viste, sezioni già supportate, quote, export e configurazioni esistenti. Non introdurre nuove funzioni escluse R012, R014, R015, R029. Il renderer del box deve consumare lo stesso risultato vettoriale senza cambiare la telecamera o il funzionamento 3D.
- Eseguire import STEP reale e calcolo HLR reale per qualsiasi modello supportato; vietati riconoscimenti per nome/hash di un campione finalizzati a restituire una tavola preconfezionata, SVG statici, dati mock, test che validano dati sostitutivi, risultati salvati dal riferimento al posto del calcolo. L'hash è lecito per cache di risultati realmente calcolati e per le fixture di test.
- Fare una baseline con inventario del codice, commit/copia originale, hash degli input, test e tavole prima/dopo. Non alterare gli STEP o le tavole ideali. Tenere reversibile la migrazione.
- Conservare la B-Rep, separare tessellazione e proiezione tecnica, mantenere provenienza topologica, geometria e intervalli. Nessuna eliminazione geometrica sulla base di estetica, zoom, dimensione in pixel, punteggi di rilevanza o lunghezza isolata.
- Restituire sorgente completo, build riproducibile, configurazione delle dipendenze, test, log e versione avviabile. Non fermarsi al piano, al pseudocodice o alla matrice di conformità. I frammenti di seguito sono contratti proposti, non implementazioni già esistenti.
- Rispettare licenze: README SolidCraft indica MIT OR Apache-2.0 per il progetto, mentre `solidcore/Cargo.toml` indica Apache-2.0 per il workspace SolidCore. Verificare licenza di ciascun modulo/dipendenza (anche `solidcraft-smlib`, eventuali componenti esterni); conservare copyright, NOTICE, licenze e indicare modifiche come richiesto. Non incorporare nome, logo, artwork o asset con licenza separata senza autorizzazione. Non rimuovere attribuzioni. Non serve importare tutta la GUI SolidCraft.

## PARTE II — Sorgenti SolidCraft da studiare e riutilizzare

Revisione verificata: `d28911c8bb97f4be8190043606174f5a87ee0f4b`. I collegamenti sottostanti puntano al codice pubblico della revisione esaminata; la numerazione può cambiare in altre versioni. Il progetto usa Rust, con kernel SolidCore. Non confondere il motore SolidCore con OpenCASCADE: sono alternative differenti. Il sottosistema esatto è ibrido: alcune superfici non sono trattate, alcune curve sono campionate con accuratezza registrata, la copertura è verificata anche mediante campionamento. Non attribuirgli perfezione universale.

### 3. Mappa dei riferimenti sorgente (ordine di lettura)

| ID | File/collegamento fissato | Simboli o parti | Comportamento da trasferire |
|---|---|---|---|
| S01 | [docs/drawing-hlr.md](https://github.com/tangency-labs/solidcraft/blob/d28911c8bb97f4be8190043606174f5a87ee0f4b/docs/drawing-hlr.md) | Preparazione, visibilità, accuratezza, limiti, fixture | Contratto HLR e diagnostica; confrontare doc con codice corrente |
| S02 | [solidcore-record/src/brep.rs](https://github.com/tangency-labs/solidcraft/blob/d28911c8bb97f4be8190043606174f5a87ee0f4b/solidcore/crates/solidcore-record/src/brep.rs#L83-L370) | Brep, Face, Loop, Edge, Curve, Surface | Conservare curve/superfici, orientamenti, domini, topologia, unità |
| S03 | [solidcore-step/src/lib.rs](https://github.com/tangency-labs/solidcraft/blob/d28911c8bb97f4be8190043606174f5a87ee0f4b/solidcore/crates/solidcore-step/src/lib.rs), [crate completo](https://github.com/tangency-labs/solidcraft/tree/d28911c8bb97f4be8190043606174f5a87ee0f4b/solidcore/crates/solidcore-step) | p21, read, topology, units, assembly | STEP → record B-Rep, inclusi placement e conversione unità |
| S04 | [step_in/mod.rs](https://github.com/tangency-labs/solidcraft/blob/d28911c8bb97f4be8190043606174f5a87ee0f4b/crates/kernel/src/step_in/mod.rs), [step_in/records.rs](https://github.com/tangency-labs/solidcraft/blob/d28911c8bb97f4be8190043606174f5a87ee0f4b/crates/kernel/src/step_in/records.rs) | step_import_shared, records_import, RecordBody | Gestione corpi, record, validazione, avvisi import |
| S05 | [solidcore-ops/src/hlr.rs](https://github.com/tangency-labs/solidcraft/blob/d28911c8bb97f4be8190043606174f5a87ee0f4b/solidcore/crates/solidcore-ops/src/hlr.rs#L243-L395) | kernel_body, prepare, prepare_cancellable, hidden_lines | Adattatore record → kernel HLR, non duplicare il kernel |
| S06 | [solidcore-kernel/src/hlr.rs](https://github.com/tangency-labs/solidcraft/blob/d28911c8bb97f4be8190043606174f5a87ee0f4b/solidcore/crates/solidcore-kernel/src/hlr.rs) | prepare 328+, View 82+, CurveAccuracy 616+, Options 677+, Piece/Source 745+, hidden_lines 1105+, classify_track 1788+ | Preparare una volta, classificare per intervalli, preservare accuratezza e provenienza |
| S07 | [hlr/body.rs](https://github.com/tangency-labs/solidcraft/blob/d28911c8bb97f4be8190043606174f5a87ee0f4b/solidcore/crates/solidcore-kernel/src/hlr/body.rs), [hlr/curve.rs](https://github.com/tangency-labs/solidcraft/blob/d28911c8bb97f4be8190043606174f5a87ee0f4b/solidcore/crates/solidcore-kernel/src/hlr/curve.rs) | rappresentazione interna ed evaluatori | Mantenere curve originarie e intervalli, non fit da mesh |
| S08 | [hlr/silhouette.rs](https://github.com/tangency-labs/solidcraft/blob/d28911c8bb97f4be8190043606174f5a87ee0f4b/solidcore/crates/solidcore-kernel/src/hlr/silhouette.rs#L175-L426) | silhouettes, inside_ranges | Contorni da superfici, trimming al dominio effettivo |
| S09 | [hlr/surface.rs](https://github.com/tangency-labs/solidcraft/blob/d28911c8bb97f4be8190043606174f5a87ee0f4b/solidcore/crates/solidcore-kernel/src/hlr/surface.rs), [hlr/trim.rs](https://github.com/tangency-labs/solidcraft/blob/d28911c8bb97f4be8190043606174f5a87ee0f4b/solidcore/crates/solidcore-kernel/src/hlr/trim.rs), [hlr/spline.rs](https://github.com/tangency-labs/solidcraft/blob/d28911c8bb97f4be8190043606174f5a87ee0f4b/solidcore/crates/solidcore-kernel/src/hlr/spline.rs) | ray/ray_as 518/543, quadratic 598, torus_roots 621; trim e spline | Occlusione effettiva contro superfici limitate; trattamento conico/torico e limiti freeform |
| S10 | [hlr.rs: crossing, coverage](https://github.com/tangency-labs/solidcraft/blob/d28911c8bb97f4be8190043606174f5a87ee0f4b/solidcore/crates/solidcore-kernel/src/hlr.rs#L1325-L1386), [classify_track](https://github.com/tangency-labs/solidcraft/blob/d28911c8bb97f4be8190043606174f5a87ee0f4b/solidcore/crates/solidcore-kernel/src/hlr.rs#L1788-L1848) | crossings, shadow_cuts, classify_track, cover | Suddividere prima di classificare, rimuovere solo coperture reali, conservare brevi intervalli |
| S11 | [kernel/src/hlr.rs](https://github.com/tangency-labs/solidcraft/blob/d28911c8bb97f4be8190043606174f5a87ee0f4b/crates/kernel/src/hlr.rs) | adattatore e accuratezza sul foglio | API tra kernel e applicazione |
| S12 | [drawing_view_exact.rs](https://github.com/tangency-labs/solidcraft/blob/d28911c8bb97f4be8190043606174f5a87ee0f4b/crates/engine/src/drawing_view_exact.rs) | PreparedBodies, options 114+, lines 122+, draw 237+, shown_as 386+, prepare_body 537+ | Cache multi-vista; exact-first; fallback motivato; visibilità incerta conservativa |
| S13 | [drawing_view_lines.rs](https://github.com/tangency-labs/solidcraft/blob/d28911c8bb97f4be8190043606174f5a87ee0f4b/crates/engine/src/drawing_view_lines.rs#L134-L231), [stili](https://github.com/tangency-labs/solidcraft/blob/d28911c8bb97f4be8190043606174f5a87ee0f4b/crates/engine/src/drawing_view_lines.rs#L350-L435) | lines_with, meshed, paper_lines, chain_dashes_mm, centred | Separazione esatto/mesh, unità carta, singola scena di linee |
| S14 | [drawing_scene_marks.rs](https://github.com/tangency-labs/solidcraft/blob/d28911c8bb97f4be8190043606174f5a87ee0f4b/crates/engine/src/drawing_scene_marks.rs#L216-L250), [auto_marks.rs](https://github.com/tangency-labs/solidcraft/blob/d28911c8bb97f4be8190043606174f5a87ee0f4b/crates/doc/src/drawing/auto_marks.rs#L235-L366) | scan, circular_edges, group_candidates | Raggruppare circonferenze da archi, profondità e facce, non solo coincidenza 2D |
| S15 | [geom/src/drawing_view.rs](https://github.com/tangency-labs/solidcraft/blob/d28911c8bb97f4be8190043606174f5a87ee0f4b/crates/geom/src/drawing_view.rs) | NamedView::basis, basis_looking, projected_basis, ViewFrame, Scale | Terna ortonormale, primo/terzo diedro, scala e allineamenti |
| S16 | [drawing_view.rs](https://github.com/tangency-labs/solidcraft/blob/d28911c8bb97f4be8190043606174f5a87ee0f4b/crates/engine/src/drawing_view.rs), [drawing_view_hatch.rs](https://github.com/tangency-labs/solidcraft/blob/d28911c8bb97f4be8190043606174f5a87ee0f4b/crates/engine/src/drawing_view_hatch.rs) | cut, hatches, faces_on, face_region | Sezione reale, facce di taglio, anelli esterni e fori, tratteggio |
| S17 | [HLR tests](https://github.com/tangency-labs/solidcraft/blob/d28911c8bb97f4be8190043606174f5a87ee0f4b/solidcore/crates/solidcore-kernel/src/hlr/tests.rs), [adapter tests](https://github.com/tangency-labs/solidcraft/blob/d28911c8bb97f4be8190043606174f5a87ee0f4b/crates/engine/src/drawing_view_exact.rs#L876-L1013), [kernel tests](https://github.com/tangency-labs/solidcraft/blob/d28911c8bb97f4be8190043606174f5a87ee0f4b/crates/kernel/tests/hidden_lines.rs) | cilindri, occlusioni, archi consecutivi, archi opposti, torus, casi degeneri | Adattare i test al backend scelto, con dati geometrici attesi indipendenti |
| S18 | [Cargo.toml SolidCraft](https://github.com/tangency-labs/solidcraft/blob/d28911c8bb97f4be8190043606174f5a87ee0f4b/Cargo.toml), [Cargo.toml SolidCore](https://github.com/tangency-labs/solidcraft/blob/d28911c8bb97f4be8190043606174f5a87ee0f4b/solidcore/Cargo.toml), [README/licenza](https://github.com/tangency-labs/solidcraft/blob/d28911c8bb97f4be8190043606174f5a87ee0f4b/README.md#L290-L312) | workspace, dipendenze, versioni, licenze | Compilazione e distribuzione riproducibili |

### 4. Algoritmo di riferimento, da implementare realmente

1. Importare geometria STEP e placements; validare record e conservare modello B-Rep. Creare mesh solo come rappresentazione derivata. Conservare precisioni/tolleranze del file e unità in mm. Identificare facce e spigoli con ID persistenti nel modello.
2. Preparare corpi e domini di trim una sola volta per modello/configurazione. Riconoscere superfici analitiche e transizioni; distinguere stesso supporto geometrico da supporti solamente simili. Non equiparare due facce tangenti a una cucitura.
3. Per ogni vista proiettare curve sorgenti e silhouette delle facce. Su superfici parametriche la condizione è `(Su × Sv) · d = 0`; applicare limiti della faccia e verifica di occlusione. Conservare orientazione e intervalli.
4. Trovare incroci e contatti nel piano, raffinare sui supporti geometrici, suddividere le curve ai parametri corrispondenti. Classificare porzioni per intersezioni del raggio verso osservatore con facce limitate. Un raggio che attraversa un foro non deve essere bloccato dalla superficie di supporto infinita. Non classificare come nascosto un tratto solo perché dietro una faccia in profondità.
5. Consolidare le porzioni coincidenti, privilegiando quelle visibili, ma registrare chi copre quale intervallo. Il semplice incrocio in un punto non è coincidenza. Conservare porzioni non coperte e continuità.
6. Restituire curve analitiche dove possibile, approssimazioni con accuratezza esplicita altrimenti; separare dati modello e carta. Generare gli ausiliari solo a valle e in modo indipendente da HLR fisico.

Limiti da rispettare: nel percorso applicativo SolidCraft `options()` imposta `freeform:false` e `prepare_body()` ripiega sulla mesh per facce freeform o trim non supportati. Le porzioni incerte sono contate e in certi casi visualizzate come visibili (`shown_as`); non sono prova di esattezza. Le categorie fallback comprendono MeshBody, Unsupported, Unread, InFront e Refused. La copertura usa anche campionamento: in `hlr.rs` intorno a L1358 la distanza di campionamento è limitata tra 0,005 e 0,5 mm. Non copiarla come garanzia matematica di assenza di piccole lacune. Registrare limiti reali del backend e preferire verifiche adattive con bound di errore. SolidCraft prepara e condivide i corpi tra viste; usa parallelismo e budget con cancellazione. Riprodurre il principio, senza promettere i suoi benchmark su hardware diverso.

## PARTE III — Audit della propria app e interventi puntuali

### 5. Stato verificato dello ZIP

`package.json` v5.0.0: TypeScript, React, Three.js, Express, Vite, `occt-import-js`. Avvio sviluppo `tsx server.ts`, build `vite build`, start `node server.ts`, lint `tsc --noEmit`. Nessuna lockfile radice rilevata nello ZIP. Controllare compatibilità runtime Node/TypeScript (non presumere che `node server.ts` funzioni su ogni Node). `server.ts` espone job API v2 (import, preview, project, section, result/export/box/sheet). `executeCadJob()` in `server/cad/facade.ts` gestisce tutte le operazioni. `ModelSession` memorizza una RawMesh, MeshTopology e cache per categoria. `parseStepBuffer()` in `stepLoader.ts` restituisce mesh, associazioni alle facce, cilindri/coni riconosciuti e deflessione. Il percorso definitivo passa a `projectMeshView()` con etichetta `exact` (facade L281–302); sezioni L309–326 e `section.ts` utilizzano il taglio mesh. `EXACT_PATH_AUDIT.md`, `ARCHITECTURAL_DECISION_REPORT.md`, `ARCHITECTURE.md` descrivono anche un'architettura storica Python/OCCT; non ci sono file .py nello ZIP ispezionato. Non dichiarare il vecchio HLR attivo senza ripristinarlo ed eseguirlo.

Le righe seguenti si riferiscono allo ZIP ispezionato, non a una versione futura. Verificare sempre il simbolo e tutte le sue chiamate. Le criticità di codice sono osservate staticamente; l'attribuzione di un difetto visivo specifico a un singolo filtro richiede tracing. In precedenza sono stati riferiti quattro test mirati (arco disgiunto, diagnostico di gap, pattern con diametri misti, assi vicini): rieseguirli e acquisire log prima di considerarli confermati nella build finale.

### 6. Matrice operativa delle modifiche (obbligatorie)

| ID/priorità | Percorso e simbolo nel proprio codice | Difetto o limite | Modifica richiesta e riferimento SolidCraft |
|---|---|---|---|
| M01 P0 | `server/cad/stepLoader.ts` L550–643 `parseStepBuffer`; L204+ `extractCylinderFeatures`; L390+ coni | B-Rep non disponibile come geometria utilizzabile; fit da triangoli | Nuovo loader B-Rep e metadata analitici; mantenere mesh derivata. S02–S05 |
| M02 P0 | `server/cad/facade.ts` L184–208, 260–302, 309–350 | definitivo e sezione mesh; note dichiarano exact | Iniettare backend reale; routing esplicito, cache versionata, fallback motivato; sezioni dal kernel. S11–S13 |
| M03 P0 | `server/cad/session.ts` L4–48 | cache centrata su RawMesh; builder sync | Cache asincrona con promise in-flight, handle B-Rep, preparazione e invalidazione, limiti RAM, rilascio, concorrenza. S12 |
| M04 P0 | `projection.ts` L569–789 `classifyEdgeSmoothness`, `extractCandidateEdges` | contorni interpolati da normali mesh, raggruppamenti F1/seam | HLR sulla geometria esatta; classificazione topologica e semantica distinta; mesh solo fallback. S06–S09 |
| M05 P0 | `projection.ts` L410–535 `clipEdgeAnalytical` (L435–440) | effTol fino a 1,8 mm per gruppo liscio e 0,35 altrimenti | Eliminare margini indiscriminati nel definitivo; source-face identity, trim, tolleranza kernel, incertezza. R025/R041/R045. S09–S10 |
| M06 P0 | `projection.ts` L2485–2531 `projectMeshView` | fonde intervalli nascosti separati da 0,35 mm; minimi di emissione 0,04/0,08 mm | Preservare visibilità locale e piccoli tratti; filtrare soltanto con evidenza di artefatto e protezione topologica. S10 |
| M07 P0 | `projection.ts` L1631–1814 `resolveCurvedPrimitives`, L1982+ `resolveCurves` | soglie minime (ad es. 0,20/0,35 mm in L1703/1773) e merge possono perdere geometria | Conservare curve e domini analitici; intervalli modulari, overlap esatto/tollerato, dedup parziale; rimuovere i cut-off assoluti dal percorso definitivo. S06/S10/S17 |
| M08 P0 | `relevance.ts` L826–901 `interpretViewCurves` | stessa coppia centro/raggio interpretata come duplicato anche per archi disgiunti | Intersezione di intervalli su supporto effettivamente coincidente; non cancellare arco intero; conservare provenienza. S10/S17 |
| M09 P0 | `relevance.ts` L647+, L774–941 `interpretViewCurves` | soglie di lunghezza, regime, punteggi e soppressioni | Rifattorizzare in policy non distruttiva; proteggere silhouette/aperture/spigoli reali; tenere sempre raw. S12/S13 |
| M10 P0 | `relevance.ts` L332–417 `computeOuterPerimeterFlags` | raggi 2D su curve già presenti, non ricostruiscono contorno perso | Impronta geometrica indipendente dal set filtrato; boundary esterna e interna; usare HLR e validatore. S08/S10 |
| M11 P0 | `relevance.ts` L1300–1350 `validateProjectedFootprintAndOpenings` | gap non collegati >1,5 mm non contribuiscono a residualGapCount; esito può essere OK | Validare grafo e contorni attesi, distinguendo aperti legittimi; gap su loop atteso oltre la tolleranza giustificata = FAIL. Non sostituire semplicemente con unmatchedCount==0. S17 |
| M12 P0 | `relevance.ts` L138+ `healMicroGaps`; `projection.ts` L1283 `stitchOpenChains`, L1401 `chainPolylines` | concatenazione può collegare punti senza curva sorgente; perdita tra classi | Grafo topologico separato da stile; unire solo intervalli e adiacenze verificate; recuperare curva dalla sorgente, mai inventare segmenti. S06/S17 |
| M13 P0 | `projection.ts` L2681–2728 `lookupPrecomputedExactViews` | percorsi specifici valve1/valve2 e hash; funzione non chiamata nel percorso facade osservato | Isolare esplicitamente in test/fixture, eliminare dal runtime produttivo e vietare import da moduli produzione. S17 |
| M14 P0 | `types.ts` L59–96, L154+ | spline senza dati matematici; visibilità binaria; parametricRange opzionale | Estendere contratto, separare accuratezza/visibilità/semantica/coverage; compatibilità API e UI. S02/S06/S13 |
| M15 P1 | `brepAnalysis.ts`, `stepLoader.ts`, `orientationAdvisor.ts` | feature ricavate da mesh/fit | Alimentare con facce/curve/loop del kernel; confidence e source IDs; riconoscere cilindri interrotti/lamature/coni. S14 |
| M16 P1 | `drafting.ts` L85+ `projectedDistinctAxialPositions` | cTol minimo 0,35 mm; coincidenze solo proiettate possono fondere assi | Raggruppare 3D; mantenere identità distinta da coincidenza grafica; usare precisione coerente. S14 esteso R037 |
| M17 P1 | `drafting.ts` L321+ `recognizeSupportedPatterns` L370/393 | filtro rapporto raggi 1,85 | Diametri misti ammessi; usare contesto funzionale e supporti, non un rapporto come veto. S14 + R002/R005 |
| M18 P1 | stesso L420–455 | riconoscimento quadrangolare dipendente da H/V della vista | Riconoscere direzioni locali indipendenti da rotazione; classificare pattern prima del rendering. S15 + R019 |
| M19 P1 | stesso L382/507; `relevance.ts` L1285 | dedup PCD con soglie 0,35 o fino a 2,5/3,5 mm | Coincidenza verificata geometricamente e membership, conservare pattern concentrici vicini distinti. R024/R045 |
| M20 P1 | `drafting.ts` L576–790 `resolveDraftingCollinearity` (L656); `projection.ts` L2099+ `dedupeCollinearDraftLines` (L2172) | fusione di rette distanti fino a 0,35 mm con gap assiale fino a 1,2 mm | Test di collinearità e intervalli coerente; gap solo per relazione funzionale; eliminare duplicazione di pipeline. R008/R037 |
| M21 P1 | `drafting.ts` L898+ `buildAdaptiveDrafting` (L960,1070,1234); `relevance.ts` L1120+ `filterDraftingByRetainedCurves` (L1195,1257) | croci dedup per distanza 2,2 mm, filtri postumi possono cancellare assi pertinenti | Pianificatore assi globale per feature, copertura centri e riferimenti alternativi, non dedup spaziale grossolano. R001–R009/R020–R022/R028/R039 |
| M22 P1 | `tolerances.ts` L27–46; tutte le soglie hardcoded sopra | eps nominali ignorate da filtri; mix mm modello/carta | Registro tolleranze unico per fase e backend, documentare dimensioni, usare bound e verifiche multiscala. S10/S13 |
| M23 P1 | `frames.ts` L61–187, `orientationAdvisor.ts`, `crossViewCheck.ts` | orientamento diverso dai PDF; controlli insufficienti per geometria mancante | Terna coerente, default STEP/utente secondo impostazioni esistenti, exact bounds, confronto su viste equivalenti; check indipendente. S15 |
| M24 P1 | `section.ts` L55, L370, L520–735; `sectionCap.ts` | taglio mesh e loop ricostruiti, etichetta exact | Taglio B-Rep e facce sezionate, cavità e regioni, hatch da regioni; mesh solo fallback dichiarato. S16 |
| M25 P1 | `export.ts` L113+ `computeAdaptiveDash`, L348+ `strokeStyle`, L431+ `makeSheet`, L1504+ SVG, L1721+ PDF | potenziali divergenze, interpolazione spline da punti | Scena vettoriale unica, pattern in mm carta, archi esatti quando formato consente, approssimazioni controllate. S13/S15 |
| M26 P1 | `client/src/components/CadViewport.tsx`, `FrontPreviewPanel.tsx`, `SheetPreview.tsx` | dash semplice in Three.js vs stile export; possibili differenze fra renderer | Consumare geometria e style policy comuni; non cambiare telecamera/box. S13 |
| M27 P0 | `rules46.test.ts`, `engine.test.ts`, `relevance.test.ts`, `crossViewCheck.ts` | test e diagnostica esistenti insufficienti a dimostrare conformità | Fixture analitiche e differenziali, input non noti, golden vettoriali, test API e browser, gate di rilascio. S17 |
| M28 P2 | `server.ts`, `package.json`, nuovo backend worker, session/cache | gestione job e build da verificare; calcolo sync blocca event loop | Worker/servizio persistente, pool limitato, abort, timeout e limiti, lockfile, health e packaging riproducibile. S12/S18 |

### 7. Specifiche dei difetti P0 e correzioni obbligatorie

**Archi e copertura.** Un supporto circolare è definito da centro e raggio, ma un arco è anche definito dal dominio. Normalizzare gli intervalli su [0,2π), trattare attraversamento dello zero e cerchio completo separatamente, conservare verso e origine. Calcolare sovrapposizione solo quando supporti coincidono entro tolleranza geometrica. Per A e B sullo stesso supporto, se l'intersezione degli intervalli è vuota, conservare A e B; se è parziale, suddividere ai confini e assegnare la priorità solo all'intersezione. Verificare anche ellissi/coniche, segmenti collineari e spline (non basta bounding box). Non considerare archi opposti consecutivi solo perché in contatto. Ricomporre quattro quarti di circonferenza realmente consecutivi e con orientamento coerente in un cerchio; non arrotondare un arco con una lacuna reale a 360°. Riprodurre i test S17 e aggiungere archi disgiunti, overlap parziale, stesso centro con raggi distinti e arco visibile/nascosto. L'esito sul trilobato deve conservare il foro Ø50 intero nelle viste assiali se la B-Rep conferma visibilità completa.

**Contorno apparente.** Calcolare il limite dell'impronta del solido, ∂π(S), separatamente dalla lista di curve che il renderer visualizza. Per B-Rep usare contorni HLR e un controllo geometrico indipendente, ad esempio unione/occupazione proiettata con tolleranza documentata, con raffinamento per regioni dubbie. In fallback mesh usare unione di triangoli proiettati soltanto come controllo approssimato. Non riempire aperture con convex hull e non dichiarare esatto un raster. Il contorno dell'impronta comprende le aperture passanti effettive; distinguere anche contorni interni reali che non sono boundary dell'impronta (ad es. fondo di cavità cieca). Un contorno mancante va recuperato dal kernel oppure segnalato FAIL, non aggiunto arbitrariamente. Se la curva tangente delimita l'impronta, deve essere marcata silhouette e disegnata come contorno pieno; la continuità F1 non autorizza la sua soppressione.

**Validazione topologica.** Costruire grafo di estremi/curve, suddivisione a incroci effettivi e adiacenza sorgente. Un endpoint può terminare sull'interno di un'altra curva; non contare come gap. Aspettativa di loop chiuso derivata da topologia B-Rep o impronta, non da numero di endpoint. Per ogni loop atteso misurare copertura, gap massimo e totale, archi mancanti e source IDs. Un tratto legittimamente aperto o parzialmente occluso è ammesso; un loop richiesto aperto per 0,1 o 20 mm è un errore, se oltre il bound applicabile. Segnalare DA_VERIFICARE quando la natura del loop non può essere stabilita. Correggere direttamente il bug del residualGapCount in relevance.ts L1300–1350, non introdurre una chiusura fittizia.

**Silhouette/visibilità.** Per ciascuna curva candidato creare track con dominio, identificativi di facce e spigolo e bounds. Usare intersezioni del raggio P+t*d (t>0 verso l'osservatore) con superfici effettivamente limitate. Ignorare l'autointersezione a t≈0 in base all'identità/adiacenza e al bound locale, non 1,8 mm universali. Dove la visibilità cambia, raffinare il parametro di transizione con controllo numerico; preservare intervalli visibili brevi. Calcolare viste opposte indipendentemente. Mantenere UNCERTAIN distinto da VISIBLE/HIDDEN. La resa conservativa di un'incertezza non è certificazione: renderla ispezionabile e impedire PASS se incide su una verifica P0.

**Filtraggio.** Separare pipeline di geometria raw, normalizzazione non distruttiva, selezione per display. `interpretViewCurves` non deve cancellare spigoli veri. Per ogni esclusione conservare ID, regola, motivo, intervallo, chi la copre. Classi distinte: OUTLINE, SHARP, FILLET_BOUNDARY/SMOOTH_TRANSITION, PARAMETRIC_SEAM, SECTION_CUT; visibilità come campo indipendente, non categoria HIDDEN_EDGE sostitutiva della natura geometrica. Se una giunzione coincide con silhouette, questa prevale. I bordi di tessellazione e le cuciture senza valore descrittivo possono essere omessi se verificati; non eliminare genericamente le transizioni tangenti. Una curva corta può essere spigolo reale. Per l'export, evitare stroke degeneri (es. zero lunghezza), non applicare una soglia in mm modello che taglia i dettagli. Il minimo grafico di S13 è riferito a un intero stroke sul foglio, non un filtro di singoli elementi B-Rep.

## PARTE IV — Architettura, integrazione e contratti implementativi

### 8. Scelta del backend e prova di fattibilità (gate F1)

**A — SolidCore come prima scelta da verificare.** Non riscrivere il motore Rust in TypeScript. Creare un piccolo servizio/worker Rust compilato, oppure modulo WASM se la piattaforma di distribuzione lo supporta, basato sul workspace SolidCore della revisione fissata. Usare il lettore STEP e `solidcore_record::brep::Brep` (S02–S05); determinare l'entry point reale di importazione dei solidi, i trim/pcurve necessari e le dipendenze tramite i manifest. Verificare che ogni corpo abbia un record B-Rep valido, placement e unità corretti. Chiamare `prepare` e `hidden_lines` mediante l'adattatore `solidcore_ops::hlr`, convertendo i risultati in DTO neutrali. Per le superfici non supportate, registrare il limite e verificare il percorso alternativo. Evitare di importare l'intera applicazione SolidCraft, la sua interfaccia e moduli non necessari. Non estrarre il solo `hlr.rs` ignorando le sue dipendenze.

**B — OpenCASCADE HLR geometrico se A non supera i gate, o come riferimento indipendente.** Usare un binding reale OCP/pythonocc, C++ o WASM con le classi HLR e STEP disponibili; non `occt-import-js` da solo, che restituisce mesh. Importare con STEPControl_Reader (o XCAF per assembly/placement quando necessario), verificare trasferimento e shape, conservare TopoDS_Shape, usare `HLRBRep_Algo`, `HLRAlgo_Projector` e `HLRBRep_HLRToShape`. Verificare sui binding installati firme e orientamento del proiettore. Recuperare categorie di spigoli visibili/nascosti, silhouette e transizioni (famiglie VCompound/HCompound, OutLine, Rg1/RgN se disponibili e pertinenti); non sovrapporre indiscriminatamente i compound. Estrarre curve, parametri e trasformazioni mediante strumenti BRepAdaptor/Geom; gestire edge degeneri, pcurve e curve senza rappresentazione 3D utilizzabile secondo il kernel. Conservare provenienza: se l'API HLR non restituisce direttamente gli ID, costruire una mappatura verificata o dichiarare provenienza non risolta, mai inventarla. Non confondere `HLRBRep_PolyAlgo` con il percorso esatto. Validare sezioni su B-Rep e tolleranze del file. Verificare licenza delle dipendenze OCCT effettivamente distribuite.

**C — Mesh esistente:** percorso di preview o fallback esplicito, non criterio di qualità definitivo. Correggere anche i bug P0–P1 che rimangono in questo percorso. La modalità `raw` espone dati geometrici non filtrati; `intelligent` modifica classi e presentazione soltanto secondo regole. Non permettere a un postprocessore condiviso di distruggere curve di provenienza esatta.

**Procedura di selezione:** (i) compilare il candidato con dipendenze bloccate; (ii) importare un cilindro, una piastra forata, una geometria raccordata e il trilobato originale; (iii) produrre JSON vettoriale di una vista, con supporti, parametri, visibilità, provenienza e diagnostica; (iv) confrontare con geometria attesa e backend indipendente; (v) ripetere sei viste e misurare tempi/RAM; (vi) provare il pacchetto di distribuzione effettivo. Il backend è accettabile se funziona realmente nell'ambiente previsto, non se esiste soltanto come file Rust o Python non richiamato. Scegliere A o B con motivazione e misure. Non obbligare due kernel in produzione se uno soddisfa il contratto. Se la piattaforma AI Studio non offre runtime nativo/WASM necessario, mantenere il frontend compatibile con un servizio geometrico separato e fornire build e deploy documentati; non simulare le risposte del servizio.

### 9. Struttura dei moduli proposta

```text
server/cad/
  backend/                    # un solo contratto per i backend
    projectionBackend.ts
    solidcoreBackend.ts       # adapter al worker, se selezionato
    occtBackend.ts            # alternativo, se selezionato
    meshBackend.ts            # migrazione del percorso attuale
  geometry/
    exactCurve.ts             # tipi e valutazione delle curve 2D
    sourceProvenance.ts       # identità di origine e trace delle trasformazioni
    topologyGraph.ts          # connessioni, loop, aperture
    intervalCoverage.ts       # copertura parziale, overlap, precedenze
    silhouetteValidator.ts    # verifica indipendente
  drafting/
    featureRecognition.ts
    axialGroups.ts
    patternRecognition.ts
    axisPlanner.ts
    stylePolicy.ts
    paperScene.ts
  validation/
    geometricRegression.ts
    differentialHLR.ts
    referenceComparison.ts
  facade.ts                   # orchestratore, non motore geometrico
  session.ts                  # caching, handle e invalidazione
  frames.ts                   # riferimento e proiezioni canoniche
  projection.ts               # percorso mesh mantenuto/rifattorizzato
  section.ts                  # adapter sezione + fallback esistente
  export.ts                   # serializzazione della scena comune
```

I nomi sopra sono proposte, non file già presenti. Riutilizzare le responsabilità esistenti senza duplicazioni. Prima di spostare un modulo mantenere i suoi import pubblici e test; evitare un refactor cosmetico che cambi tutto insieme.

### 10. Contratti di interfaccia (schema illustrativo TypeScript)

```typescript
type Vec2 = [number, number];
type Vec3 = [number, number, number];
type Interval = [number, number];
type BackendKind = 'SOLIDCORE' | 'OCCT' | 'MESH';
type Visibility = 'VISIBLE' | 'HIDDEN' | 'UNCERTAIN';
type Semantic = 'OUTLINE' | 'SHARP' | 'FILLET_BOUNDARY' |
  'SMOOTH_TRANSITION' | 'PARAMETRIC_SEAM' | 'SECTION_CUT' | 'MESH_ARTIFACT';
type Accuracy =
  | { kind: 'ANALYTIC' }
  | { kind: 'BOUNDED'; maxDeviationMm: number }
  | { kind: 'SAMPLED'; maxObservedDeviationMm?: number }
  | { kind: 'UNKNOWN'; reason: string };

type Curve2D =
  | { kind: 'LINE'; a: Vec2; b: Vec2 }
  | { kind: 'CIRCLE'; center: Vec2; radius: number }
  | { kind: 'ARC'; center: Vec2; radius: number; start: number; sweep: number }
  | { kind: 'ELLIPTIC_ARC'; center: Vec2; a: Vec2; b: Vec2; start: number; sweep: number }
  | { kind: 'RATIONAL_CONIC'; a: Vec2; control: Vec2; b: Vec2; weight: number }
  | { kind: 'BSPLINE'; degree: number; knots: number[]; control: Vec2[]; weights?: number[]; domain: Interval; periodic: boolean }
  | { kind: 'POLYLINE'; points: Vec2[]; closed: boolean };

interface SourceRef {
  modelId: string; bodyId: string; placementId: string;
  edgeId?: string; faceIds: string[]; featureIds: string[];
  sourceKind: 'EDGE' | 'SILHOUETTE' | 'CUT' | 'MESH';
  sourceParameter?: Interval; // se assente, ragione diagnostica obbligatoria
}
interface ProjectedPiece {
  id: string; trackId: string; source: SourceRef;
  geometry: Curve2D[]; visibility: Visibility; semantic: Semantic;
  coverage: { state: 'UNIQUE' | 'PARTIAL' | 'COVERED'; by: string[] };
  accuracy: Accuracy; protectedBoundary: boolean;
  protectedOpening: boolean; lengthMm: number;
}
interface ProjectionQuality {
  backend: BackendKind; engineVersion: string;
  mode: 'EXACT_FIRST' | 'PREVIEW' | 'FALLBACK';
  analyticPieces: number; boundedPieces: number; sampledPieces: number;
  uncertainPieces: number; fallbackReasons: string[];
  unsupportedFaces: string[]; validated: boolean;
}
interface PreparedModel {
  modelId: string; backend: BackendKind; handle: string;
  // record/handle mantenuto dal worker, non geometria fittizia in JS
  units: 'mm'; bodyIds: string[]; featureRecords: FeatureRecord[];
}
interface ProjectionBackend {
  importStep(bytes: Uint8Array, opts: ImportOptions, signal?: AbortSignal): Promise<ImportedModel>;
  prepare(model: ImportedModel, opts: PrepareOptions, signal?: AbortSignal): Promise<PreparedModel>;
  project(model: PreparedModel, frame: ViewFrame, opts: ProjectionOptions, signal?: AbortSignal): Promise<ProjectionResult>;
  section(model: PreparedModel, plane: SectionPlane, opts: ProjectionOptions, signal?: AbortSignal): Promise<SectionResult>;
  displayMesh(model: ImportedModel, opts: MeshOptions, signal?: AbortSignal): Promise<RawMesh>;
  release(model: ImportedModel | PreparedModel): Promise<void>;
}
```

Tipi richiamati ma non definiti (FeatureRecord, ViewFrame, ImportOptions ecc.) vanno implementati o adattati ai tipi del progetto, non lasciati come simboli mancanti. Gli angoli sono in radianti e sweep con segno; distinguere arco completo da zero. `Accuracy.ANALYTIC` descrive la geometria di un pezzo, non certifica automaticamente la sua visibilità. Non attribuire un bound a un'approssimazione solo campionata. Definire ogni campo sul wire schema, limiti su conteggi e validazione di finitezza. Conservare internamente raw e output normalizzato; il frontend può ricevere la versione compatibile con `WireView` e metadati aggiuntivi, ma non deve rigenerare la geometria. ID deterministici per stesso modello, backend, frame e configurazione; conservare source ref anche dopo split/merge.

### 11. Orchestrazione effettiva

```text
job(request, cancellation):
  validate_request(request)
  bytes = decode_and_validate_step(request.cad)
  model = cache_import(hash(bytes), backend_version, import_options)
  prepared = cache_prepare(model, kernel_options)
  frame = resolve_teaching_frame(model.exact_bounds, request.orientation)
  mesh = optional_display_mesh(model, tessellation_options)
  features = recognize_features_from_brep(model)
  axial_groups = group_verified_3d_axes(features)
  for each requested canonical view (bounded parallelism):
      raw = selected_backend.project(prepared, view_frame, projection_options)
      record_backend_and_accuracy(raw)
      physical = normalize_without_geometric_loss(raw)
      validate_expected_footprint_and_openings(physical, model, view_frame)
      refs = plan_axes_and_patterns(features, axial_groups, physical, view_frame)
      resolve_overlap_only_on_verified_intervals(physical, refs)
      build_model_scene(physical, refs)
  for existing requested sections:
      cut = backend.section(prepared, plane, opts)
      build_section_scene(cut, geometric_regions, existing_annotations)
  validate_cross_view_consistency()
  paper_scene = apply_scale_and_common_style(model_scene, sheet_options)
  export_or_return(paper_scene, diagnostics, actual_backend_quality)
```

Eseguire `preview` con la policy appropriata; quando diventa disponibile la proiezione definitiva sostituire atomicamente la versione di anteprima, senza sommare linee. Le richieste di cambio scala, colore o stile non devono rifare l'HLR, a meno che richiedano un bound di approssimazione più stretto: in tal caso riusare i dati analitici e ricampionare la scena. Se si cambia orientamento ricalcolare le viste coinvolte, non reimportare lo STEP. Conservare tutte le opzioni di output, incluso `outputs.mesh=false`.

### 12. API, sessioni e compatibilità

Preservare gli endpoint v2: `POST /api/v2/jobs`, `GET /api/v2/jobs/:id`, `GET /api/v2/jobs/:id/result`, export, box, sheet, samples e health. Usare schema compatibile con frontend esistente; documentare campi aggiuntivi `backend`, `geometry_accuracy`, `fallback_reasons`, `uncertain_piece_count`, `validation_status`, `engine_version`, timings. La health deve verificare disponibilità reale del backend/versione (non solo server HTTP); distinguere READY, DEGRADED e UNAVAILABLE. Non introdurre una falsa risposta OK se il kernel non parte. Mantenere anche percorso di sezione singolo e sezione all'interno di `project`. La sezione visualizzata nel 3D può usare mesh derivata dal corpo tagliato; la tavola tecnica usa geometria di taglio esatta.

Cache: chiavi per hash STEP, revisione del kernel, parametri import, placement, orientamento, opzioni HLR, versione normalizzazione e policy. Separare cache geometrica da layout/stili. Isolare i risultati per utente/sessione dove appropriato. Eliminare collisioni da chiavi arrotondate che nascondono orientamenti distinti. Promesse in-flight coalescenti per richieste identiche, non cache di risultati falliti; invalidare su cambio modello, backend, opzioni; la cancellazione di un singolo sottoscrittore non invalida un calcolo condiviso ancora richiesto da altri (vedi Parte IX). TTL/LRU e limite effettivo in byte, non solo numero di elementi. Liberare handle nativi alla scadenza; verificare concorrenza tra richieste su modelli diversi. Non bloccare l'event loop Node con calcoli lunghi. Nessun fallback automatico alla stessa tavola di esempio.

### 13. Riferimento geometrico e trasformazioni

Usare terna destrorsa ortonormale `x,y,z` del modello didattico, origine esplicita, direzioni dei sei osservatori. Verificare `dot(x,y)≈0`, norme unitarie e `cross(x,y)=z`, rifiutare riferimento degenere. Definire chiaramente se `d` va verso osservatore o lungo il raggio visivo: SolidCraft usa convenzioni proprie, adattarle esplicitamente senza inversioni accidentali. Costruire coordinate 2D `(dot(P-O,u), dot(P-O,v))`; controllare proiezione di almeno tre punti asimmetrici per vista e la profondità. Primo/terzo diedro modifica la disposizione sul foglio, non la geometria fisica di ciascuna direzione di osservazione. Conservare le impostazioni del progetto. Usare assi STEP per confrontare i tre PDF; mantenere modalità utente se prevista. Nel caso di viste orientate diversamente da PDF, confrontare con una trasformazione comune e non correggere manualmente un'unica vista. Ingombri calcolati dalla geometria proiettata esatta o da bounds certificati, non dai contorni dopo filtraggio. Non modificare la camera per ottenere la corrispondenza.

## PARTE V — Motore di drafting, resa grafica e sezioni

### 14. Feature 3D e assi funzionali

Riconoscere superfici cilindriche e coniche tramite tipo geometrico del kernel; eventuali NURBS equivalenti a superfici analitiche richiedono fit verificato con bound e non una mera classificazione da pochi campioni. Registrare facce, edge, supporto, raggio, direzione, intervallo assiale, sweep, natura foro/perno se determinabile, coassialità e supporto materiale. Usare adiacenze e loop per distinguere lamature, smussi, sedi con più raggi, fori interrotti da chiavetta, cuciture di superfici periodiche e fori su pareti separate. Il centro della circonferenza non è il baricentro del suo arco visibile. Non disegnare una circonferenza fisica completa se una lavorazione reale la interrompe; conservarne l'asse geometrico.

Per direzioni unitarie a,b, verificare coassialità con `norm(a×b) <= sin(epsAngle)` e `norm((Pb-Pa)×a) <= epsPos`. La coassialità geometrica non implica identità di feature: lamature e fori opposti rimangono entità 3D distinte. Gli assi funzionali possono attraversare vuoti solo in presenza di relazione verificata. Evitare clustering transitivo che fonde più assi a distanza crescente: controllare rappresentante e massimo residuo, non soltanto coppie adiacenti. Per la vista assiale usare i centri e il raggio pertinente alla croce; per vista longitudinale proiettare gli estremi funzionali dell'asse e aggiungere overshoot grafico. In vista obliqua non inventare un cerchio: proiettare l'asse reale e valutare l'annotazione pertinente. Nessun asse da semplice centro di bounding box. S14 è riferimento conservativo per i bordi circolari (archi riuniti se compatibili, stessa faccia e profondità, poi raggruppamento dei bordi completi coassiali con facce condivise); estendere per R036/R037/R040 anche quando non esiste un bordo circolare intero o una faccia condivisa.

### 15. Riconoscimento delle disposizioni polari e rettangolari

1. Generare posizioni assiali distinte da feature 3D; proiettare i centri su piano normale agli assi comuni. Non utilizzare tutti i bordi concentrici come fori distinti. Partizionare per direzione, supporto, relazione geometrica e contesto; consentire profondità e raggi foro diversi. Centri di gruppi possibili: asse principale, centro di flangia, simmetria, fit robusto; per tre punti richiedere evidenza indipendente di intenzionalità (ad es. centro principale e regolarità a 120°). Valutare N arbitrario e orientamento angolare iniziale libero.
2. Per candidato (C,R), misurare residui radiali `abs(norm(Pi-C)-R)`, residui angolari rispetto a 2π/N se regolare, parallelismo degli assi e compatibilità di supporto. Fit su triple è al più generatore di ipotesi, non conferma. Usare stima stabile e raffinamento, eliminare il veto di 1,85 tra raggi dei fori. Se diametri diversi indicano sottogruppi, conservare entrambi e consentire una primitiva comune solo se giustificata. Gestire pattern incompleti con evidenza sufficiente o segnalazione; non aggiungere fori mancanti.
3. Quattro vertici di un rettangolo sono sempre conciclici: distinguere pattern rettangolare da polare sulla base delle direzioni locali della flangia, bordo, posizione e contesto. Riconoscere coppie di lati paralleli, ortogonalità, diagonali e simmetria nel riferimento locale; non usare un requisito di allineamento agli assi della schermata. Una flangia quadrata ruotata di 30° mantiene la stessa classificazione. Nei casi ambigui registrare il conflitto e non generare una primitiva spuria per il solo fit.
4. Memorizzare un `PatternRecord` con centro, raggio, piano, feature/axial IDs, residui, evidenza, confidence e scelta di rappresentazione; deduplicare soltanto primitive effettivamente coincidenti conservando le memberships. Non fondere due PCD vicini perché i loro raggi differiscono di 3,5 mm o meno. Una primitiva è un riferimento geometrico ausiliario: può estendersi nel vuoto o all'esterno del materiale; nessun ray-test di HLR sulle primitive.
5. Prestazioni: non provare tutte le triple di migliaia di fori senza budget. Indicizzare centri e supporti, cercare prima assi/flange significativi, raggruppare distanze radiali e ordinare per angolo; usare candidati da triple soltanto nei gruppi limitati e quando necessario. Registrare eventuale budget esaurito, non dichiarare l'assenza del pattern se non analizzato completamente.

### 16. Pianificazione unica degli assi e degli incroci

Costruire candidati per assi globali, diametrali, assi radiali locali, croci cartesiane locali e primitive. Associare a ogni candidato l'insieme dei centri che identifica, gli intervalli geometrici, la pertinenza funzionale e i vincoli di fase. Scegliere la configurazione che rispetta la tavola ideale evitando sovrapposizioni inutili. Per quattro fori contrapposti diagonali su una flangia circolare: due assi diametrali e primitiva, eliminare croci ridondanti; mantenere gli assi principali non ridondanti secondo la reference. Per tre fori trilobati a 120°: croci locali e primitiva, senza tre assi lunghi radiali obbligatori. Per rettangolo: croci locali senza PCD spurio. Per foro isolato/concentrico: una sola croce. Per gruppi misti su flangia differente: applicare contesto. Non sostituire la verifica con un numero fisso di assi per ogni N.

Verifica della copertura di un centro: due direzioni indipendenti (due assi oppure asse più tangente locale della primitiva), entro precisione appropriata, effettivamente rappresentate con tratti in prossimità del centro. Le coincidenze tra assi devono essere risolte per intervallo e non per distanza 2,2 mm tra centri. Intersezioni puntuali non sono duplicati. Se convergono numerosi riferimenti, mantenere chiari i principali e lasciare lacune grafiche locali sui secondari secondo R028, senza alterarne la geometria semantica. Dopo la scelta unificare gli assi collineari realmente coincidenti; unire gap solo con relazione funzionale. Calcolare sporgenza in carta (2 mm attualmente usati come configurazione di partenza, da validare sul riferimento), convertire `overshoot_model = overshoot_paper / scale`. Evitare estensione basata sul diametro nelle viste di spessore. Evitare clamp in mm modello che invalida l'invarianza grafica; eventuali limiti locali devono avere motivazione documentata.

### 17. Tolleranze, unità e numerica

Definire un `TolerancePolicy` per kernel/model, non una costante comune. Separare eps_p (mm posizione), eps_theta/eps_theta_axis (rad), eps_c (mm coincidenza con bound delle curve), eps_v (mm profondità/occlusione), eps_t (connessioni topologiche), eps_a (errore approssimazione), eps_g (mm carta), epsDash (mm carta). Misurare precisione dei record STEP e residui di fit; usare tolleranze locali, arrotondamento relativo e accuracy cumulativa. La formula SolidCraft di copertura `1e-7 + 1e-9 * L` mm è un esempio della parte di arrotondamento, non sostituisce le tolleranze del proprio kernel né basta per dimostrare la coincidenza. Ricentrare il calcolo locale per coordinate molto grandi, mantenendo trasformazione invertibile; validare NaN/Inf, raggi positivi, matrici rigide e scale valide. Due curve distinte non devono fondersi a 0,3 mm soltanto perché il disegno è piccolo. Se risultano indistinguibili in pixel, mantenere entrambe nel modello e registrare il limite di visualizzazione. Testare mm e altre unità STEP convertite, modelli traslati e scalati, dettagli fini su componenti grandi. Registrare soglie effettive e fonte in ciascun diagnostico, non solo valori nominali in `tolerances.ts`.

### 18. Stile unico per preview, box, SVG e PDF

Una sola scena vettoriale modell-space e una trasformazione in paper-space; ogni stroke possiede path, classe, larghezza (mm carta), colore, dash array, fase, e identificativi. Profili tecnico e diagnostico cambiano colori e metadati, non geometry. Contorni visibili e silhouette: continua principale; nascosti: tratteggiata sottile; assi/PCD: mista sottile tratto lungo-punto/tratto corto; raccordi tangenti pertinenti: continua sottile secondo il riferimento. Spigoli visibili prevalgono sulle linee coincidenti nascoste; tracce esistenti e ausiliari rispettano le priorità della Parte VII. Non spezzare geometricamente una curva solo per rappresentare il dash. Gli stili devono essere coerenti e leggibili anche in monocromia. Le proporzioni di `chain_dashes_mm` e `centred` (S13) sono riferimento implementativo; la convenzione finale è quella definita nelle regole, non una dichiarazione automatica di conformità ISO.

Calcolare lunghezza curvilinea vera: segmento |B-A|, arco R*abs(sweep), ellisse/spline mediante quadratura o approssimazione con bound. Parametrizzare i dash in lunghezza d'arco e risolvere la fase dopo unione e clipping semantico; per più centri cercare una fase/passo compatibile con i vincoli, con variazioni moderate e registrate. Per una primitiva chiusa evitare discontinuità di fase alla cucitura. Verificare effettiva presenza di tratto ai centri; non basta che le curve matematiche si intersechino se entrambe hanno un gap in quel punto. Dove i vincoli sono incompatibili, applicare la priorità e riportare residuo. Evitare l'uso del solo `THREE.LineDashedMaterial` con dash uniforme per una linea mista: usare geometria di stroke o shader/segmentazione coerente con style policy, senza alterare coordinate fisiche. Rispettare zoom, scala, DPI e proiezioni del box senza rigenerare feature. SVG/PDF vettoriali: conservare cerchi/archi nei formati che li supportano, coniche convertite in segmenti supportati, Bézier o campionamento con errore dichiarato; non interpolare arbitrariamente una polilinea CAD con Catmull-Rom se introduce oscillazioni. PDF: validare trasformazione Y, spessori, dash phase, clip, scala e testo. Quote/nome viste devono essere indipendenti dalla geometria sottostante. Confrontare scena prima dell'export e scena decodificata, non solo screenshot.

### 19. Sezioni già supportate

Usare il piano richiesto dall'utente, tagliare il corpo B-Rep nel semispazio corretto, recuperare facce create dal taglio e relativa storia dove possibile. Proiettare il corpo sezionato con HLR e classificare gli edge di taglio. Costruire regioni 2D con contorno esterno e loop interni, distinguendo contatto tangenziale/complanare da vero taglio; non tratteggiare fori, cavità, spazio esterno o superfici solo toccate. Tratteggio a passo/angolo in carta, coerente tra regioni dello stesso corpo; controllare eventuali nervature secondo le convenzioni già presenti e la direzione del piano. Conservare le tracce/frecce/etichette già supportate, senza generare automaticamente nuovi piani o tracce (R014/R015 escluse). Il risultato del taglio deve essere disponibile anche per la rappresentazione 3D già prevista. Riferimento S16: facce effettivamente sezionate, loop e hatch regionale, avviso se la regione non può essere ricostruita. Evitare che la correzione di una sezione comprometta il modello non sezionato o altre viste. Verificare la sezione A-A del corpo valvola sul CAD originale.

## PARTE VI — Ottimizzazione, robustezza, collaudo e consegna

### 20. Prestazioni e sicurezza tecnica

Non confondere ottimizzazione con cancellazione di informazioni. Prima stabilire risultato geometrico di riferimento, poi profilare. Registrare import, prepare, ciascuna vista HLR, crossing/occlusion/coverage (se disponibili), feature recognition, normalizzazione, drafting, layout, export, trasferimento, memoria di picco. Misurare cold e warm separatamente; indicare CPU/RAM, sistema, versione Node/Rust/kernel, deflessione mesh, numero di facce/edge, numero di viste e opzioni. Usare almeno 5 esecuzioni cold e 20 warm per modello quando possibile; riportare mediana, p95 e massimo, non soltanto il run migliore.

| Ottimizzazione | Specifica e controllo |
|---|---|
| Preparazione riutilizzabile | Una preparazione per corpo e configurazione, tutte le sei viste riusano il record; invalidazione al cambio reale |
| Indici spaziali | BVH/AABB, griglia 2D per crossing/coverage; candidati filtrati senza perdere intersezioni; test contro scansione completa |
| Parallelismo | Pool limitato alle risorse, evitare oversubscription fra thread HLR e job; risultato deterministico a 1 e N worker |
| Job persistenti | Evitare un nuovo processo/kernel per ogni vista; health, cancellazione e cleanup; nessun risultato di job cancellato riutilizzato |
| Cache a più livelli | Import, prepared body, HLR per frame, feature graph, layout/stili; non includere colore nelle chiavi geometriche |
| Curva vettoriale | Trasferire segmenti analitici invece di migliaia di vertici dove possibile; compressione e payload misurati; nessuna perdita di parametri |
| Progressive preview | Mostrare preview come tale, sostituirla con risultato verificato; UI resta reattiva durante il calcolo |
| Input e budget | Limiti a file, entità, nesting, facce, curve, rays, memoria e durata; errori motivati e nessun crash dell'intero server |
| Risorse | LRU/TTL con limite RAM configurabile, release handle nativi, test import/cancel/ripeti e profilo memoria |
| Isolamento | Validazione degli input STEP, API e file; no shell injection, path traversal, processi non autorizzati; worker con risorse limitate |

**Obiettivi prestazionali iniziali proposti, non risultati misurati né garanzie**: su macchina di riferimento da dichiarare (ad esempio CPU desktop 8 core e 16 GB RAM), per i cinque componenti semplici di riferimento, puntare a preview p95 ≤ 2 s a modello già importato, sei viste definitive p95 ≤ 10 s cold dopo import, risposta a cambio stile/layout p95 ≤ 300 ms su cache warm, cancellazione percepibile senza bloccare UI, RAM stabile dopo cicli ripetuti. Misurare e negoziare soglie diverse se la complessità del CAD o l'ambiente lo richiede. Non ridurre qualità, saltare test o riusare tavole fisse per soddisfare questi obiettivi. Confrontare versione originale e finale a parità di macchina e input; se un target non è raggiunto, fornire misure e piano concreto, non inventare benchmark. Vietato chiamare ottimizzazione una regressione geometrica. Preferire prestazioni del kernel e riutilizzo dei dati, non euristiche che cancellano dettagli.

### 21. Test di regressione obbligatori aggiuntivi

Oltre ai T01–T20 della Parte VII, aggiungere i seguenti test automatizzati con assert numerici e output riproducibili. I test su modelli sintetici possono essere creati da primitive analitiche mediante kernel reale; non devono usare risultati precalcolati al posto del codice produttivo. Per i cinque modelli originali usare hash e input reale. Un test di codice sintetico non sostituisce il test end-to-end del componente.

| ID | Input e assert principale | Regole/interventi |
|---|---|---|
| G01 | Quattro quarti consecutivi di cerchio: un giro esatto, nessun quinto quarto assorbito; archi opposti non si accorciano | R034/R046, M07–M08, S17 |
| G02 | Due archi disgiunti sullo stesso supporto: entrambi sopravvivono | R024/R025, M08 |
| G03 | Archi con overlap parziale e priorità visibile/nascosto: sopravvivono tutti i tratti non coperti | R011/R025, M07–M08 |
| G04 | Cerchi quasi concentrici ma distinti; due assi paralleli a 0,3 mm: nessuna fusione impropria | R008/R024/R045, M19–M22 |
| G05 | Loop che dovrebbe chiudersi con gap 0,1, 1,5, 20 mm: FAIL oltre bound; spigolo aperto legittimo: OK | R032/R033, M10–M12 |
| G06 | Cilindro, cono, sfera, toro, box raccordato: silhouette ed edge nelle posizioni analitiche previste, quando supportati | R032/R035/R046/R047, S17 |
| G07 | Corpo davanti al tratto centrale di una linea; intersezioni note: intervalli visibile/nascosto corretti | R025/R041, S17 |
| G08 | Foro passante e foro cieco: visibilità attraverso vuoto e fondo reale, non superficie infinita | R025/R033/R041 |
| G09 | Piccolo intervallo visibile fra due nascosti di lunghezza <0,35 mm; non assorbito per sola lunghezza | R025/R044, M06 |
| G10 | Facce tangenti di supporto diverso vs cucitura parametrica: classi distinte, silhouette sempre presente | R010/R027/R035/R047 |
| G11 | Fori misti Ø6/Ø12 su stessa primitiva valida: PCD riconosciuta e memberships distinte | R002/R005, M17 |
| G12 | Flangia rettangolare a 0°, 30°, 90°: stessa decisione; tre punti casuali: non confermare PCD senza contesto | R019/R038, M18 |
| G13 | PCD concentriche distinte con differenza raggio 3 mm: conservare entrambe | R024/R045/R050, M19 |
| G14 | Due pareti distanti con fori coassiali: un asse funzionale, due feature, una posizione polare | R037/R040/R043 |
| G15 | Foro con sede chiavetta: profilo aperto rispetto al cerchio di supporto, asse corretto, nessuna ricostruzione fittizia del cerchio | R036/R026 |
| G16 | PCD fuori dal contorno materiale: nessun clipping fisico; centri attraversati da tratti grafici pertinenti | R004/R009/R050 |
| G17 | Superficie freeform o trim non supportato: fallback o errore dichiarato, nessuna etichetta falsa exact | R045/R049, M02/M14 |
| G18 | Rigid transform e unità: stesso modello ruotato/traslato lontano dall'origine, scale 1:2, 1:1, 2:1, confronto dopo trasformazione inversa | R030/R031/R045/R048 |
| G19 | Prima/terza disposizione: direzioni di osservazione identiche a parità di vista, posizione foglio corretta | R031/R048 |
| G20 | FRONT/REAR asimmetriche: ricalcolo indipendente e profili previsti, non semplice mirror dei visibili | R042 |
| G21 | Sezione con foro e regione disgiunta: hatch solo materiale, contatto complanare senza falso hatch | R016 |
| G22 | Toggle nascosti, quote e nomi già presenti: immutabilità della geometria raw, nessuna nuova politica automatica | R013/R017/R018/R044; esclusioni |
| G23 | Box, preview, SVG/PDF: stessi ID/curve proiettate e pattern coerente in carta; verifica trasformazioni e clipping | R023/R045/R046 |
| G24 | Una e N thread: stessi risultati geometrici ordinati entro bound dichiarato; ripetibilità | R048/R049, S17 |
| G25 | Cambia modello, orientamento o backend: nessun cache stale; cambio stile: niente nuova chiamata HLR non necessaria | M03/M28 |
| G26 | Annulla durante prepare/proiezione, input malformato, troppo grande, errore worker: stato e cleanup corretti, altri job sani | M28 |
| G27 | Step non presente nel dataset, variante parametrica, nome/hash diverso: reale percorso backend, nessuna fixture | M13 |
| G28 | Cicli import/project/release e 5 cold/20 warm: misure tempo/RAM e nessuna crescita non giustificata | §20 |
| G29 | Trilobato originale: foro Ø50 completo, PCD Ø75 con 3 posizioni; vista normalizzata | R032/R033/R038/R039 |
| G30 | Forcella originale: contorno e apertura reali, raccordi e linguetta, asse comune fori sulle due branche | R032–R037/R047 |
| G31 | Disco originale: Ø65 continuo dove materiale presente, Ø44 PCD, quattro fori Ø7, foro Ø16, assi spessore 15 mm | R032/R035/R038/R043 |
| G32 | Doppia flangia originale: primitiva in entrambe le viste pertinenti, senza confondere gruppo quadrangolare | R002/R005/R019 |
| G33 | Corpo valvola originale: silhouette fusto e flange, niente croci ridondanti nelle diagonali, quadrangolare senza PCD spurio; sezione A-A coerente | R016/R019–R021/R032 |

### 22. Confronto differenziale e metriche di qualità

Non confrontare raster con orientamenti diversi. Stabilire input STEP, unità, frame, direzione, scala e toggle nascosti identici; usare le tavole ideali e, dove possibile, l'output realmente generato da SolidCraft e/o OCCT indipendente. Una differenza tra kernel è un caso da ispezionare, non una ragione automatica per scegliere l'uno. Registrare source IDs e intervalli, eseguire matching geometrico mediante distanza con bound e copertura parametrica. Controllare almeno: errore massimo e RMS di punti/curve corrispondenti; copertura del contorno richiesto; lunghezza di tratti mancanti e spuri; numero e ampiezza gap su loop attesi; falsi visibili/nascosti; numero di primitive e centri mancanti/ridondanti; residui posizione/raggio; differenze tra output renderer. Per curve campionate usare distanza bidirezionale e raffinamento, non soltanto distanza tra endpoint. Il PASS geometrico richiede zero lacune/spigoli mancanti non giustificati oltre la tolleranza applicabile e zero errori di classificazione noti; nessun P0 aperto. Non usare solo una metrica globale percentuale che nasconde un foro completamente mancante. Il confronto visivo è ulteriore, non sostitutivo. Conservare SVG/JSON di debug con overlay (atteso vs ottenuto), marcatori di mismatch e log delle cause. Per la comparazione con PDF, distinguere linee fisiche, convenzioni e quote; se un riferimento non è ricostruibile vettorialmente, annotare manualmente i punti attesi e usare il CAD originale per la verifica numerica.

### 23. Checklist di esecuzione per Google AI Studio

| Gate | Deliverable effettivo | Condizione di accettazione |
|---|---|---|
| F0 baseline | inventario file, hash, versioni, build/test iniziali, output originali | copia reversibile, eventuali errori iniziali dichiarati |
| F1 PoC kernel | eseguibile o servizio reale che importa STEP e proietta una vista | prova di geometria B-Rep, JSON reale, licenze/build verificate |
| F2 geometria | sei viste, intervalli, silhouette, curve, diagnostica | test G01–G10 della suite §21 superati sui casi supportati; nessun falso exact |
| F3 integrazione | job API reali, sessione/cache, UI originale, preview/box/sheet | test end-to-end, niente dati mock, nessuna regressione funzionale |
| F4 drafting | feature graph, pattern planner, style policy | R001–R050 attive mappate, test G11–G16 della suite §21 superati |
| F5 sezioni/export | sezioni esistenti, hatch, SVG/PDF coerenti | test G19–G23 della suite §21 e verifiche originali pertinenti superate |
| F6 collaudo | cinque modelli STEP, confronto numerico/visivo, test nuovi | nessun P0 FAIL/DA_VERIFICARE sui casi di rilascio; mancanze input esplicite |
| F7 prestazioni e distribuzione | benchmark, lockfile, pacchetto installabile, licenze | test G24–G28 della suite §21, misure e limiti dichiarati, build riproducibile |
| F8 finale | ZIP/sorgente completo + documentazione + tavole rigenerate + matrice | utente può avviare e verificare il sistema, non soltanto leggere il report |

Ogni gate deve produrre output verificabili. Se fallisce, correggere e ripetere; non superarlo cambiando l'atteso per adattarlo al bug. Non dichiarare PASS per test non eseguiti. Se gli input originali mancano, chiedere/indicare quelli necessari e riportare NOT_RUN; consegnare quanto implementato distinguendolo da conformità non dimostrata. Se la build è bloccata dal runtime di AI Studio, indicare il log e i comandi riproducibili per un ambiente supportato; non mascherare il blocco con un prototipo statico.

### 24. Matrice di conformità e formato obbligatorio della consegna

Produrre una riga per ciascuna delle 46 regole, senza rinumerare. Colonne: ID, requisito, stato baseline, file/funzione modificati, riferimento SolidCraft Sxx, modifica, ID test, esito atteso, esito reale, percorso output/log, eventuale limite. Stati: PASS (test realmente eseguito), FAIL, NOT_RUN, UNSUPPORTED/DA_VERIFICARE con motivazione. Separare l'esito del singolo test dalla qualità globale; non confondere assenza di errori in log con completezza. Elencare anche M01–M28 con stato finale. Le quattro regole escluse devono figurare separatamente come ESCLUSA, non come nuove implementazioni.

Fornire tutti i file applicativi modificati e nuovi, non patch parziali o semplici esempi; mantenere gli originali non modificati quando possibile. Fornire README con setup locale, build, avvio frontend/backend, variabili ambiente, dipendenze bloccate, istruzioni per test e packaging, endpoint, struttura del progetto, licenze. Aggiungere comando unico di test (`npm test` o equivalente, con suite kernel integrata) e comando di smoke test. Verificare `npm`/runtime e toolchain, installazione pulita senza dipendenze implicite sulla macchina dello sviluppatore. Fornire elenco file modificati con motivi; JSON/SVG/PDF generati dalla nuova versione, log test, benchmark prima/dopo, matrice 46 regole, limiti noti e fallback. Il prodotto finale deve preservare le funzionalità esistenti: import STEP generico, orientamento, preview, sei viste, box, sezioni esistenti, opzioni grafiche, esportazione e quote. Non introdurre funzionalità escluse, non fare hardcoding dei cinque pezzi e non cambiare geometrie per rendere bella una tavola.

## PARTE VII — Registro funzionale completo e tavole di riferimento (46 regole)

Il testo seguente incorpora la specifica Rev. 1.0 originale, inclusi i confronti, la numerazione, le precedenze e i test. La Rev. 3.0 prevale per scelta architetturale, classificazione di accuratezza, diagnostica, implementazione reale e gate di rilascio. I rimandi § e A.x in questa parte sono interni alla specifica incorporata; le immagini e i PDF sono allegati separatamente come input di collaudo. Non creare nuovi requisiti partendo dai nomi delle regole escluse.

SPECIFICA TECNICA  /  REV. 1.0

Motore di proiezioni
ortogonali CAD

## Report di integrazione per l’AI sviluppatrice

46 regole attive • 5 casi di riferimento • criteri di collaudo e regressione

Obiettivo: migliorare completezza e fedeltà delle proiezioni ortogonali, riconoscimento delle feature, assi, primitive e rappresentazione convenzionale, mantenendo tutte le funzionalità già operative. Le specifiche sono indipendenti dal linguaggio e dal kernel effettivamente utilizzati.

Stato: specifica funzionale consolidata dalle discussioni e dai confronti grafici; da verificare sul codice e sui modelli STEP. Non è un attestato di conformità normativa o di avvenuta implementazione.

| Ambito | Indicazione |
| --- | --- |
| Identificativi | R001–R050, con quattro esclusioni; nessuna rinumerazione |
| Esclusioni | R012, R014, R015, R029: non implementare come nuove funzionalità |
| Fonti | Due tavole ideali in immagine; tre PDF di due fogli; schermate del sistema |
| Destinatario | AI incaricata dell’integrazione del motore esistente |

02 dicembre 2026

# 1. Mandato e vincoli di integrazione

L’AI deve partire dal progetto esistente, salvaguardare il comportamento già corretto e integrare il nuovo backend geometrico secondo le Parti I–VI della Rev. 3.0. Sostituire il percorso geometrico definitivo, senza riscrivere indiscriminatamente UI e funzionalità esistenti e senza introdurre correzioni hard-coded per i cinque esempi. Ogni regola deve essere generalizzabile e tracciabile nel codice e nei test.

## Esclusioni tassative

| Regola esclusa | Vincolo operativo |
| --- | --- |
| R012 | Nessuna nuova scelta automatica o selettiva di visibilità dei nascosti; conservare i controlli esistenti. R025/R041/R042/R044 riguardano il calcolo corretto, non la scelta di mostrarli. |
| R014 | Non introdurre la proposta/generazione automatica dei piani di sezione. |
| R015 | Non introdurre la generazione automatica di tracce, frecce e lettere di sezione. R016 si applica solo alle sezioni già disponibili. |
| R029 | Non introdurre modifiche alla telecamera o alla visualizzazione 3D. R030/R031 riguardano il riferimento geometrico del componente e la coerenza delle viste. |

## Metodo e limiti delle fonti

Le tavole sono considerate il riferimento ideale su richiesta del committente. Nei tre PDF il foglio 1 mostra le sei proiezioni nel primo diedro, con linee nascoste; il foglio 2 contiene assonometrie e viste di dettaglio con soli spigoli visibili. Il confronto non costituisce una verifica di norme ISO/UNI. Le difformità sono osservazioni su immagini; le cause (HLR, tolleranze, classificazione, ricomposizione, rendering) sono ipotesi da verificare sui dati CAD. La presenza di uno spigolo sottile o molto ravvicinato può non essere risolvibile alla scala della schermata.

## Indice del report

2. Confronti per i cinque casi • 3. Regole complete • 4. Gerarchia e algoritmo • 5. Modello dati e tolleranze • 6. Collaudo e consegna • Appendice A: tavole e schermate.

# 2. Confronti con le tavole ideali

## A — Flangia con attacco quadrangolare e foro assiale

Riferimento: image(20261202-213323).png; sistema: image(20261202-214029).png. Il riferimento mostra due viste assiali, due longitudinali e sezione A-A. Il sistema riproduce i profili principali ma nella RIGHT non mostra la primitiva comune dei gruppi di fori; le croci dei piccoli fori sono cartesiane anziché radiali. In entrambe le viste assiali gli assi globali sono più lunghi del riferimento. Nelle longitudinali appaiono piccoli tratti aggiuntivi presso i raccordi della nervatura; verificare se siano spigoli tangenti reali, silhouette o artefatti. La tavola ideale omette i nascosti e contiene una sezione; il sistema mostra nascosti e quote, ma la scelta di omettere nascosti e la generazione di sezioni/tracce non sono richieste (R012/R014/R015 escluse). R013 riguarda soltanto la pertinenza degli assi secondari nel profilo già esistente. R016 riguarda il tratteggio di eventuali sezioni già supportate. 

Risultato richiesto e verifiche

Accettazione: primitiva comune nelle viste pertinenti, centro del foro e dei gruppi concentrici univoco, assi locali coerenti, fase del pattern ai centri, sporgenza contenuta; classificazione corretta dei tratti presso i raccordi. Quote e nomi opzionali, colore indipendente dalla geometria. Regole principali: R001–R011, R013, R016–R018, R019, R039, R050.

Evidenza visiva: consultare l’appendice A, caso A.

Anteprima delle proiezioni del sistema. Le immagini a pagina intera sono in appendice.

## B — Corpo con flange circolare e quadrangolare

Riferimento: media_1795638471157_b503d85d.jpg; sistema: cinque schermate image(20261202-214907), -214931, -214938, -214957, -215012. BOTTOM: primitiva già presente, ma assi cartesiani e radiali locali sovrapposti; nel riferimento due assi diagonali passano per le coppie contrapposte e il centro, mentre gli assi ortogonali sono più corti. TOP: i quattro fori agli angoli della flangia quadrangolare hanno croci locali, senza primitiva; questo comportamento già corretto deve essere preservato. I contorni concentrici esterni molto vicini appaiono come una sola linea nelle schermate: verificare se manca geometria o soltanto separazione grafica. RIGHT: fori posteriori visibili solo in parte; verificare gli intervalli di visibilità, mantenendo il centro reale. LEFT: attacco laterale, croci locali, cerchi concentrici e numerosi nascosti; l'asse verticale della tavola ideale coincide anche con la traccia di sezione, perciò non va confrontato come normale asse. FRONT: il riferimento centrale è in sezione, quindi non esiste confronto diretto completo. In RIGHT/LEFT/FRONT verificare i piccoli tratti neri presso nervature e raccordi senza eliminare dettagli reali. L'inclinazione delle schermate 3D non è un difetto richiesto da correggere (R029 esclusa).

Risultato richiesto e verifiche

Accettazione: BOTTOM con primitiva e due diametrali, senza croci ridondanti; TOP senza primitiva; assi centrali dimensionati per ambito, contorni distinti conservati, centri reali nelle occlusioni. Convergenza multipla controllata. Regole principali R019–R028, R035, R039, R047.

Evidenza visiva: consultare l’appendice A, caso B.

Anteprima del riferimento ideale. Le immagini a pagina intera sono in appendice.

## C — Componente 01: forcella

Fonte ideale: Componente_1_proiezioni.pdf, fogli 1–2. Ingombro STEP 137 × 50 × 60 mm; interasse geometrie cilindriche 100 mm, foro maggiore Ø36, fori estremi Ø12. Nel sistema (image(20261202-222853).png) l'orientamento è differente: RIGHT/LEFT mostrano occhielli longitudinali e TOP/BOTTOM la forcella verticale; nel PDF il prospetto è 137 × 60 e le viste assiali sono TOP/BOTTOM 137 × 50. Prima normalizzare il riferimento STEP. Contorno esterno dell'occhiello maggiore frammentato in archi neri; apertura longitudinale incompleta sul lato dell'occhiello; raccordo interno delle due branche interrotto da lacune tra rette e arco. Il PDF foglio 2 mostra chiaramente contorni completi e linee tangenti sottili. Foro principale con sede per linguetta: il sistema già riconosce il profilo modificato; preservare centro e geometria reale. Fori estremi delle due branche condividono potenzialmente l'asse: verificare nel CAD. FRONT/REAR attuali trasversali: confrontare a parità di orientamento, verificare raccordi, spigoli nascosti e sovrapposizioni. 

Risultato richiesto e verifiche

Accettazione: prospetto 137 × 60; laterali 50 × 60; pianta/dal basso 137 × 50. Contorno esterno e apertura interna completi, raccordo tra branche continuo, linee tangenti significative presenti, sede per linguetta distinta e asse corretto, fori estremi Ø12 e interasse 100. R030–R037, R041–R049.

Evidenza visiva: consultare l’appendice A, caso C.

Anteprima delle proiezioni del sistema. Le immagini a pagina intera sono in appendice.

## D — Componente 02: flangia trilobata a doppia parete

Fonte ideale: Componente_2_proiezioni.pdf, fogli 1–2. Ingombro STEP 75,5 × 20 × 80,95 mm; foro Ø50, tre assi di fori Ø10 su primitiva Ø75, posizioni a 120°. Nel sistema (image(20261202-223058).png) il lobo isolato è in alto, nel prospetto PDF è a destra e nel posteriore a sinistra. Ingombri in schermata circa 81 × 75,44, compatibili con rotazione e arrotondamento; le piccole differenze numeriche vanno verificate, non corrette a priori. FRONT/REAR senza primitiva, tre croci locali indipendenti. Il PDF mantiene croci locali insieme alla primitiva, dunque non imporre esclusivamente assi radiali. Il contorno trilobato appare generalmente completo. Confrontare transizioni e nascosti del foglio 1 con i soli visibili del foglio 2. Nelle viste di spessore sono presenti archi e aperture tra due pareti; verificare HLR con il riferimento corretto, perché la rotazione scambia le direzioni di osservazione. L'eventuale coassialità fra fori sulle due pareti deve essere verificata nel CAD prima del conteggio delle posizioni.

Risultato richiesto e verifiche

Accettazione: primitiva Ø75 presente anche dove esce dal contorno; tre posizioni a 120°, croci locali conformi al PDF, asse orizzontale comune dove coincidente; visibilità attraverso le aperture, nessun doppio conteggio. FRONT/REAR 75,5 × 80,95; laterali 20 × 80,95; TOP/BOTTOM 75,5 × 20. R019, R030/R031, R037–R042, R048–R050.

Evidenza visiva: consultare l’appendice A, caso D.

Anteprima delle proiezioni del sistema. Le immagini a pagina intera sono in appendice.

## E — Componente 03: disco con scarichi contrapposti

Fonte ideale: Componente_3_proiezioni.pdf, fogli 1–2. Ingombro 65 × 15 × 65 mm; foro centrale Ø16, quattro Ø7 su Ø44. Nel sistema (image(20261202-223151).png) gli scarichi del prospetto sono a sinistra/destra invece che in alto/basso: normalizzare riferimento. FRONT: contorno esterno interrotto presso gli scarichi in quattro punti mentre nel PDF rimane continuo; REAR: contorno esterno completo, archi interni con terminazioni da verificare. Primitiva Ø44 assente in entrambe le viste. Gli scarichi hanno raccordi e contorni paralleli nel PDF, in parte mancanti nelle schermate. Confrontare indipendentemente FRONT e REAR: le facce hanno geometria e visibilità differenti. Nelle viste di spessore TOP/BOTTOM/RIGHT/LEFT i nascosti sono frammentati e gli assi centrali spesso eccessivamente lunghi rispetto ai 15 mm. Verificare che siano lacune geometriche e non semplici pause del pattern. 

Risultato richiesto e verifiche

Accettazione: silhouette Ø65 continua quando il solido occupa l'intera impronta; primitiva Ø44, quattro fori Ø7, foro Ø16, scarichi e raccordi completi e distinti, visibilità diversa davanti/dietro, assi longitudinali proporzionati. FRONT/REAR 65 × 65; laterali 15 × 65; TOP/BOTTOM 65 × 15. R024, R032–R035, R038/R039, R041–R050.

Evidenza visiva: consultare l’appendice A, caso E.

Anteprima delle proiezioni del sistema. Le immagini a pagina intera sono in appendice.

# 3. Registro delle regole attive

Le regole sono requisiti di comportamento. I dettagli algoritmici sono proposte d’implementazione indipendenti dal kernel e possono essere sostituiti da metodi equivalenti, purché siano rispettati i risultati e i test. La numerazione originale è mantenuta. I requisiti più specifici prevalgono su quelli generali nei conflitti esplicitati al §4.

## Regole R001–R018

## R001 — Assi delle geometrie circolari

Generare un riferimento del centro per fori, perni, sedi e gruppi cilindrici visibili o pertinenti. Raggruppare le circonferenze concentriche e produrre una sola coppia di assi per gruppo, salvo la presenza di riferimenti polari equivalenti. Recuperare centro e direzione dalla geometria CAD; non dal bounding box dei tratti visibili.

Accettazione: Nessuna croce duplicata per foro con lamatura o più diametri; centro coincidente con quello geometrico. R019, R021, R039 stabiliscono le eccezioni polari.

## R002 — Riconoscimento delle circonferenze primitive

Per un gruppo di centri P_i e un centro candidato C, stimare il raggio R e verificare abs(norm(P_i−C)−R) ≤ eps_p per tutti i membri. Richiedere indizi di disposizione intenzionale (supporto, simmetria, assi paralleli, feature CAD se disponibile). Il diametro dei fori può differire. Generare una primitiva sottile a tratto lungo e corto; non equiparare automaticamente il gruppo grafico a una singola feature CAD.

Accettazione: Primitiva passante per i centri dei membri; niente primitive spurie per un pattern rettangolare (R019) o per tre punti arbitrari (R038).

## R003 — Assi radiali locali

Per ogni foro di un pattern polare riconosciuto, calcolare la direzione radiale unitaria (P_i−C)/R. In assenza di una rappresentazione condivisa o alternativa preferita, generare un asse locale che superi leggermente il contorno pertinente. La primitiva fornisce il riferimento trasversale. Riutilizzare gli assi globali coincidenti, senza duplicarli.

Accettazione: Centro leggibile; nessuna duplicazione. R020 consente assi diametrali, R039 consente croci locali per configurazioni come quella trilobata.

## R004 — Fase del tratto-punto

Posizionare il pattern affinché i punti geometrici significativi, in particolare i centri, coincidano con tratti effettivamente disegnati e non con lacune. Calcolare la fase dopo unificazione e clipping semantico. Conservare il centro riconoscibile anche con più assi concorrenti.

Accettazione: Due tratti non paralleli attraversano il centro, salvo convenzioni locali esplicite; R028 consente interruzioni sugli assi secondari.

## R005 — Primitive tra superfici differenti

Raggruppare i centri proiettati anche quando i fori appartengono a superfici, profondità e diametri differenti o sono parzialmente occlusi. Verificare che gli assi e la geometria di supporto rendano plausibile la disposizione. Due pattern con primitiva coincidente nella vista producono una sola entità grafica, mantenendo provenienze distinte.

Accettazione: Nel primo componente la vista RIGHT mostra la primitiva comune dei gruppi pertinenti; non fondere feature 3D distinte solo perché condividono il raggio.

## R006 — Orientamento degli assi locali

Per i fori isolati utilizzare assi ortogonali; per matrici rettangolari riferirsi alle direzioni della matrice; per pattern circolari utilizzare riferimenti polari o la soluzione adattiva R039. Riutilizzare un asse principale già presente quando coincide con il riferimento richiesto.

Accettazione: Assi coerenti con la disposizione e con il sistema locale; nessuna sovrapposizione inutile.

## R007 — Lunghezza funzionale degli assi

Determinare gli estremi dalle feature associate, non dal bounding box complessivo. Sulla retta d'asse usare s_min−delta e s_max+delta, con delta definito in unità grafiche e convertito alla scala della vista. Un asse di simmetria globale può estendersi oltre l'intero contorno se è realmente richiesto.

Accettazione: Assi poco sporgenti dal proprio ambito geometrico, senza estensione indiscriminata alla flangia esterna. Vedere R022 e R043.

## R008 — Unificazione degli assi collineari

Raggruppare le rette coincidenti entro tolleranze angolari e di distanza. Unire gli intervalli sovrapposti; collegare intervalli separati solo se esiste una relazione funzionale (ad es. fori coassiali su due branche). Conservare gli identificativi delle feature. Applicare il pattern dopo l'unione.

Accettazione: Nessun ispessimento da duplicazione, nessun collegamento artificiale tra assi indipendenti.

## R009 — Fase coordinata del tratteggio

Raccogliere i punti vincolanti: centri, intersezioni fra assi e fra asse radiale e primitiva. Parametrizzare la linea in lunghezza d'arco; sulla primitiva s=R·theta. Ottimizzare offset e, se necessario, moderate variazioni di passo e lunghezza dei tratti. Preservare il tipo grafico e la periodicità della curva chiusa.

Accettazione: Intersezioni leggibili su tratti effettivi; giunzione del pattern circolare non produce tratti anomali. R028 disciplina il centro multiplo.

## R010 — Filtraggio degli spigoli tangenti e artefatti

Classificare contorno apparente, spigolo vivo, transizione tangente, cucitura parametrica e bordo di tessellazione. Per normali unitarie coerenti valutare l'angolo acos(clamp(n1·n2,−1,1)) lungo lo spigolo, non in un solo punto. Eliminare cuciture prive di significato e artefatti, conservare silhouette e raccordi significativi secondo R035 e R047.

Accettazione: Scompaiono i tratti artificiali; rimangono tutti i raccordi reali richiesti. Vietato eliminare tutti gli spigoli F1 o tutti i segmenti corti.

## R011 — Priorità fra linee sovrapposte

Suddividere le curve agli estremi degli intervalli coincidenti e risolvere geometricamente la sovrapposizione. Per le categorie già previste: contorno/spigolo visibile > spigolo nascosto > traccia di sezione esistente > asse/primitiva > ausiliaria. Applicare solo a coincidenze lungo intervalli, non a semplici incroci. La traccia di sezione è citata solo se già supportata, senza introdurre R015. Per raccordi sottili usare una precedenza documentata che non nasconda contorni vivi; verificarla sul riferimento.

Accettazione: Una sola linea per intervallo coincidente; nessuno spigolo visibile degradato a nascosto. Conservare metadati delle entità soppresse.

## R013 — Assi secondari di geometrie nascoste

Distinguere asse principale, asse di feature visibile, di feature interamente nascosta e di feature rappresentata in sezione esistente. Nel profilo semplificato già disponibile, omettere se opportuno gli assi secondari isolati senza riferimento leggibile. Nei profili con nascosti mantenerli quando pertinenti. Non cambiare la politica di visualizzazione delle linee nascoste.

Accettazione: Nessun asse secondario orfano nel profilo semplificato; fori rappresentati in sezione mantengono gli assi pertinenti. R012 resta esclusa.

## R016 — Tratteggio delle sezioni già disponibili

Per una sezione richiesta mediante la funzionalità esistente, intersecare piano e solido, costruire regioni di materiale e cavità, applicare tratteggio uniforme per lo stesso componente solo alle regioni pertinenti. Gestire la convenzione per nervature sezionate longitudinalmente e trasversalmente; mantenere i contorni visibili oltre il piano secondo la sezione esistente.

Accettazione: Cavità e fori non tratteggiati; passo e orientamento coerenti. Nessuna generazione automatica di piani o tracce (R014/R015 escluse).

## R017 — Modalità diagnostica e tecnica

Separare classe semantica, visibilità e stile. Il profilo diagnostico può mantenere colori; quello tecnico usa linee monocromatiche distinguibili mediante tipo e spessore. Il cambio di stile non deve alterare coordinate, segmentazione, gruppi assiali o classificazione.

Accettazione: Stessa geometria nelle due modalità; leggibilità anche senza colore.

## R018 — Quotatura e nomi delle viste indipendenti

Trattare quote e denominazioni come livelli opzionali, indipendenti dal calcolo delle proiezioni. L'attivazione o disattivazione non deve modificare curve, assi e primitive. Non introdurre un nuovo algoritmo di quotatura completa.

Accettazione: Attivare/disattivare quote e nomi senza ricalcolare né modificare la geometria; nessuna regressione delle funzioni esistenti.

## Regole R019–R028

## R019 — Disposizione circolare o rettangolare

Valutare pattern circolari e cartesiani concorrenti. Quattro fori ai vertici di un rettangolo sono conciclici, quindi il fit circolare da solo è insufficiente. Usare contorno e simmetrie della flangia, direzioni dei lati, feature CAD esplicite se presenti, relazione con l'asse principale. Per flangia quadrangolare con fori agli angoli preferire croci locali; per flangia circolare o disposizione polare intenzionale preferire la primitiva. In caso ambiguo registrare la decisione e non inventare un pattern.

Accettazione: Secondo caso: BOTTOM con primitiva; TOP quadrangolare senza primitiva. Disco con scarichi: primitiva nonostante i quattro centri formino un quadrato. Prevale su R002/R005.

## R020 — Assi diametrali condivisi

Per due fori sulla stessa primitiva verificare norm((P_i−C)+(P_j−C)) ≤ eps_p. Se diametralmente opposti, preferire una retta comune passante per C quando migliora la leggibilità. Estenderla poco oltre i due contorni; riutilizzare eventuali assi principali coincidenti.

Accettazione: Vista BOTTOM del secondo caso: due assi diagonali condivisi; disco: assi orizzontale e verticale condivisi. R039 può scegliere alternative motivate.

## R021 — Soppressione dei riferimenti cartesiani ridondanti

Se primitiva e asse radiale/diametrale identificano già il centro del foro, rimuovere le croci cartesiane duplicate. Non creare assi aggiuntivi per lamature o svasature concentriche. Non applicare come divieto assoluto di croci nei pattern polari: R039 prevale per il trilobato.

Accettazione: Nessuna tripla rappresentazione locale nella disposizione polare a quattro fori; croci conservate dove previste dal riferimento.

## R022 — Ambito geometrico degli assi

Associare ogni asse a una funzione: foro, gruppo concentrico pertinente, coppia diametrale, simmetria locale o globale. Non includere automaticamente il diametro massimo di tutte le circonferenze concentriche. Calcolare l'intervallo in base all'ambito selezionato.

Accettazione: Secondo caso: assi centrali TOP limitati al foro pertinente; BOTTOM assi ortogonali più contenuti rispetto alle diagonali dei fori periferici.

## R023 — Pattern distinti delle linee

Usare linea continua per contorni visibili; tratteggio a segmenti per spigoli nascosti; tratto lungo/corto per assi e primitive; continua sottile per raccordi tangenti significativi. Definire passo e spessore in unità grafiche della tavola, senza confondere stile con geometria. Coordinare fase e scala con R004/R009.

Accettazione: Nessuna confusione fra linea nascosta e asse in monocromia; pattern leggibile a scale differenti.

## R024 — Spigoli distinti e ravvicinati

Separare coincidenza geometrica reale, errore numerico e distanza fisica piccola. Per circonferenze concentriche confrontare abs(R1−R2) con una tolleranza geometrica compatibile con la B-Rep. Conservare entrambi i contorni se distinti e da rappresentare; non usare distanza in pixel per eliminarli.

Accettazione: Doppio contorno della flangia e dei raccordi conservato se confermato dal modello; zoom non cambia il numero di entità geometriche.

## R025 — Visibilità parziale degli spigoli

Per ogni curva parametrica gamma(t), t in [a,b], calcolare gli intervalli visibili e nascosti separatamente. Determinare i punti di cambio visibilità con precisione coerente con la geometria, anche per archi, ellissi e spline. Gestire le coincidenze tramite R011.

Accettazione: Foro parzialmente coperto da flangia: porzione esposta continua e porzione occlusa classificata correttamente, non intera curva visibile/nascosta.

## R026 — Centri di geometrie parzialmente occluse

Recuperare centro, raggio e asse dalla curva/superficie CAD originaria anche se è visibile un solo arco. Non usare il centro del bounding box dell'arco. Generare i riferimenti pertinenti se la feature è riconoscibile; R013 governa quelle interamente nascoste.

Accettazione: Centro del foro invariato al variare dell'occlusione; nessuna croce spostata.

## R027 — Linee di nervature e raccordi

Classificare contorni di nervature, spigoli vivi, transizioni tangenti, cuciture e artefatti mediante topologia e geometria 3D. Rappresentare visibili/nascosti secondo classificazione; conservare transizioni significative sottili secondo R035. Non eliminare segmenti solo per la loro lunghezza.

Accettazione: I tratti isolati del fusto del secondo caso vengono verificati; i raccordi reali restano, gli artefatti scompaiono.

## R028 — Intersezioni multiple degli assi

Quando più di due direzioni convergono, garantire almeno due tratti non paralleli effettivamente disegnati al centro. Regolare la fase degli assi secondari; è ammessa una breve lacuna locale al centro per ridurre addensamento, senza perdere la direzione né i riferimenti ai fori periferici.

Accettazione: Nel BOTTOM del secondo caso il centro resta riconoscibile pur con quattro direzioni. Eccezione esplicita a R004/R009 per il centro multiplo.

## Regole R030–R050

## R030 — Riferimento geometrico del componente

Definire l'orientamento prima della proiezione: assi STEP per riprodurre i PDF, riferimento selezionato dall'utente, oppure modalità automatica già prevista. Non forzare l'orientamento di un singolo esempio su tutti i solidi. Conservare e registrare il riferimento utilizzato. È distinto da R029, che resta esclusa.

Accettazione: Forcella con prospetto 137×60 mm; trilobato 75,5×80,95 mm; disco con scarichi orientati come il PDF quando si usano i riferimenti STEP.

## R031 — Propagazione dell'orientamento

Applicare la stessa trasformazione rigida a tutte le direzioni di osservazione e ai riferimenti locali delle sei viste. Per una rotazione Q, trasformare coerentemente l'intera terna. Mantenere allineamenti, scala comune e convenzione di disposizione selezionata. Non ruotare indipendentemente una vista per adattarla a un'immagine.

Accettazione: Nel primo diedro: BOTTOM sopra FRONT, TOP sotto, RIGHT a sinistra, LEFT a destra; lobo isolato a destra nel prospetto del trilobato e a sinistra nel posteriore.

## R032 — Conservazione della silhouette

Calcolare il limite della regione occupata dalla proiezione del solido S, cioè boundary(proj_d(S)), oltre ai contorni interni pertinenti. Includere spigoli e contorni apparenti generati dalle superfici, anche senza edge B-Rep esplicito. Per superfici regolari le curve candidate soddisfano n(P)·d=0; verificarne visibilità, degenerazioni, bordi e adiacenza. Non confondere il contorno dell'impronta con tutti i contorni interni visibili.

Accettazione: Occhiello della forcella e bordo esterno del disco continui ove il modello lo impone; nessun vuoto artificiale, nessuna chiusura di uno scarico realmente passante.

## R033 — Chiusura delle aperture

Costruire un grafo di curve proiettate per contorno: estremi, adiacenze, provenienza e intervalli di visibilità. Verificare la chiusura delle aperture completamente visibili; ammettere contorni aperti per cave comunicanti con l'esterno o parti occluse. Recuperare ogni tratto mancante dalla geometria reale, mai aggiungere un segmento arbitrario.

Accettazione: Apertura longitudinale della forcella completa e raccordata; aperture realmente aperte e occluse restano tali.

## R034 — Ricomposizione delle curve frammentate

Per curve consecutive verificare norm(gamma1(b1)−gamma2(a2)) ≤ eps_p; se è attesa tangenzialità, confrontare tangenti orientate secondo la percorrenza con acos(clamp(t1·t2,−1,1)) ≤ eps_theta. Richiedere coerenza di provenienza, classe, supporto e adiacenza; preservare cambi di direzione reali. Riunire gli intervalli validi, non colmare buchi non verificati.

Accettazione: Raccordo interno della forcella senza lacune artificiali; nessun raccordo inventato tra feature vicine ma distinte.

## R035 — Raccordi tangenti significativi

Introdurre una classe separata per limiti tangenti che descrivono raccordi reali. Rappresentarli con linea continua sottile quando visibili nel profilo di riferimento; classificare quelli nascosti secondo il profilo esistente. Escludere cuciture e artefatti, conservare contorni apparenti con la classe prioritaria. La continuità F1 da sola non è motivo di soppressione.

Accettazione: Linee parallele ai bordi e all'apertura della forcella, raccordi degli scarichi del disco, coerenti con i PDF. Prevale sulle interpretazioni soppressive di R010/R027.

## R036 — Geometrie cilindriche interrotte

Identificare superfici cilindriche anche se tagliate da linguette, cave, scarichi o fori intersecanti. Raggruppare facce parziali compatibili per asse, raggio e supporto geometrico; non ricostruire una circonferenza fisica completa se manca materiale. Conservare l'asse della superficie cilindrica originaria.

Accettazione: Foro Ø36 della forcella con sede per linguetta: profilo reale non circolare, asse cilindrico corretto e stabile in viste opposte.

## R037 — Coassialità tra feature fisicamente separate

Per rette L1=P1+t d1 e L2=P2+s d2, con direzioni unitarie, verificare norm(d1×d2) ≤ sin(eps_theta) e norm((P2−P1)×d1) ≤ eps_p. Considerare anche antiparallelismo. Conservare feature distinte e creare gruppo assiale quando geometricamente e funzionalmente pertinente; permettere un asse comune attraverso lo spazio vuoto.

Accettazione: Fori nelle due branche della forcella o pareti del trilobato condividono riferimenti senza duplicazione; non fondere i fori fisici in una sola feature.

## R038 — Pattern circolari di cardinalità arbitraria

Non limitare N ai numeri pari o a 4/6/8. Per pattern regolare theta_i=theta0+2*pi*i/N, verificare residui angolari, raggio, centro significativo, assi paralleli e geometria di supporto; non fissare theta0. Supportare gruppi non uniformi quando vi sono indizi sufficienti di appartenenza a una stessa primitiva. Tre centri non allineati definiscono sempre un cerchio: richiedere evidenza indipendente. Due soli centri richiedono un centro/raggio di riferimento già giustificato.

Accettazione: Trilobato: 3 posizioni a 120° sulla Ø75; disco: 4 sulla Ø44. Nessun pattern polare spurio per tre centri arbitrari.

## R039 — Scelta adattiva degli assi polari

Valutare asse globale, coppie diametrali, radiali locali e croci cartesiane locali. Minimizzare ridondanza mantenendo riconoscibilità. Per il trilobato di riferimento usare croci locali con primitiva, riutilizzando assi coincidenti; per quattro fori cardinali usare assi globali e primitiva, per quattro diagonali usare diametrali se opportuno. Non scegliere esclusivamente in base a N; seguire geometria e profilo.

Accettazione: Riproduzione dei tre schemi di riferimento senza imporre raggi lunghi al trilobato. Prevale su R003/R006/R021 in caso di conflitto.

## R040 — Conteggio di posizioni assiali distinte

Dopo R037, contare le posizioni distinte del pattern nella vista e non il numero delle facce cilindriche o dei fori fisici. Conservare separatamente cardinalità fisica e cardinalità grafica. Raggruppare solo assi verificati, non semplici proiezioni coincidenti senza controllo 3D.

Accettazione: Trilobato: sei fori fisici ipotizzati su due pareti coassiali corrispondono a tre posizioni, una primitiva; il conteggio fisico deve essere verificato sul CAD.

## R041 — Visibilità attraverso aperture e cavità

Per ogni punto candidato P, verificare se il raggio P+t d, t>0, diretto all'osservatore, incontra materiale prima dell'osservatore. Escludere l'autointersezione numerica presso P mediante tolleranza controllata. Usare HLR basato sulla B-Rep o metodo equivalente; calcolare i cambi di visibilità lungo le curve, non solo il centro di feature. Bounding box e profondità media non bastano.

Accettazione: Geometrie interne visibili nello spazio fra pareti del trilobato e attraverso fori passanti; porzioni effettivamente occluse nascoste.

## R042 — Visibilità delle viste opposte

Per direzioni d e −d ricalcolare indipendentemente HLR, contorni apparenti, spigoli e raccordi, usando riferimenti 2D coerenti. Non specchiare semplicemente le linee visibili del prospetto. Proiettare le stesse feature 3D per assi e primitive.

Accettazione: Disco: differenti contorni degli scarichi e delle facce davanti/dietro, primitiva comune correttamente proiettata; forcella: sede per linguetta nella posizione corretta.

## R043 — Lunghezza degli assi longitudinali

In vista longitudinale di una feature cilindrica, calcolare l'intervallo dalla proiezione della profondità assiale effettiva, non dal diametro. L_asse=L_p+2 delta quando l'estensione è simmetrica; delta è sporgenza grafica controllata. Per gruppi coassiali separati includere il vuoto pertinente secondo R037.

Accettazione: Disco spessore 15 mm: assi longitudinali solo leggermente sporgenti; forcella: asse comune attraversa entrambe le branche quando pertinente.

## R044 — Continuità geometrica delle linee nascoste

Mantenere la curva geometrica continua a prescindere dal pattern tratteggiato. Coordinare la fase lungo lunghezza curvilinea tra intervalli contigui compatibili; separare quando cambia visibilità o classe. Non confondere le lacune di rendering con lacune geometriche; non aggiungere tratti mancanti senza recupero dal CAD.

Accettazione: Linee nascoste dei tre componenti complete e coerenti con il PDF foglio 1; nessuna modifica automatica alla loro attivazione (R012 esclusa).

## R045 — Tolleranze separate

Gestire separatamente eps_p (punti), eps_theta (angoli), eps_c (coincidenze curve), eps_v (visibilità), eps_t (topologia), eps_a (approssimazione curve), eps_g (grafica). Le prime dipendono da unità e precisione del modello, l'ultima da scala e risoluzione. Documentare unità, valori, origine e motivazione; non usare un epsilon universale. Evitare fusioni transitive che superano la tolleranza del gruppo.

Accettazione: Due curve distanti 0,3 mm restano distinte quando geometricamente reali, anche a scale ridotte; la sola risoluzione non elimina entità.

## R046 — Conservazione delle curve analitiche

Preservare linee, archi, circonferenze, ellissi e spline quando il kernel lo consente. Una circonferenza proiettata può diventare circonferenza, ellisse o segmento; un segmento può degenerare in punto. Distinguere curva di calcolo da tessellazione grafica. Se l'approssimazione è inevitabile, imporre un errore controllato e registrarlo.

Accettazione: Curve regolari e stabili rispetto allo zoom; misure, intersezioni e assi basati su geometria analitica o approssimazione verificata. Regola preventiva: nessuna prova di poligonalizzazione macroscopica nelle schermate.

## R047 — Priorità della silhouette sul filtraggio tangente

Prima identificare contorni apparenti e visibilità, poi classificare raccordi e spigoli, infine filtrare solo ciò che è ridondante. Nessun tratto tangente che appartiene al contorno apparente può essere eliminato per la sola tangenzialità.

Accettazione: Silhouette e raccordi di chiusura della forcella e del disco rimangono completi. Prevale su R010, R027 e R035 quando una curva ha funzione di silhouette.

## R048 — Verifica incrociata delle viste

Nel riferimento dei PDF con FRONT lungo Y, confrontare larghezza×altezza: FRONT/REAR Lx×Lz, RIGHT/LEFT Ly×Lz, TOP/BOTTOM Lx×Ly. Usare solo geometria fisica per gli ingombri, senza assi, quote o etichette. Verificare corrispondenza di centri, interassi, livelli e spessori mediante trasformazioni note fra viste.

Accettazione: Ingombri nominali dei tre PDF rispettati entro tolleranza documentata; allineamenti tra viste e corrispondenza dei centri verificati numericamente.

## R049 — Provenienza e classificazione persistenti

Ogni porzione proiettata mantiene identificatori della feature, edge se esiste, facce sorgenti, tipo di curva, intervallo parametrico, geometria 2D, visibilità, stato di coincidenza, categoria semantica e stile. La silhouette può derivare da facce senza edge esplicito. Non distruggere provenienza quando si divide, unifica o sopprime graficamente una curva.

Accettazione: Una feature con più intervalli di visibilità conserva un centro e un riferimento originario; diagnostica permette di risalire al CAD.

## R050 — Primitive indipendenti dal materiale

Generare primitive e assi come riferimenti ausiliari, fuori dall'HLR degli spigoli fisici. Permettere che attraversino vuoti, aperture, regioni esterne al contorno locale e superfici diverse. La primitiva è completa geometricamente; applicare solo le soppressioni grafiche locali previste da R011 e il pattern R009.

Accettazione: Trilobato: primitiva Ø75 continua come entità, anche fuori dal profilo trilobato; asse coassiale continua attraverso il vuoto.

# 4. Gerarchia e algoritmo operativo

## 4.1 Risoluzione esplicita dei conflitti

| Regole coinvolte | Decisione di integrazione |
| --- | --- |
| R002/R005 vs R019/R038 | Non ogni insieme conciclico è polare. Prima valutare contesto 3D, simmetria, supporto e centro significativo; poi generare la primitiva. |
| R003/R006/R021 vs R020/R039 | Scegliere riferimenti adattivi: assi globali o diametrali se pertinenti; croci locali con primitiva nel caso trilobato; radiali locali negli altri casi idonei. |
| R004/R009 vs R028 | Ai centri ordinari garantire intersezione effettiva; al centro multiplo due direzioni non parallele bastano, con eventuali lacune secondarie. |
| R007/R008 vs R022/R037/R043 | Unire e dimensionare per ambito funzionale. Attraversare vuoti solo per gruppi assiali correlati, non per allineamento accidentale. |
| R010/R027 vs R032/R035/R047 | La silhouette e le aperture effettive prevalgono sul filtro tangente. Raccordi reali significativi sottili; artefatti e cuciture senza significato eliminati. |
| R011/R024/R045 | Coincidenza verificata in unità geometriche; vicinanza grafica non basta. Risolvere sovrapposizioni solo sugli intervalli coincidenti. |
| R013/R044/R050 | HLR calcola i nascosti fisici, non occlude i riferimenti ausiliari. La scelta di mostrare i nascosti resta quella esistente. |
| R016 vs R014/R015 escluse | Tratteggiare soltanto sezioni già richieste/supportate, senza creare nuove procedure di scelta o annotazione. |

# 4.2 Pipeline raccomandata

## 0. Inventario e baseline

Mappare import STEP, kernel, unità, HLR, proiezioni, classificazione, assi, stili, export. Conservare output e test dei cinque casi prima di modificare.

## 1. Riferimento

R030/R031: scegliere terna coerente, direzioni e disposizione. Salvare trasformazione e scala; non toccare la telecamera.

## 2. Analisi B-Rep

R036/R037/R045/R046/R049: riconoscere facce cilindriche, coniche, raccordi, topologia, assi, gruppi; preservare geometrie e identificativi.

## 3. Proiezione e HLR

R025/R032/R041/R042: proiettare edge, silhouette da facce, individuare intervalli visibili/nascosti per ogni direzione.

## 4. Contorni e priorità

R010/R011/R024/R027/R033–R035/R044/R047: ricomporre, controllare chiusure, conservare distinti, classificare raccordi, risolvere coincidenze.

## 5. Pattern di fori

R002/R005/R019/R038/R040: ricavare centri da feature, deduplicare posizioni assiali, riconoscere pattern e risolvere ambiguità.

## 6. Riferimenti ausiliari

R001/R003/R006–R008/R013/R020–R022/R026/R039/R043/R050: creare assi, primitive, unificare e calcolare ambito, senza HLR fisico.

## 7. Stile

R004/R009/R017/R023/R028: calcolare fase, tipo, spessore e profili. R011 risolve anche coincidenze con gli ausiliari. Applicare stile a valle.

## 8. Verifica e moduli

R016/R018/R048: verificare ingombri, coerenza, quote/nomi opzionali, sezioni esistenti. Esportare report diagnostico e risultati di regressione.

# 4.3 Pseudocodice di riferimento

La seguente sequenza è indicativa; non implica che questi nomi di funzioni siano presenti nel progetto.

```
model = import_existing_step_or_cad()
ref = resolve_reference(model, user_reference, existing_mode)
tol = derive_tolerances(model.units, kernel_precision, scale)
features = analyze_brep(model, tol)
axial_groups = group_verified_coaxial_features(features, tol)
for view in orthogonal_views(ref):
    candidates = project_edges_and_face_silhouettes(model, view)
    intervals = compute_HLR(candidates, model, view, tol)
    contours = rebuild_verified_contours(intervals, tol)
    validate_projected_footprint_and_openings(contours, model, view)
    physical = classify_and_filter(contours, preserve_silhouette=True)
    positions = projected_distinct_axial_positions(axial_groups, view)
    patterns = recognize_supported_patterns(positions, features, tol)
    refs = build_adaptive_centerlines_and_PCD(patterns, features, view)
    refs = merge_and_size_by_functional_scope(refs, tol)
    all_curves = resolve_interval_coincidences(physical, refs, tol)
    styles = assign_styles_and_optimize_dash_phase(all_curves, scale)
    render_using_existing_visibility_settings(styles)
validate_cross_view_dimensions_and_alignment()
run_regression_tests_and_report()
```

Non interpolare una curva mancante soltanto per chiudere un contorno; se il recupero dal CAD non riesce, emettere un errore diagnostico. Non ricavare i centri da tratti visibili frammentati. Non usare la geometria di un modello ideale come sostituto della geometria di input.

# 5. Modello dati e diagnostica

## 5.1 Struttura minima consigliata

| Entità / campi | Contenuto |
| --- | --- |
| Model / View | Unità, riferimento STEP, trasformazione, direzione osservatore, base 2D, scala, schema di disposizione, identificativo vista. |
| Feature | ID, facce sorgenti, tipo, asse 3D, centro/raggio se pertinente, profondità, gruppo assiale, geometria di supporto, grado di certezza del riconoscimento. |
| ProjectedCurve | ID, sourceEdgeId opzionale, sourceFaceIds, featureId o lista di provenienze, tipo curva, geometria 2D, intervallo parametrico e lunghezza d’arco, visibilità, coincidenza, categoria semantica. |
| ReferenceEntity | ID, tipo (asse/PCD/croce), gruppo, centro, raggio, direzione, ambito, intervallo, punti vincolanti, regole applicate. |
| Style | Profilo, classe linea, colore, spessore, pattern lungo/corto, passo, fase, soppressioni locali, unità grafiche. |
| Diagnostics | Regola applicata, feature/curve coinvolte, residui, tolleranza, motivazione, esito (OK/FAIL/DA VERIFICARE), eventuale fallback. |

## 5.2 Tolleranze e unità

Separare tolleranze lineari in mm o unità modello, angolari in radianti e grafiche in mm sulla tavola (o pixel convertiti solo per il rendering). Definire eps_p, eps_theta, eps_c, eps_v, eps_t, eps_a, eps_g secondo R045. Non sono stati stabiliti valori numerici universali: ricavarli dalle precisioni del kernel e dal modello, documentare i valori usati e verificare modelli a scale differenti. La sporgenza delta degli assi è un parametro grafico da calibrare, non una distanza fissa arbitraria nel modello.

## 5.3 Diagnostica obbligatoria di sviluppo

Per ogni vista registrare conteggi per classe, contorni non chiusi inattesi, intervalli di visibilità, gruppi assiali, primitive candidate accettate/rifiutate con motivazione, curve eliminate e provenienza. Rendere distinguibile un errore di proiezione da un problema di stile. I nomi dei campi sono proposti, non vincolanti.

# 6. Collaudo e consegna

## 6.1 Sequenza delle priorità

| Priorità | Intervento e verifiche |
| --- | --- |
| P0 – critica | R032, R033, R034, R047: silhouette, aperture, ricomposizione e precedenze; R041: visibilità attraverso vuoti. |
| P1 – alta | R030/R031/R048: normalizzare orientamento prima dei confronti; R035/R024/R045: raccordi, contorni distinti e tolleranze; R038/R039/R019: primitive e assi adattivi. |
| P2 – completamento | R037/R040/R043/R050: assi e gruppi separati; R004/R009/R023/R028: pattern e leggibilità; altre regole attive da integrare senza regressioni. |

La normalizzazione dell’orientamento è un prerequisito dei test di confronto, anche se la correzione della silhouette ha priorità funzionale maggiore.

## 6.2 Protocollo di test

Usare i modelli CAD originali corrispondenti alle tavole. Congelare prima dell’intervento le schermate, le configurazioni e gli output vettoriali se disponibili. Confrontare viste geometricamente equivalenti, stessa scala e stesso profilo; verificare separatamente il foglio 1 con nascosti e il foglio 2 con soli visibili. Non imporre una politica automatica di attivazione dei nascosti. Verificare numericamente ingombri, interassi, diametri, posizioni assiali, lunghezze e continuità. Il confronto grafico deve tenere conto della differenza di spessore, risoluzione e tratteggio.

## 6.3 Criteri di rilascio

Ogni regola R001–R050 attiva deve avere esito OK, FAIL oppure DA VERIFICARE motivato, con riferimenti ai test. Un FAIL su silhouette, apertura o visibilità reale impedisce di considerare il motore conforme al riferimento. Non dichiarare superato un test non eseguito. Preservare le funzionalità pregresse e documentare eventuali incompatibilità con il kernel.

# 6.4 Matrice dei test di regressione

| ID | Input e controllo | Esito atteso |
| --- | --- | --- |
| T01 | Caso A: flange differenti, fori concentrici e misti | Primitiva comune quando verificata; nessun asse duplicato; R001–R009, R039. |
| T02 | Caso B: BOTTOM con fori diagonali | Primitiva, diametrali condivisi, niente croci ridondanti; R020/R021/R028. |
| T03 | Caso B: TOP con fori agli angoli | Croci locali, nessuna primitiva spuria; R019. |
| T04 | Caso B: foro parzialmente occluso | Centro corretto, arco visibile e intervalli nascosti coerenti; R025/R026. |
| T05 | Forcella: silhouette, apertura e raccordi | Nessuna lacuna ingiustificata; raccordi sottili presenti; R032–R035/R047. |
| T06 | Forcella: linguetta e fori estremi | Asse originale, profilo reale, coassialità verificata; R036/R037. |
| T07 | Trilobato: pattern dispari e pareti | Ø75, tre posizioni a 120°, croci, primitiva esterna al materiale; R038–R041/R050. |
| T08 | Disco: scarichi e facce opposte | Ø65, Ø44, quattro Ø7, raccordi e HLR indipendente; R032/R035/R042. |
| T09 | Disco: asse longitudinale | Sporgenza moderata oltre spessore 15; R043. |
| T10 | Tutti: orientamento e dimensioni | Corrispondenza STEP e allineamenti, R030/R031/R048. |
| T11 | Zoom/scala e stili | Geometria invariata; curve distinte e pattern leggibile; R017/R023/R024/R045/R046. |
| T12 | Nascosti e coincidenze | Continuità geometrica e precedenza, senza cambiare controlli; R011/R044. |

# 6.5 Test sintetici aggiuntivi e output richiesto

| ID | Caso limite | Esito atteso |
| --- | --- | --- |
| T13 | Tre fori non allineati senza centro/supporto significativo | Nessuna primitiva automatica basata sul solo fit; R038. |
| T14 | Due fori coassiali su pareti separate; due fori solo apparentemente coincidenti | Un gruppo solo per coassialità verificata, non per coincidenza 2D; R037/R040. |
| T15 | Due spigoli molto vicini ma distinti; due realmente coincidenti | Conservare i primi, unificare i secondi; R011/R024/R045. |
| T16 | Apertura realmente aperta; apertura interamente visibile e chiusa | Non inventare chiusure; recuperare contorno completo ove reale; R033. |
| T17 | Profilo sezione esistente con foro e nervatura | Tratteggio solo materiale pertinente; nessuna nuova scelta automatica di piano/traccia; R016. |
| T18 | Quote, etichette, stile diagnostico | Commutazione senza modifica geometrica; R017/R018. |
| T19 | Asse concorrente multiplo e primitiva chiusa | Intersezioni significative, fase coordinata e nessun addensamento eccessivo; R004/R009/R028. |
| T20 | Segmento corto vero e segmento spurio | Conservare il reale, eliminare l’artefatto con motivazione; R010/R027/R035. |

## Consegna richiesta all’AI sviluppatrice

Fornire una versione integrata del progetto con modifiche tracciabili, una tabella regola → modulo/funzione → test → esito, l’elenco dei parametri e tolleranze adottati, le tavole rigenerate dei cinque casi quando i relativi CAD sono disponibili, i confronti prima/dopo e i limiti residui. Se il CAD originale non è disponibile, non ricostruirlo arbitrariamente da screenshot per dichiarare i test superati. Non modificare i file di riferimento.

Formato consigliato del log: ID regola | vista | ID feature/curva | operazione | residuo/tolleranza | risultato | motivazione.

# A.1  /  Caso A – tavola ideale

Riferimento originale: image(20261202-213323).png.

Riferimento visivo: image(20261202-213323).png

# A.2  /  Caso A – sistema

Proiezioni generate: image(20261202-214029).png. Confrontare primitive, assi e raccordi.

Riferimento visivo: image(20261202-214029).png

# A.3  /  Caso B – tavola ideale

Riferimento originale: media_1795638471157_b503d85d.jpg.

Riferimento visivo: media_1795638471157_b503d85d.jpg

# A.4  /  Caso B – sistema

RIGHT e FRONT: controllare occlusioni, nervature e raccordi. FRONT non è una sezione.

Riferimento visivo: image(20261202-214907).png

Riferimento visivo: image(20261202-214931).png

# A.5  /  Caso B – sistema

TOP e LEFT: disposizioni rettangolari, centri locali, geometrie concentriche.

Riferimento visivo: image(20261202-214938).png

Riferimento visivo: image(20261202-214957).png

# A.6  /  Caso B – sistema

BOTTOM: assi diametrali, croci ridondanti e primitiva.

Riferimento visivo: image(20261202-215012).png

# A.7  /  Caso C – PDF foglio 1

Componente_1_proiezioni.pdf, pagina 1. Proiezioni ortogonali nel primo diedro.

Riferimento visivo: Componente_1_proiezioni.pdf, pagina 1 (non occorre un PNG separato).

# A.8  /  Caso C – PDF foglio 2

Componente_1_proiezioni.pdf, pagina 2. Assonometrie e dettagli con soli spigoli visibili.

Riferimento visivo: Componente_1_proiezioni.pdf, pagina 2 (non occorre un PNG separato).

# A.9  /  Caso C – sistema

Schermata originale image(20261202-222853).png. Confrontare a parità di riferimento geometrico.

Riferimento visivo: image(20261202-222853).png

# A.10  /  Caso D – PDF foglio 1

Componente_2_proiezioni.pdf, pagina 1. Proiezioni ortogonali nel primo diedro.

Riferimento visivo: Componente_2_proiezioni.pdf, pagina 1 (non occorre un PNG separato).

# A.11  /  Caso D – PDF foglio 2

Componente_2_proiezioni.pdf, pagina 2. Assonometrie e dettagli con soli spigoli visibili.

Riferimento visivo: Componente_2_proiezioni.pdf, pagina 2 (non occorre un PNG separato).

# A.12  /  Caso D – sistema

Schermata originale image(20261202-223058).png. Confrontare a parità di riferimento geometrico.

Riferimento visivo: image(20261202-223058).png

# A.13  /  Caso E – PDF foglio 1

Componente_3_proiezioni.pdf, pagina 1. Proiezioni ortogonali nel primo diedro.

Riferimento visivo: Componente_3_proiezioni.pdf, pagina 1 (non occorre un PNG separato).

# A.14  /  Caso E – PDF foglio 2

Componente_3_proiezioni.pdf, pagina 2. Assonometrie e dettagli con soli spigoli visibili.

Riferimento visivo: Componente_3_proiezioni.pdf, pagina 2 (non occorre un PNG separato).

# A.15  /  Caso E – sistema

Schermata originale image(20261202-223151).png. Confrontare a parità di riferimento geometrico.

Riferimento visivo: image(20261202-223151).png

## PARTE VIII — Stato aggiornato delle cinque tavole dopo il primo intervento e limiti dell'audit

Le schermate più recenti, da allegare insieme agli originali, mostrano progressi e regressioni. I nomi delle immagini aggiornate devono essere associati mediante contenuto visivo, non dedotti dall'ordine dei file. Il confronto deve avvenire a parità di orientamento e opzioni. Le differenze di stile, quote e linee nascoste non sono automaticamente errori geometrici.

| Caso | Risultato attuale osservato | Risultato vincolante |
|---|---|---|
| A – doppia flangia | PCD nella LEFT ma assente nella RIGHT, croci locali da coordinare; profili longitudinali generalmente presenti | PCD comune per gruppi pertinenti anche con diametri misti; conservare distinzione delle feature; assi funzionali e raccordi coerenti |
| B – corpo valvola verticale | PCD e diagonali in BOTTOM, croci sovrapposte; interruzioni su fusto e raccordi; anelli incompleti in TOP; possibile PCD spurio su quadrangolare LEFT. Sezione principale leggibile | Ripristinare contorni e anelli; assi non ridondanti; no PCD spurio; conservare e verificare sezione A-A |
| C – forcella | Occhiello principale e apertura migliorati; linee di raccordo comparse ma lacune in RIGHT/LEFT presso transizioni e raccordo interno; orientamento diverso | Contorni completi nelle viste normalizzate; raccordi sottili solo dove tali, silhouette continua; linguetta e assi veri |
| D – trilobato | PCD presente, ma foro centrale in FRONT/REAR ridotto ad archi disgiunti: regressione P0 | Ripristinare cerchio Ø50 se completo nel CAD, conservare PCD Ø75 e 3 posizioni, visibilità attraverso pareti |
| E – disco | PCD e raccordi comparsi; persistono lacune presso scarichi, asse longitudinale lungo e orientamento diverso | Silhouette Ø65 continua quando l'impronta lo richiede, PCD Ø44, raccordi e differenze delle facce preservati, assi proporzionati allo spessore |

**Input disponibili nello ZIP ispezionato:** nove STEP sotto `validation/dataset/`: `Parallelepipedo+.STEP`, `Cilindro+.STEP`, `Piastra con fori ciechi+.STEP`, `Componente valvola 1.STEP`, `Cubo+.STEP`, `Pezzo a L+.STEP`, `Scala+.STEP`, `pezzo con piano inclinato+.STEP`, `componente valvola 2.STEP`. I tre modelli STEP corrispondenti ai PDF 01/02/03 non sono riconoscibili nominalmente nell'elenco; verificarne l'identità tramite geometria e hash, oppure allegarli separatamente. Non presumere che un PDF sia un modello CAD esatto, né ricostruirlo arbitrariamente per dichiarare il collaudo riuscito.

**Limiti:** l'audit ha riesaminato il codice dello ZIP e i moduli sorgente SolidCraft alla revisione indicata; non costituisce esecuzione della migrazione, compilazione del kernel Rust/OCCT o collaudo comparativo end-to-end dei cinque STEP. I riferimenti di riga sono legati ai file letti. Le cause specifiche delle lacune visive devono essere confermate mediante log per stadio, non solo dalla correlazione tra un filtro sospetto e un'immagine. I target di performance sono proposti da validare; i valori universali delle tolleranze non sono imposti. Le fonti documentali e le tavole non costituiscono attestazione di conformità normativa formale. Non è stato modificato lo ZIP originale. Non dichiarare che tutte le geometrie possibili sono supportate: documentare ambito, errori, fallback e accuratezza.

## PARTE IX — Revisione 3.0: specifiche di chiusura e condizioni vincolanti

Questa parte integra e precisa tutte le precedenti, senza aggiungere regole R né reintrodurre R012, R014, R015 o R029. I gate di processo sono F0–F8; i test G01–G33 e T01–T20 sono identificativi distinti. I test supplementari Q01–Q24 di seguito sono anch'essi obbligatori quando applicabili. Non considerare equivalenti un piano scritto, una funzione presente nel repository e un risultato realmente verificato. Il termine «definitivo» indica un rilascio qualificato per un perimetro di input dichiarato, non una dimostrazione di infallibilità universale.

### 25. Audit della specifica e decisioni da non lasciare implicite

| Area riesaminata | Lacuna della Rev. 2.0 | Decisione vincolante della Rev. 3.0 |
|---|---|---|
| I – mandato | Manca una prova preliminare dell'ambiente finale | F0 include verifica delle toolchain, disponibilità del processo/servizio/WASM e build di produzione |
| II – sorgenti | Rischio di copiare file isolati o assumere supporto universale | Commit fissato, manifest e build effettiva; mantenere provenienza e limitazioni del codice riutilizzato |
| III – audit | Un filtro sospetto non identifica da solo il punto di perdita di una curva | Trace per stadio, riproduzione dei quattro bug, test contro sorgente originale prima e dopo |
| IV – backend | Stato globale backend insufficiente per risultati misti; ownership/cancellazione incompleti | Accuratezza, visibilità, provenienza e backend per tratto; contratto IPC e lifecycle espliciti |
| V – drafting | Ambiguità dei pattern e policy di fase non completamente deterministiche | Vincoli per pattern, tie-break riproducibili, test invarianti per rotazioni e ordine input |
| VI – collaudo | Rischio di circolarità nel validatore; benchmark non uniformi; nessun gate numerico per errori ignoti | Oracle indipendente, misure cold/warm, esiti a tre stati per verifiche, qualificazione per input |
| VII – regole | Conflitti già trattati, ma schema di tracciabilità non precompilato; nomi immagini derivati | Matrice iniziale regola/test e precedenze; allegare PDF originali, non PNG ipotetici |
| VIII – casi | Tre STEP non identificati con certezza | Non considerare completo il collaudo senza i modelli esatti, registrarli nel manifest |

### 26. Gate F0/F1: compatibilità concreta con Google AI Studio e distribuzione

La [documentazione ufficiale di Google AI Studio Build](https://ai.google.dev/gemini-api/docs/aistudio-build-mode) descrive un ambiente web full-stack con server Node.js e pacchetti npm; non attesta che una specifica toolchain Rust, C++ o Python/OCP sia disponibile nel progetto. Consultare anche [Cloud Run – contratti del container](https://cloud.google.com/run/docs/container-contract) se si sceglie un servizio containerizzato. Non aggiungere dipendenze Gemini al motore CAD: il calcolo deve essere deterministico e non richiedere un modello generativo o una chiave AI per ogni proiezione.

Prima di modificare la UI, eseguire un probe di ambiente (versione Node/npm, OS/architettura, risorse, supporto WASM, possibilità di compilazione/esecuzione di un worker nativo, connettività autorizzata verso un servizio CAD, limiti richiesta e memoria). Produrre log, non soltanto un elenco delle versioni desiderate. Scegliere UNO dei profili seguenti per il rilascio, con alternativa motivata:

- **Nativo locale/container**: Node/Express conserva la UI e chiama un worker Rust SolidCore o un servizio OCCT. Compilare la stessa revisione in CI o ambiente locale; verificare librerie dinamiche, OS/arch, protocollo, licenze e artefatti. Non richiedere compilatore sulla macchina finale se si distribuisce un binario già compilato. Per un worker locale non usare shell con stringhe concatenate.
- **WASM**: usare un modulo effettivamente compilato da SolidCore o un binding OCCT che esporti le classi e i metodi HLR necessari. Il test non si limita a importare il pacchetto: import STEP → record/shape → prepare → HLR → curva/visibilità → sezione. Verificare memoria, cancellazione e supporto thread del runtime. Se un percorso multi-thread non è disponibile, misurare il single-thread e non simulare la presenza di parallelismo.
- **Servizio geometrico separato**: se Build non esegue il kernel, mantenere il server Node come client autenticato di un servizio CAD realmente implementato, distribuibile separatamente. Fornire container/Dockerfile e istruzioni di avvio, URL configurabile lato server e health/versione. Nessuna chiamata a URL inventati o uso di un servizio non autorizzato; nessun invio di STEP a terzi senza consenso. I costi eventuali di deploy vanno dichiarati. Un frontend che funziona soltanto con un server non consegnato è incompleto.

Verifica F1 su ambiente pulito: installazione con lockfile, compilazione, avvio processo di produzione (non solo Vite dev), smoke test, STEP sintetico con foro passante, sei viste, esportazione vettoriale e sezione esistente. Per SolidCore verificare manifest del workspace `solidcore/`, dipendenze transitivamente utilizzate, versione Rust richiesta, import delle pcurve/trim e conversione record. Per OCCT verificare sequenza Add → Projector → Update → Hide → estrazione delle categorie mediante HLRBRep_HLRToShape (firme dell'effettivo binding). [Documentazione HLRBRep_Algo](https://www.occt3d.com/dev/doc/refman/html/class_h_l_r_b_rep___algo.html), [HLRBRep_HLRToShape](https://www.occt3d.com/dev/doc/refman/html/class_h_l_r_b_rep___h_l_r_to_shape.html). Verificare che l'estrazione in 2D o in 3D sia trattata correttamente, evitando doppia proiezione e inversione di orientamento. Per ogni categoria conservare il significato semantico; non sovrapporre VCompound, Rg1/RgN e outline senza controlli di copertura.

Il `package.json` originale non contiene un comando test. Aggiungere script di build server e client, test e smoke riproducibili; preferire compilazione TypeScript o runner con versione bloccata alla dipendenza implicita da `node server.ts`. Registrare `engines`, lockfile npm e Cargo.lock o requirements lock a seconda della scelta, checksum del binario, revisione sorgente. Includere tutto ciò che è necessario per una installazione pulita. Non cambiare libreria CAD o commit in mezzo al collaudo senza invalidare i golden e registrare la modifica.

### 27. Contratto del backend: protocollo, identità, qualità e provenance

Separare le fasi IMPORT, PREPARE, PROJECT, SECTION, MESH, RELEASE. Le seguenti sono operazioni logiche: non obbligano a cambiare gli endpoint v2 esistenti. Definire uno schema JSON versionato (o binario documentato) con requestId, sessionId autorizzato, modelRevision, frame, options, timeout/budget, unità, schemaVersion e engineVersion. Usare bytes o trasferimento controllato per STEP; imporre limiti prima della decodifica base64, evitare doppie copie e distinguere dimensione codificata da decodificata. Protocollo IPC locale con framing per messaggi e stderr separato; per HTTP risposte strutturate, limiti di payload e codici errore. Non accettare riferimenti a percorsi arbitrari della macchina dal browser. Distinguere le risposte COMPLETE, PARTIAL, UNSUPPORTED, CANCELLED, ERROR. Ogni response parziale elenca intervalli/facce non trattati; non riempirli con dati fittizi.

Il DTO del §10 deve essere esteso: `geometryBackend` a livello di corpo, track e piece (SOLIDCORE/OCCT/MESH); `visibilityBackend` distinto se il test di occlusione usa altra rappresentazione; `sourceRefs[]` per provenienza multipla, `parameterMap` per intervalli della sorgente e della geometria di uscita, `coverageIntervals[]` con identificativo del vincitore e motivo. Un `ProjectionQuality` aggregato deve ammettere `MIXED` come backend effettivo, non attribuire tutta una vista al backend primario quando contiene fallback. Aggiungere `visibilityEvidence` e `validationStatus: NOT_RUN | PASS | FAIL | INCONCLUSIVE`, separato dalla qualità geometrica e dalla visibilità. Un boolean `validated` da solo non è sufficiente; se mantenuto per compatibilità è derivato dal report e true soltanto se tutti i controlli obbligatori sono PASS. `ANALYTIC` non significa zero errore numerico, `BOUNDED` richiede un bound dimostrabile, `SAMPLED` non è un bound. Un fit circolare o NURBS può essere accettato come supporto analitico soltanto se equivalente entro precisione verificata e con provenienza; non promuovere automaticamente una polyline a cerchio.

I parametri possono essere periodici, decrescenti o con più span; non presupporre che uno stesso `t` valga prima e dopo il mapping. Definire orientamento, chiusura, dominio e unità per tutte le curve. Per archi ellittici specificare che i vettori `a,b` sono semiassi orientati, non punti assoluti. Per spline definire convenzione di nodi completa e pesi, periodicità, molteplicità e intervallo; verificare coerenza prima di valutare. Per B-Rep valida ma con fonte HLR non riconducibile a uno spigolo unico, conservare riferimenti possibili o provenienza non risolta, senza inventare ID.

**Regola per il fallback misto:** SolidCraft distingue corpi non trattabili e split edge; il suo adattatore gestisce anche casi di occlusione da mesh davanti ad altri corpi (S11–S12). Non concatenare semplicemente risultati HLR di due backend per corpi sovrapposti. La visibilità deve considerare tutti i corpi della scena con placements corretti. Se il backend alternativo può elaborare l'intera scena, preferire una singola elaborazione coerente; altrimenti calcolare l'occlusione incrociata con limiti dichiarati e qualificare `UNCERTAIN` dove non risolta. Se ciò incide su una curva obbligatoria di un modello di rilascio, il test resta FAIL/INCONCLUSIVE. Una proiezione definitiva non può passare se la sua geometria critica proviene da un fallback mesh non qualificato. Conservare possibilità di preview e diagnostica; non cancellare i risultati parziali utili, ma non etichettarli come definitivi conformi. Mantenere invarianti le impostazioni utente sulle linee nascoste.

### 28. Trace per stadio e validazione indipendente della geometria

Per ogni vista registrare almeno sei snapshot: A = curve candidate originali e silhouette; B = output HLR completo inclusi hidden/uncertain; C = copertura/dedup; D = classificazione e selezione grafica; E = scena con annotazioni; F = export decodificato. Ogni evento di split/merge/omissione registra sourceRef, dominio prima/dopo, regola, tolleranza, evidenza e risultato. Se un arco scompare tra B e C, il problema non va attribuito all'import STEP senza prova. Per ciascun tratto atteso assente cercare in A–F e indicare il primo stadio in cui la copertura si perde. Per la flangia trilobata misurare la copertura angolare del foro Ø50 prima e dopo `resolveCurves` e `interpretViewCurves`; per forcella e disco tracciare i tratti di silhouette attesi. Riprodurre i quattro test precedenti con il codice originale e salvare l'output effettivo; poi rieseguirli sul nuovo motore senza cambiare l'atteso.

Non utilizzare come unico oracle la stessa funzione che ha prodotto il risultato. Il validatore deve acquisire aspettative da (1) primitive sintetiche con soluzione analitica indipendente, (2) geometria e topologia sorgente, (3) confronto differenziale con un kernel realmente indipendente quando disponibile, (4) tavole ideali per convenzioni di disegno. L'unione triangoli proiettati è un controllo approssimato: scegliere due risoluzioni e raffinare nelle zone discrepanti; non dichiarare una silhouette certificata soltanto perché due discretizzazioni coincidono. Una mesh non è oracle esatto e un secondo algoritmo basato sullo stesso output filtrato non è indipendente. Per aperture cieche, intersezioni e raccordi interni che non appartengono alla frontiera dell'impronta, ricavare gli attesi da facce/edge e visibilità, non dal solo footprint.

Per ogni curva di riferimento registrare la misura di copertura del supporto e l'intervallo, la classe e l'accuratezza. Confrontare distanze bidirezionali (anche estremi, estremi locali e punti di transizione); mantenere bound di tessellazione separati. Normalizzare modello/placement/frame, non adattare mediante scala o rotazione libera per occultare differenze. Valutare gap rispetto alla tolleranza locale motivata. Tolleranze di accettazione fissate nel manifest PRIMA del confronto, in unità modello e carta, con motivazione e valore per fixture; non aumentare soglie a posteriori per far passare il test. Le misure di pixel sono solo supplementari. Riportare `INCONCLUSIVE` se i dati non consentono di decidere, e non trasformarlo in PASS.

### 29. Determinismo, stabilità del riconoscimento e regole grafiche

Il grafo di feature mantiene separati: faccia cilindrica, foro/perno funzionale, gruppo assiale, posizione del pattern e rappresentazione grafica. Una faccia di supporto periodica può avere molte cuciture ma un solo centro pertinente. Un gruppo assiale può contenere più feature fisiche; evitare deduplicazione transitiva oltre la tolleranza. Verificare la distanza di ciascun membro rispetto a un rappresentante coerente e, in caso ambiguo, a tutti i membri necessari. Per pattern polari distinguere identificazione geometrica da intenzione progettuale: un STEP senza storia non prova il design intent. Applicare una precedenza documentata: evidenza CAD esplicita, supporto locale e simmetrie indipendenti, residui geometrici, leggibilità secondo regole. In caso di conflitto realmente non risolvibile, mantenere croci locali appropriate e indicare pattern incerto; non inventare una primitiva. Nei cinque esempi qualificati, le decisioni richieste devono essere provate con i CAD e tavole.

Il planner degli assi deve usare vincoli duri: centri pertinenti individuati da due riferimenti non paralleli, coassialità reale, nessun asse duplicato, nessuna PCD spuria, conservazione della geometria fisica e priorità R011. Tra soluzioni valide minimizzare ridondanza e lunghezza non funzionale, preferire riferimenti condivisi, applicare le eccezioni R019/R039/R028. In caso di parità scegliere ordine canonico di source IDs e parametri normalizzati; nessun risultato dipendente dall'ordine dei triangoli, delle facce, dei thread o delle mappe. Calcolare fase in carta mediante intervalli di lunghezza curvilinea; dopo clipping mantenere l'offset di fase lungo la curva sorgente, non riavviare ogni frammento a fase zero. Per cerchi chiusi scegliere una fase/periodo compatibile con la cucitura; se i vincoli non sono tutti soddisfacibili mantenere i due riferimenti prioritari e riportare residuo. Distinguere un'interruzione grafica intenzionale (R028) dalla cancellazione di geometria. Le quote non devono leggere bounding box di assi o testi. Per viewport 3D non modificare camera o interazione (R029 esclusa); mappare lo stile esistente al nuovo oggetto scena e verificare che la stessa semantica sia conservata.

### 30. Robustezza concorrente, cache, risorse e sicurezza

Definire lifecycle `model -> prepared -> job leases -> release`: il modello e le risorse native restano vivi finché esiste una lease di job; release idempotente e contabilizzata. Il worker persistente deve avere coda limitata e backpressure; limitare sia numero di job attivi sia thread interni, non moltiplicare 6 viste × core × utenti. Un `AbortSignal` deve arrivare al kernel quando possibile; altrimenti interrompere il worker isolato in sicurezza, invalidare handle e ricostruire solo i dati necessari. Lo stesso calcolo in-flight può avere più sottoscrittori: annullare un singolo utente non annulla il calcolo degli altri; annullare realmente quando non rimangono sottoscrittori. Non pubblicare risultati obsoleti: commit atomico solo se jobId, generazione, modello/frame e configurazione coincidono con la richiesta ancora attiva. In caso di restart del servizio non utilizzare handle della generazione precedente. Scegliere retry solo per errori transitori con budget limitato, mai loop infiniti o retry di input invalidi.

Cache separata per import, prepared, HLR, feature, scena grafica, export. Chiave geometrica canonica con hash bytes, versione backend/schema, configurazione import/repair, placement e frame con precisione sufficiente, opzioni che influenzano HLR. Lo stile e le quote non devono invalidare l'HLR; un cambio di scala richiede al massimo ricampionamento dal vettoriale o raffinamento documentato. Non riutilizzare dati tra utenti non autorizzati; se storage temporaneo, cancellare in scadenza e applicare limiti totali e per sessione. Misurare memoria nativa e WASM, heap Node, RSS e file temporanei, non solo memoria JS. Testare serializzazione sicura, input enorme/malformato/non finito, path traversal, jobId non autorizzato, overload, crash, timeout, shutdown e cleanup. Se esposto in rete, autenticare e autorizzare accesso ai job; non mettere credenziali nel frontend o log. Per Cloud Run o analogo ambiente con più istanze, uno stato in-memory con handle nativi non è automaticamente condiviso: implementare affinity/routing proprietario del job oppure job indipendente autocontenuto e store di risultati autorizzato; testare il profilo scelto, non assumere un solo processo in produzione.

### 31. Benchmark e definizione del rilascio qualificato

Separare quattro scenari: avvio servizio da zero (cold-start runtime), import STEP senza cache, calcolo delle sei viste su modello già importato ma senza cache HLR, richieste warm con prepared/HLR cache. Il target 10 s del §20 riguarda il terzo scenario, non un cache hit. I target 2 s e 300 ms riguardano rispettivamente preview su import già disponibile e cambio stile su geometria già disponibile. Misurare client end-to-end separatamente dal tempo kernel/server, con CPU/RAM, versioni, dimensioni file e numero facce/edge. Distinguere numero di viste e opzioni identiche. Usare almeno 5 cold per esplorazione e almeno 20 misure per stimare p95 di ciascuno scenario di cui si dichiara il p95; se meno, etichettare p95 esplorativo e non qualificato. Misurare anche carico concorrente 1 e N utenti su hardware dichiarato, latenza di cancellazione, CPU, peak RSS e RSS dopo cleanup, numero di handle, cache hit/miss e memoria per cache. Riportare mediane, p95, massimo, numerosità e errori; non eliminare run lenti salvo causa esterna motivata, riportandoli comunque. Verificare nessuna regressione geometrica con ottimizzazione attiva/disattiva; l'uso del backend mesh non può essere conteggiato come raggiungimento del target definitivo. Definire il budget RAM, durata, dimensione massima STEP e concorrenza per ambiente; i valori vanno misurati e dichiarati, non assunti universali. Mancato raggiungimento di un target prestazionale: report FAIL o deviazione approvata esplicitamente dal committente, mai approvazione autonoma del software.

Il rilascio `QUALIFIED` richiede build pulita, percorso B-Rep funzionante e collegato, assenza di errori critici noti, test delle 46 regole effettivamente eseguiti con esito PASS sul perimetro qualificato, test applicabili dei cinque STEP originali e dei casi sintetici, test di sicurezza e prestazioni nei budget concordati. `PARTIAL` se mancano STEP, ambiente o test; `BLOCKED` se il kernel non è disponibile. NON promuovere PARTIAL/BLOCKED a QUALIFIED. L'AI deve comunque consegnare sorgente, log e lavoro effettivo in stato parziale, senza dichiarare risultato finale collaudato. Supporto di input fuori perimetro: restituire diagnostica e, se possibile, preview esplicita; non garantire infallibilità. Ogni nuova build invalida i test relativi ai moduli modificati e deve ripetere la suite di rilascio.

### 32. Test supplementari di chiusura (oltre G01–G33 e T01–T20)

| ID | Test | Condizione verificabile |
|---|---|---|
| Q01 | Build da checkout pulito e lockfile | installazione, build, start produzione e health kernel reale; nessun file implicito |
| Q02 | Traccia A–F sul trilobato e su arco disgiunto | copertura angolare e source IDs prima/dopo; primo stadio di perdita identificato se FAIL |
| Q03 | HLR su due corpi con occlusione incrociata | corretta visibilità su scena comune; backend misto dichiarato per intervallo |
| Q04 | Fallback trim/freeform non risolto | qualità MIXED/UNCERTAIN, nessun falso PASS sul definitivo |
| Q05 | Due spigoli vicini, catena A-B-C transitiva | nessuna fusione impropria oltre bound del gruppo |
| Q06 | Arco oltre 0 rad, negativo, intero, degenere | intervalli corretti e nessuna dedup distruttiva |
| Q07 | Ellisse, spline razionale, curva periodica | mapping, dominio, pesi e accuratezza documentati; nessuna doppia proiezione |
| Q08 | Visibilità su faccia con trim e pcurve periodica | nessuna occlusione da supporto fuori dominio |
| Q09 | Faccia inclinata e pezzo ruotato arbitrariamente | stesso pattern locale, stesso numero di centri; frame coerente |
| Q10 | Permutazione ordine facce e richieste, 1/N thread | risultato canonico deterministico entro bound dichiarato |
| Q11 | Pattern incompleto o ambiguo con 3 punti | evidenza esplicita, nessuna PCD spuria, centri conservati |
| Q12 | Asse/PCD frammentato per sovrapposizione | fase coerente alla ripresa e centri leggibili; raw intatto |
| Q13 | Piccola apertura passante e cavità cieca | validatore indipendente distingue footprint da spigoli interni |
| Q14 | Errore intenzionalmente iniettato nel postprocessore | il validatore rileva arco/gap mancante e impedisce PASS |
| Q15 | Cambio stile/scala con cache | contatore HLR invariato salvo raffinamento giustificato; PDF/SVG/preview coerenti |
| Q16 | Due sottoscrittori dello stesso job, uno annulla | secondo completa; nessuna risorsa liberata prematuramente |
| Q17 | Cambio orientamento mentre job precedente è attivo | risultato obsoleto non pubblicato, UI coerente |
| Q18 | Crash/restart worker, release ripetuto | invalidazione handle, errore strutturato, nessun crash Node, nuova import possibile |
| Q19 | Carico oltre coda/budget | backpressure, errore motivato, servizio sano |
| Q20 | Isolamento utenti, jobId non autorizzati | nessun accesso a modello, export o cache di altri utenti |
| Q21 | File malformato, base64 e payload troppo grandi | rifiuto prima di allocazioni non controllate; nessun leak |
| Q22 | Cold-start/import/cold HLR/warm misurati separatamente | log e numeri ripetibili su macchina dichiarata; target valutati senza scorciatoie |
| Q23 | Ambiente di produzione effettivo e multi-istanza se scelto | routing/ownership verificati, niente perdita dei risultati al cambio istanza non gestito |
| Q24 | Scena di sezione con faccia complanare e foro | taglio reale, hatch solo materiale, originali immutati; nessuna nuova scelta automatica |

### 33. Matrice minima di tracciabilità da completare con risultati reali

La seguente mappa è una base di copertura, non un certificato di conformità. Tutti gli esiti iniziano NOT_RUN. Per ogni riga la consegna deve aggiungere file/funzione modificati, artefatto e log dei test, risultato effettivo, tolleranza misurata e motivazione. I test collegati possono essere ampliati: non basta una singola corrispondenza nominale a un test.

| Regola | Interventi principali | Test minimi | Stato iniziale |
|---|---|---|---|
| R001 | M15–M21 | G14, T01, T14 | NOT_RUN |
| R002 | M17–M19 | G11–G13, T01 | NOT_RUN |
| R003 | M21 | G11, T01, T02 | NOT_RUN |
| R004 | M21, M25–M26 | G16, T19, Q12 | NOT_RUN |
| R005 | M16–M19 | G11, G32, T01 | NOT_RUN |
| R006 | M18, M21 | G12, T03, Q09 | NOT_RUN |
| R007 | M20–M22 | G31, T09 | NOT_RUN |
| R008 | M16, M20 | G04, G14, Q05 | NOT_RUN |
| R009 | M21, M25–M26 | G16, T19, Q12 | NOT_RUN |
| R010 | M04, M09 | G10, T20 | NOT_RUN |
| R011 | M07–M09, M25 | G03, T12 | NOT_RUN |
| R013 | M21, M25 | G22, T12 | NOT_RUN |
| R016 | M24 | G21, T17, Q24 | NOT_RUN |
| R017 | M25–M26 | G22–G23, T18 | NOT_RUN |
| R018 | M25–M26 | G22, T18, Q15 | NOT_RUN |
| R019 | M18 | G12, T03, Q09 | NOT_RUN |
| R020 | M20–M21 | T02, G33 | NOT_RUN |
| R021 | M21 | T02, G33 | NOT_RUN |
| R022 | M20–M22 | G31, T09 | NOT_RUN |
| R023 | M25–M26 | G23, T11, Q12 | NOT_RUN |
| R024 | M07–M08, M22 | G02–G04, T15 | NOT_RUN |
| R025 | M04–M07 | G07–G09, T04 | NOT_RUN |
| R026 | M15–M16 | G15, T04 | NOT_RUN |
| R027 | M04, M09 | G10, T20 | NOT_RUN |
| R028 | M21, M25 | T02, T19, Q12 | NOT_RUN |
| R030 | M23 | G18–G19, T10 | NOT_RUN |
| R031 | M23 | G18–G20, T10 | NOT_RUN |
| R032 | M04, M10–M12 | G05–G06, G29–G31, Q13–Q14 | NOT_RUN |
| R033 | M10–M12 | G05, G08, T16, Q13 | NOT_RUN |
| R034 | M07–M08, M12 | G01–G03, Q06 | NOT_RUN |
| R035 | M04, M09 | G10, T05, T20 | NOT_RUN |
| R036 | M15 | G15, T06 | NOT_RUN |
| R037 | M15–M16, M20 | G14, T14 | NOT_RUN |
| R038 | M17–M19 | G11–G13, G29, Q11 | NOT_RUN |
| R039 | M21 | G29, G33, T02–T03, T07 | NOT_RUN |
| R040 | M16–M17 | G14, T07, T14 | NOT_RUN |
| R041 | M04–M06 | G07–G09, Q03, Q08 | NOT_RUN |
| R042 | M02, M04 | G20, T08 | NOT_RUN |
| R043 | M20–M22 | G14, G31, T09 | NOT_RUN |
| R044 | M06–M08, M25 | G09, G22, T12 | NOT_RUN |
| R045 | M22 | G04, G13, G18, Q05 | NOT_RUN |
| R046 | M01, M07, M14, M25 | G01, G06, G23, Q07 | NOT_RUN |
| R047 | M04, M09–M10 | G06, G10, T05, T20 | NOT_RUN |
| R048 | M23, M27 | G18–G20, T10, Q09 | NOT_RUN |
| R049 | M14, M27 | G17, Q02–Q04, Q07 | NOT_RUN |
| R050 | M19–M21 | G16, T07, Q12 | NOT_RUN |

R012, R014, R015 e R029: ESCLUSA, nessuna nuova funzionalità. Conservare i comportamenti preesistenti pertinenti. Verificare M01–M28 e i requisiti aggiuntivi della Parte IX separatamente dalla matrice R.

### 34. Allegati, inventario e manifest di consegna

Il Markdown è autosufficiente per i requisiti, non per la compilazione o il confronto visivo. Allegare il proprio ZIP, il ZIP SolidCraft fissato (o workspace completo necessario alla build), le due immagini ideali, i tre PDF originali, le ultime cinque schermate e gli STEP originali. Se AI Studio limita la dimensione degli allegati, utilizzare import GitHub per il codice del proprio progetto se disponibile e autorizzato, fornire moduli di riferimento in gruppi o ambiente locale; non sostituire i sorgenti con una descrizione. Non pubblicare il progetto privato o i modelli CAD su repository pubblici. I file `pdf1_p1.png` ecc. non sono richiesti: i riferimenti sono le pagine dei PDF originali. Per ogni input registrare nome, SHA-256, ruolo (CAD, ideale, screenshot, sorgente), revisione, corrispondenza con uno dei cinque casi, unità/frame/scala e opzioni; verificare identità geometrica anche se il nome è simile. La revisione di SolidCraft rimane quella di §1. Il vecchio report PDF può essere allegato come riferimento visivo, ma in conflitto con esso prevale la presente specifica e non la sua numerazione di interventi.

Per ogni consegna generare un manifest con versione/commit app e kernel, checksum degli artefatti, ambiente, comandi effettivamente eseguiti ed exit code, test e output, geometrie non supportate, fallback, metriche, licenze e percorso avvio. Includere istruzioni per un clone pulito e il profilo deployment qualificato; non usare un archivio che include segreti, cache o fixture spacciate per codice produttivo. Se è necessario correggere un errore scoperto durante il collaudo, mantenere il test fallito originale come regressione, applicare la modifica e rieseguire. Non limitarsi a cambiare le immagini di riferimento o il test.

### 35. Limiti della revisione e fonti aggiuntive

Revisione documentale del capitolato di 1.058 righe e riscontro mirato dei manifest/endpoint dello ZIP. Le precedenti osservazioni statiche e i riferimenti SolidCraft restano base di lavoro; non sono stati rieseguiti in questa revisione i quattro test riportati nel precedente audit, la compilazione SolidCore/OCCT o il confronto numerico sui cinque modelli originali. Gli STEP mancanti e le possibilità del runtime effettivo sono prerequisiti da verificare. Le fonti esterne consultate per la revisione del runtime e dell'API HLR sono i link ufficiali Google e OCCT del §26; non si assume supporto universale. Nessuna modifica applicativa è stata effettuata. La Rev. 3.0 sostituisce la Rev. 2.0 come specifica di lavoro, ma non è una versione del software già collaudata.

**Identità dello ZIP riesaminato:** `remix-ortholearn.zip`, SHA-256 `710b4c4ad08173077fa3e35653dc6a7f9bf0b468a7f74bef9c78ada598eb8104`. I percorsi di sorgente nel presente documento sono riferiti a questo input; verificare il diff se si usa una versione successiva.

## ISTRUZIONE FINALE VINCOLANTE

Procedi all'implementazione reale nel progetto allegato, seguendo i gate F0–F8 e i requisiti R001–R050 attivi. Non restituire soltanto un'analisi o un piano. Se il backend SolidCore supera i gate, integralo; se non li supera, documenta il motivo e integra un backend OpenCASCADE geometrico verificato, mantenendo lo stesso contratto. Se nessuno è eseguibile nell'ambiente, fornisci implementazione e build documentate con i limiti espliciti, senza spacciare l'output mesh per esatto. Usa il codice SolidCraft come riferimento primario per la geometria e i suoi test per guidare la prevenzione delle regressioni; non assumere che la sua policy di drafting soddisfi automaticamente le 46 regole. Il lavoro si considera completato solo quando il progetto è realmente avviabile e raggiunge lo stato QUALIFIED secondo la Parte IX. Eseguire anche Q01–Q24 e completare la matrice di tracciabilità; non dichiarare PASS per test non eseguiti. Consegna il progetto completo aggiornato, non solo descrizioni, e non inventare risultati di test.
