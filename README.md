# OrthoLearn — Motore CAD per Proiezioni Ortogonali (Primo Diedro)

Applicazione full-stack TypeScript/React + Express per l'importazione di modelli STEP AP203/AP214, calcolo di proiezioni ortogonali B-Rep HLR nel Primo Diedro (ISO-E), riconoscimento feature, generazione tavole tecniche A3/A4 vettoriali (SVG / PDF-1.4) e sezioni piane 3D/2D.

---

## Requisiti di sistema

- **Node.js**: `>= 20.0.0` (testato su `v22.23.5`)
- **npm**: `>= 10.0.0`
- Browser Chromium/WebGL moderno per la visualizzazione 3D

---

## Installazione e comandi principali

```bash
# Installa le dipendenze bloccate (package-lock.json)
npm ci

# Avvia in modalità sviluppo (Express + Vite middlewares su http://localhost:3000)
npm run dev

# Verifica TypeScript (typecheck completo)
npm run lint

# Build produzione frontend (Vite) + verifica TypeScript completa
npm run build:all

# Avvia il server in produzione
npm run start

# Smoke test end-to-end OCCT B-Rep HLR + export SVG/PDF
npm run smoke

# Suite completa di test unitari, di regressione geometrica e integrazione HTTP
npm test
```

> Nota: evitare l'esecuzione parallela senza `--test-concurrency=1` quando si eseguono più file `server/cad/*.test.ts`, perché i test istanziano worker `OcctBackend` dedicati (script `npm test` già configurato correttamente).

---

## Variabili d'ambiente

| Variabile | Default | Scopo |
|---|---|---|
| `PORT` | `3000` | Porta HTTP su cui ascolta Express/Vite (`0.0.0.0`). |
| `ORTHOLEARN_NO_AUTOSTART` | non impostata | Se `'1'`, importa `createOrthoLearnApp` senza avviare `app.listen()` (usata dai test HTTP isolati). |
| `ORTHOLEARN_OCCT_WORKERS` | `2` | Dimensione pool worker thread OCCT per HLR e sezioni B-Rep. |

---

## Architettura del motore CAD

1. **Livello B-Rep Esatto (`OcctBackend` — `EXACT_FIRST`)**:
   - `server/cad/backend/occtBackend.ts` & `server/cad/backend/occtWorker.ts`: pool limitato di Node Worker Threads con `replicad-opencascadejs@1.2.1` (OpenCASCADE WASM, LGPL-2.1).
   - Esegue `STEPControl_Reader` con controllo unità STEP → mm, `HLRBRep_Algo` / `HLRBRep_HLRToShape` sulle 6 direzioni canoniche, classificazione curva analitica (`LINE`, `CIRCLE`, `ARC`, `ELLIPTIC_ARC`, `BSPLINE`), copertura parametrica su `[0, 2π)` (`server/cad/geometry/exactCurve.ts`, `intervalCoverage.ts`), audit topologico (`topologyGraph.ts`), validazione impronta indipendente (`silhouetteValidator.ts`) e taglio solido `BRepAlgoAPI_Cut` (`sectionCap.ts`).
2. **Livello Anteprima / Fallback Esplicito (`MeshBackend` — `PREVIEW` / `FALLBACK`)**:
   - `server/cad/backend/meshBackend.ts` & `server/cad/projection.ts`: utilizzato solo per l'anteprima rapida dell'orientamento (`operation: 'preview'`) o quando richiesto esplicitamente (`fallback_to_mesh: true` / `backend_mode: 'MESH_FALLBACK'`) oppure su errore/timeout del kernel OCCT con diagnosi esplicita (`fallback_reasons`, `validated: false`).
3. **Adattatore SolidCore (`server/cad/backend/solidcoreBackend.ts`)**:
   - Contratto IPC/WASM verso SolidCore (`solidcraft` rev. `d28911c8`). In assenza di toolchain `rustc`/`cargo` nel runtime corrente, segnala onestamente `UNAVAILABLE` via `/api/v2/health`.
4. **Scena Vettoriale Unificata & Tavola (`server/cad/drafting/paperScene.ts`, `stylePolicy.ts`, `export.ts`)**:
   - Modello comune `PaperScene` condiviso tra anteprima, tavola SVG, export PDF-1.4 e audit decodificato post-export (`F_EXPORT_DECODED`).
   - Profili `diagnostic` e `technical` senza ricalcoli HLR.

---

## Endpoint API v2

- `GET /api/v2/health` — Stato reale dei kernel (`OCCT`, `SOLIDCORE`, `MESH`), pool worker, coda e limiti.
- `GET /api/v2/samples` & `GET /api/v2/samples/:name` — Elenco e scaricamento campioni STEP in `validation/dataset/`.
- `POST /api/v2/jobs` — Avvia job asincrono (`import`, `preview`, `project`, `section`) con payload JSON STEP in base64 (validato pre-decode ≤ 64 MiB STEP / ≤ 90 MiB base64) e isolamento sessione opzionale via header `X-OrthoLearn-Session`.
- `GET /api/v2/jobs/:id` — Stato avanzamento / cancellazione.
- `GET /api/v2/jobs/:id/result` — Risultato JSON completo (`views`, `stage_trace`, `quality_report`, `cross_view_check`, `sheet`, `timings`).
- `DELETE /api/v2/jobs/:id` — Cancellazione cooperativa (`AbortController`).
- `POST /api/v2/jobs/:id/exports` — Rigenerazione tavola SVG/PDF con opzioni di stile/scala/viste senza rieseguire HLR.

---

## Limiti noti

- **SolidCore native/WASM**: `BLOCKED` in questo container per assenza di `rustc`/`cargo`; il sistema opera in produzione sul backend esatto `OCCT` (`replicad-opencascadejs`).
- **Benchmark originali `G29–G31`**: i file `Componente_1.step`, `Componente_2.step` e `Componente_3.step` non sono presenti in `validation/dataset/`; i rispettivi test risultano `NOT_RUN` (`SKIP`) nei log di collaudo.
- **Limiti dimensionali STEP**: dimensione massima file STEP `64 MiB`, massimo `8000` facce, timeout singolo task worker `45000 ms`.
- **Stato di qualificazione complessivo**: **`PARTIAL`** (vedi `COMPLIANCE_REPORT.md`).
