# Licenze di Terze Parti e Attribuzioni

Questo documento elenca le librerie runtime, di build e i riferimenti architetturali utilizzati da **OrthoLearn**, nel rispetto integrale delle rispettive licenze e note di attribuzione.

---

## 1. Dipendenze Runtime e Build distribuite

| Pacchetto | Versione | Licenza | Note di utilizzo |
|---|---|---|---|
| `replicad-opencascadejs` | `^1.2.1` | **LGPL-2.1-only** (OpenCASCADE Technology 7.x compilato in WASM) | Motore geometrico B-Rep e HLR primario (`server/cad/backend/occtBackend.ts`, `occtWorker.ts`). Utilizzato come libreria WASM dinamica separata; l'utente può sostituire la libreria WASM compatibile nel modulo `node_modules/replicad-opencascadejs`. |
| `occt-import-js` | `^0.0.23` | **MIT** (con linking statico a OpenCASCADE Technology LGPL-2.1) | Estrazione mesh di supporto per visualizzazione 3D e validatore indipendente (`server/cad/stepLoader.ts`). |
| `three` | `^0.187.0` | **MIT** | Rendering 3D WebGL interattivo client (`client/src/components/CadViewport.tsx`). |
| `react` / `react-dom` | `^19.3.1` | **MIT** | Interfaccia utente client. |
| `lucide-react` | `^1.74.0` | **ISC** | Iconografia UI. |
| `express` | `^5.3.0` | **MIT** | Server HTTP REST API v2 e middleware Vite. |
| `vite` / `@vitejs/plugin-react` / `tailwindcss` / `tsx` / `typescript` | vedi `package.json` | **MIT** / **Apache-2.0** | Strumenti di sviluppo, compilazione e type-checking. |

---

## 2. Riferimenti architetturali SolidCraft / SolidCore

- **Repository di riferimento**: `tangency-labs/solidcraft` alla revisione fissata `d28911c8bb97f4be8190043606174f5a87ee0f4b`.
- **Licenze originali SolidCraft**: dual-licensed **MIT OR Apache-2.0** (`Cargo.toml` / `README.md` di SolidCraft); workspace `solidcore/` concesso sotto **Apache-2.0**.
- **Modalità di impiego in OrthoLearn**:
  - Nessun sorgente Rust/logo/asset di SolidCraft è redistribuito all'interno dei binari di OrthoLearn.
  - Il codice e la documentazione di SolidCraft/SolidCore (`S01`–`S18`) sono stati studiati esclusivamente come riferimento architetturale e algoritmico (separazione B-Rep vs mesh, tracciamento intervalli parametrici e copertura parziale, classificazione curve analitiche, propagazione `SourceRef`, caching per vista e validazione incrociata).
  - L'adattatore `server/cad/backend/solidcoreBackend.ts` implementa il contratto IPC previsto ma restituisce `UNAVAILABLE` poiché la toolchain Rust (`rustc`/`cargo`) non è presente nell'ambiente di esecuzione corrente.

---

## 3. Obblighi LGPL-2.1 (OpenCASCADE WASM)

In conformità alla licenza GNU Lesser General Public License v2.1:
1. I file sorgente completi della propria applicazione TypeScript/React sono inclusi nell'archivio di consegna senza offuscamento.
2. `replicad-opencascadejs` e `occt-import-js` mantengono intatti i rispettivi manifest, file `LICENSE` e binari WASM originali in `node_modules/`.
3. Nessun avviso di copyright o attribuzione originale è stato rimosso dai pacchetti di terze parti.
