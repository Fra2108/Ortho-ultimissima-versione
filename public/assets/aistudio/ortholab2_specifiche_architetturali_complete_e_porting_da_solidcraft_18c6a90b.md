# RUOLO, CONTESTO E OBIETTIVO

Sei un Principal CAD Software Architect e un ingegnere senior specializzato in geometria computazionale, kernel B-Rep (OpenCASCADE / OCCT), algoritmi HLR (Hidden Line Removal), progettazione di pipeline grafiche deterministiche e sviluppo TypeScript/React.

Il tuo compito è analizzare e rifattorizzare in modo sistematico l'architettura di proiezione tecnica di **OrthoLab2**, trasformandola da una pipeline basata su euristiche e soglie 2D a una **pipeline di trasformazioni geometriche tracciabili, verificabili, deterministiche e non distruttive**, ispirata ai principi architetturali di **SolidCraft** (`tangency-labs-solidcraft`).

---

# 1. LIMITI EPISTEMICI E REGOLE DI PORTING DA SOLIDCRAFT

Questa specifica nasce dal confronto tra **OrthoLab2** e la struttura del repository **SolidCraft** (ottenuta da un indice parziale/strutturale `Gitingest.txt` troncato a 300.000 caratteri). Per lavorare con rigore ingegneristico, **rispetta tassativamente questi paletti**:

1. **Non inventare implementazioni non presenti**: il riferimento a SolidCraft guida la **disciplina architetturale** (separazione B-Rep/mesh, tracciabilità, frame canonici, oracoli geometrici, corpus di regressione), **non** autorizza a fingere di conoscere riga per riga funzioni interne non allegate (es. `conic_projection.rs`, `api_projection.rs` o `eval::outline`).
2. **SolidCraft non è un oracolo infallibile**: mantieni senso critico anche sulle architetture di riferimento (es. evita duplicazioni tra stadi di estrazione silhouette e proiezione B-Rep sul piano).
3. **Porting controllato su stack esistente**:
   - **NON** sostituire OCCT con altri kernel e **NON** riscrivere il motore in Rust.
   - **NON** eliminare il supporto mesh esistente (necessario per visualizzazione 3D, anteprime ed esportazioni), ma confinalo al suo ruolo escludendolo dalle decisioni geometriche certificate.
   - **NON** creare un nuovo Feature Graph se quello attuale può essere esteso/corretto.
   - **NON** aggiungere nuovi filtri "intelligenti" o euristiche 2D prima di aver reso tracciabili, verificabili e protetti i filtri esistenti.
   - **NON** modificare in modo distruttivo l'output originale prodotto da OCCT HLR.
   - **NON** usare mai i vecchi output di OrthoLab2 come "verità assoluta" nei test di regressione.

---

# 2. ARCHITETTURA DI RIFERIMENTO A TRE LIVELLI IMMUTABILI

Separa rigidamente la pipeline di proiezione di **OrthoLab2** in **tre livelli unidirezionali**. Nessun livello inferiore può essere alterato da un livello superiore.

```text
[ Modello 3D B-Rep (OCCT) ]
             │
             ▼
┌──────────────────────────────────────────────────────────────────────┐
│ LIVELLO 1: GEOMETRIA CERTIFICATA (Immutabile)                        │
│ - Output grezzo OCCT B-Rep / HLR                                     │
│ - ID univoco stabile, geometria matematica esatta/campionata         │
│ - Provenienza topologica (sourceEdgeIds, sourceFaceIds)              │
│ - Classificazione iniziale (TOPOLOGICAL_EDGE, SILHOUETTE, ecc.)      │
└──────────────────────────────────────────────────────────────────────┘
             │ (sola lettura / referenza per curveId)
             ▼
┌──────────────────────────────────────────────────────────────────────┐
│ LIVELLO 2: RAPPRESENTAZIONE TECNICA (Derivata e Tracciabile)         │
│ - TolerancePolicy centralizzata (niente magic numbers sparsi)        │
│ - DecisionGuard (impedisce degrado da EXACT/B-Rep a HEURISTIC/MESH)  │
│ - CoincidenceResolver (gestione esplicita di AMBIGUOUS senza drop)   │
│ - Segmentazione visibilità (VISIBLE / HIDDEN / UNCERTAIN)            │
│ - Soppressione esclusivamente non distruttiva (flag + motivazione)   │
│ - auditTrail completo per ogni curva                                 │
└──────────────────────────────────────────────────────────────────────┘
             │ (sola lettura / proiezione piana)
             ▼
┌──────────────────────────────────────────────────────────────────────┐
│ LIVELLO 3: ANNOTAZIONI, LAYOUT E RENDERING (Sovrapposto)             │
│ - CANONICAL_STANDARD_VIEWS (frame 3D WCS indipendente dalla scala)   │
│ - Scala fisica applicata SOLO qui (mai alla geometria 3D o 2D base)  │
│ - Assi, quote, simboli, callout, cartiglio                           │
│ - Esportazione SVG / DXF / PDF + Overlay Diagnostico                 │
└──────────────────────────────────────────────────────────────────────┘
```

### Mappatura concettuale rispetto alla struttura SolidCraft
Adatta i seguenti concetti strutturali all'interno delle cartelle TypeScript esistenti di OrthoLab2 (senza stravolgere il build system):
* **Valori e geometria base** (analogo a `cad-geom` / `cad-values` / `crates/geom`) → moduli puri per vettori, primitive 2D/3D, `TolerancePolicy` e frame canonici.
* **Proiezione e feature drawing** (analogo a `crates/feature-drawing` / `crates/kernel-solidcore`) → adattatore OCCT HLR che produce Livello 1 immutabile e pipeline di Livello 2.
* **Diagnostica e corpus di regressione** (analogo a `diagnostics` / `goldens` / `tests/corpus`) → report diagnostico delle curve ambigue/soppresse e suite di test con oracoli analitici indipendenti.

---

# 3. SPECIFICA DEI MODULI TYPESCRIPT (IMPLEMENTAZIONE DI RIFERIMENTO)

Integra o adatta i seguenti moduli all'interno della codebase di **OrthoLab2**.

## 3.1 Tipi Base, Evidenza Tracciabile e Primitive Geometriche (`projectionEvidence.ts`)

Ogni curva proiettata deve conservare:
1. L'identità e l'origine matematica (`sourceBackend`, `geometryAccuracy`).
2. Il ruolo topologico distinto (`topologicalRole`).
3. La rappresentazione geometrica 2D esplicita (linea, arco, cerchio, ellisse, polilinea campionata con errore massimo dichiarato).
4. Lo stato di visibilità e risoluzione (inclusa l'ambiguità esplicita).
5. La cronologia completa delle trasformazioni (`auditTrail`).

```typescript
export type SourceBackend = "OCCT_BREP" | "MESH";

export type GeometryAccuracy =
  | "EXACT"
  | "BOUNDED_APPROXIMATION"
  | "HEURISTIC"
  | "UNKNOWN";

export type VisibilityStatus =
  | "VISIBLE"
  | "HIDDEN"
  | "UNCERTAIN";

export type CurveTopologicalRole =
  | "TOPOLOGICAL_EDGE"     // Spigolo B-Rep preesistente
  | "SILHOUETTE"           // Contorno apparente generato da superficie curva
  | "TANGENT_EDGE"         // Curva di tangenza tra facce lisce (continuità G1)
  | "INTERSECTION_CURVE"   // Curva di intersezione tra superfici/solidi
  | "SEAM_EDGE"            // Cucitura parametrica (non va resa come spigolo vivo)
  | "UNKNOWN";

export type ResolutionStatus =
  | "CERTIFIED_GEOMETRIC"  // Dimostrato da B-Rep / analisi 3D
  | "APPROXIMATED_IN_TOL"  // Entro tolleranza dichiarata e giustificata
  | "AMBIGUOUS"            // Conflitto non risolvibile solo con soglie 2D (NON eliminare!)
  | "UNDETERMINABLE";      // Impossibile determinare con i dati correnti

export interface Point2D {
  x: number;
  y: number;
}

export type Curve2DPrimitive =
  | { kind: "LINE"; start: Point2D; end: Point2D }
  | {
      kind: "ARC";
      center: Point2D;
      radius: number;
      startAngleRad: number;
      endAngleRad: number;
      counterClockwise: boolean;
    }
  | { kind: "CIRCLE"; center: Point2D; radius: number }
  | {
      kind: "ELLIPSE";
      center: Point2D;
      majorRadius: number;
      minorRadius: number;
      rotationRad: number;
      startAngleRad: number;
      endAngleRad: number;
    }
  | {
      kind: "POLYLINE";
      points: Point2D[];
      maxChordalErrorMm: number; // Obbligatorio per curve B-spline/NURBS campionate
      closed: boolean;
    };

export interface TransformAuditEntry {
  stage: string;
  action: "KEEP" | "SPLIT" | "SUPPRESS" | "RECLASSIFY" | "FLAG_UNCERTAIN" | "MERGE";
  reason: string;
  previousState?: Partial<Omit<ProjectionCurveEvidence, "auditTrail">>;
  timestampIso: string;
}

export interface ProjectionCurveEvidence {
  /** ID univoco e deterministico della curva */
  curveId: string;
  /** Eventuale riferimento alla curva padre di Livello 1 (es. dopo SPLIT) */
  parentCurveId?: string;

  sourceBackend: SourceBackend;
  geometryAccuracy: GeometryAccuracy;
  topologicalRole: CurveTopologicalRole;

  /** Provenienza topologica 3D (per le silhouette popolare sempre sourceFaceIds) */
  sourceEdgeIds: string[];
  sourceFaceIds: string[];

  /** Rappresentazione geometrica 2D nel sistema della vista (scala 1:1) */
  geometry: Curve2DPrimitive;

  /** Tolleranza associata in millimetri (null se esatta) */
  toleranceMm: number | null;

  visibilityStatus: VisibilityStatus;
  resolutionStatus: ResolutionStatus;
  classificationReason: string;

  /** Soppressione non distruttiva: la curva resta sempre in memoria per diagnostica */
  suppressed: boolean;
  suppressionReason?: string;

  /** Storico immutabile di ogni stadio successivo all'HLR */
  auditTrail: TransformAuditEntry[];
}

/** Contenitore di Livello 1 (immutabile) */
export interface CertifiedViewGeometry {
  viewId: string;
  modelSignature: string;
  generatedAtIso: string;
  curves: ReadonlyArray<Readonly<ProjectionCurveEvidence>>;
}

/** Contenitore di Livello 2 (derivato e serializzabile) */
export interface TechnicalViewRepresentation {
  viewId: string;
  sourceLevel1Hash: string;
  tolerancePolicySummary: string;
  curves: ProjectionCurveEvidence[];
  diagnostics: ViewDiagnosticsReport;
}

export interface ViewDiagnosticsReport {
  totalLevel1Curves: number;
  visibleCount: number;
  hiddenCount: number;
  uncertainCount: number;
  suppressedCount: number;
  ambiguousCount: number;
  blockedDegradationsCount: number;
  warnings: string[];
}
```

---

## 3.2 Guardia Anti-Degradazione (`decisionGuard.ts`)

Impedisce che algoritmi basati su mesh o filtri euristici 2D sovrascrivano o degradino decisioni certificate dal kernel B-Rep OCCT.

```typescript
import {
  GeometryAccuracy,
  ProjectionCurveEvidence,
  SourceBackend,
} from "./projectionEvidence";

export interface GuardResult {
  allowed: boolean;
  reason?: string;
}

export function assertDecisionGuard(
  existing: ProjectionCurveEvidence,
  proposedBackend: SourceBackend,
  proposedAccuracy: GeometryAccuracy,
  operationName: string
): GuardResult {
  const isExistingExactBrep =
    existing.sourceBackend === "OCCT_BREP" &&
    existing.geometryAccuracy === "EXACT";

  if (isExistingExactBrep && proposedBackend === "MESH") {
    const reason = `Bloccato tentativo di sovrascrittura da MESH su geometria certificata OCCT_BREP (${existing.curveId}).`;
    existing.auditTrail.push({
      stage: operationName,
      action: "FLAG_UNCERTAIN",
      reason,
      timestampIso: new Date().toISOString(),
    });
    return { allowed: false, reason };
  }

  if (isExistingExactBrep && proposedAccuracy === "HEURISTIC") {
    const reason = `Bloccato degrado da EXACT a HEURISTIC nello stadio ${operationName} (${existing.curveId}).`;
    existing.auditTrail.push({
      stage: operationName,
      action: "FLAG_UNCERTAIN",
      reason,
      timestampIso: new Date().toISOString(),
    });
    return { allowed: false, reason };
  }

  return { allowed: true };
}
```

---

## 3.3 Politica Centralizzata delle Tolleranze (`tolerancePolicy.ts`)

Elimina tutti i *magic numbers* sparsi nel codice (es. `0.8`, `1e-3`, `0.05`). Ogni tolleranza è tipizzata, con unità di misura esplicita e derivata dalla scala reale del modello 3D.

```typescript
export interface TolerancePolicy {
  /** Tolleranza di coincidenza geometrica 2D in millimetri */
  geometricCoincidenceMm: number;
  /** Tolleranza angolare in radianti per tangenze/collinearità */
  angularTangencyRad: number;
  /** Tolleranza di continuità per la segmentazione/stitching HLR in mm */
  hlrStitchToleranceMm: number;
  /** Errore cordale massimo ammesso per il campionamento di spline/NURBS in mm */
  maxChordalErrorMm: number;
  /** Rapporto minimo di sovrapposizione 2D per segnalare un'ambiguità (0..1) */
  ambiguityOverlapRatio: number;
  /** Razionale documentato dell'origine delle tolleranze */
  rationale: string;
}

export function createModelTolerancePolicy(modelBoundingBoxDiagMm: number): TolerancePolicy {
  const safeDiag = Math.max(modelBoundingBoxDiagMm, 1.0);
  return {
    geometricCoincidenceMm: Math.min(Math.max(safeDiag * 1e-5, 1e-4), 1e-2),
    angularTangencyRad: 1e-3, // ~0.057 gradi
    hlrStitchToleranceMm: Math.min(Math.max(safeDiag * 5e-5, 5e-4), 5e-2),
    maxChordalErrorMm: Math.min(Math.max(safeDiag * 1e-4, 1e-3), 5e-2),
    ambiguityOverlapRatio: 0.8,
    rationale: `Tolleranza relativa calcolata su diagonale BBox = ${safeDiag.toFixed(2)} mm`,
  };
}
```

---

## 3.4 Resolver Topologico Non Distruttivo (`coincidenceResolver.ts`)

Sostituisce qualsiasi logica cieca del tipo `if (coverage >= 0.8) deleteCurve()`. Due curve vicine in 2D possono appartenere a spigoli o profondità $Z$ differenti.

```typescript
import { ProjectionCurveEvidence, ResolutionStatus } from "./projectionEvidence";
import { TolerancePolicy } from "./tolerancePolicy";

export interface CoincidenceDecision {
  outcome: "MERGE_IDENTICAL" | "KEEP_BOTH" | "FLAG_AMBIGUOUS";
  resolutionStatus: ResolutionStatus;
  reason: string;
}

export function resolveCoincidentCurves(
  a: ProjectionCurveEvidence,
  b: ProjectionCurveEvidence,
  overlap2DRatio: number,
  distance2DMm: number,
  hasShared3DTopology: boolean,
  policy: TolerancePolicy
): CoincidenceDecision {
  // 1. Stessa identità topologica esatta e stessa visibilità -> deduplicazione sicura
  const sharedEdge = a.sourceEdgeIds.some((id) => b.sourceEdgeIds.includes(id));
  if (
    sharedEdge &&
    a.visibilityStatus === b.visibilityStatus &&
    distance2DMm <= policy.geometricCoincidenceMm
  ) {
    return {
      outcome: "MERGE_IDENTICAL",
      resolutionStatus: "CERTIFIED_GEOMETRIC",
      reason: "Stesso sourceEdgeId B-Rep e identica visibilità entro tolleranza.",
    };
  }

  // 2. Vicinanza geometrica 2D ma origine topologica diversa -> MAI sopprimere automaticamente
  if (
    overlap2DRatio >= policy.ambiguityOverlapRatio &&
    distance2DMm <= policy.geometricCoincidenceMm
  ) {
    if (a.topologicalRole !== b.topologicalRole) {
      return {
        outcome: "KEEP_BOTH",
        resolutionStatus: "CERTIFIED_GEOMETRIC",
        reason: `Ruoli topologici distinti (${a.topologicalRole} vs ${b.topologicalRole}): gestiti per priorità di rendering senza cancellazione.`,
      };
    }

    if (!hasShared3DTopology) {
      return {
        outcome: "FLAG_AMBIGUOUS",
        resolutionStatus: "AMBIGUOUS",
        reason: `Sovrapposizione 2D (coverage=${overlap2DRatio.toFixed(2)}, dist=${distance2DMm.toFixed(4)}mm) senza identità topologica condivisa. Conservate entrambe per diagnostica.`,
      };
    }
  }

  return {
    outcome: "KEEP_BOTH",
    resolutionStatus: "CERTIFIED_GEOMETRIC",
    reason: "Curve geometricamente o topologicamente distinte.",
  };
}
```

### Regola di priorità di rendering (Livello 3)
Quando due curve restano presenti (`KEEP_BOTH`) senza essere soppresse, la priorità visiva sul foglio segue l'ordine tecnico standard (senza cancellare le curve sottostanti dal modello):
1. `TOPOLOGICAL_EDGE` / `INTERSECTION_CURVE` (`VISIBLE`)
2. `SILHOUETTE` (`VISIBLE`)
3. `TANGENT_EDGE` (`VISIBLE`, stile sottile opzionale)
4. `VISIBLE` generiche
5. `HIDDEN` (tratteggiate)
6. `SEAM_EDGE` (escluse dal rendering tecnico standard, ma conservate in Livello 1)

---

## 3.5 Definizioni Canoniche delle Viste (`canonicalViews.ts`)

Ogni vista ortogonale e vista di sezione deve essere definita rispetto allo **stesso sistema di riferimento globale del pezzo (WCS)**, evitando accumuli di errore da trasformazioni concatenate e separando rigorosamente proiezione e scala fisica.

```typescript
export type ProjectionConvention = "FIRST_ANGLE" | "THIRD_ANGLE";
export type StandardViewId = "FRONT" | "REAR" | "LEFT" | "RIGHT" | "TOP" | "BOTTOM";

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface CanonicalViewDefinition {
  viewId: StandardViewId | string;
  origin: Vec3;
  /** Normale al piano di proiezione (versore uscente verso l'osservatore) */
  viewDirection: Vec3;
  /** Asse X sul foglio espresso nel WCS */
  sheetAxisX: Vec3;
  /** Asse Y sul foglio espresso nel WCS */
  sheetAxisY: Vec3;
  convention: ProjectionConvention;
  /** Scala fisica applicata SOLO nel Livello 3 (rendering/layout), mai alla geometria base */
  physicalScale: number;
  parentViewId?: string;
}

export const CANONICAL_STANDARD_VIEWS: Record<
  StandardViewId,
  Omit<CanonicalViewDefinition, "convention" | "physicalScale">
> = {
  FRONT:  { viewId: "FRONT",  origin: { x: 0, y: 0, z: 0 }, viewDirection: { x: 0, y: -1, z: 0 }, sheetAxisX: { x: 1, y: 0, z: 0 },  sheetAxisY: { x: 0, y: 0, z: 1 } },
  REAR:   { viewId: "REAR",   origin: { x: 0, y: 0, z: 0 }, viewDirection: { x: 0, y: 1, z: 0 },  sheetAxisX: { x: -1, y: 0, z: 0 }, sheetAxisY: { x: 0, y: 0, z: 1 } },
  LEFT:   { viewId: "LEFT",   origin: { x: 0, y: 0, z: 0 }, viewDirection: { x: -1, y: 0, z: 0 }, sheetAxisX: { x: 0, y: 1, z: 0 },  sheetAxisY: { x: 0, y: 0, z: 1 } },
  RIGHT:  { viewId: "RIGHT",  origin: { x: 0, y: 0, z: 0 }, viewDirection: { x: 1, y: 0, z: 0 },  sheetAxisX: { x: 0, y: -1, z: 0 }, sheetAxisY: { x: 0, y: 0, z: 1 } },
  TOP:    { viewId: "TOP",    origin: { x: 0, y: 0, z: 0 }, viewDirection: { x: 0, y: 0, z: -1 }, sheetAxisX: { x: 1, y: 0, z: 0 },  sheetAxisY: { x: 0, y: 1, z: 0 } },
  BOTTOM: { viewId: "BOTTOM", origin: { x: 0, y: 0, z: 0 }, viewDirection: { x: 0, y: 0, z: 1 },  sheetAxisX: { x: 1, y: 0, z: 0 },  sheetAxisY: { x: 0, y: -1, z: 0 } },
};
```

---

## 3.6 Serializzazione e Diagnostica (`diagnosticsBuilder.ts`)

Per rendere ogni decisione ispezionabile senza aprire il debugger, costruisci sempre un `ViewDiagnosticsReport` serializzabile in JSON (e attivabile opzionalmente come overlay grafico in UI per evidenziare le curve `AMBIGUOUS` o `UNCERTAIN`).

```typescript
import {
  ProjectionCurveEvidence,
  ViewDiagnosticsReport,
} from "./projectionEvidence";

export function buildViewDiagnostics(
  totalLevel1Curves: number,
  level2Curves: ProjectionCurveEvidence[]
): ViewDiagnosticsReport {
  let visibleCount = 0;
  let hiddenCount = 0;
  let uncertainCount = 0;
  let suppressedCount = 0;
  let ambiguousCount = 0;
  let blockedDegradationsCount = 0;
  const warnings: string[] = [];

  for (const curve of level2Curves) {
    if (curve.suppressed) {
      suppressedCount++;
    } else if (curve.visibilityStatus === "VISIBLE") {
      visibleCount++;
    } else if (curve.visibilityStatus === "HIDDEN") {
      hiddenCount++;
    } else {
      uncertainCount++;
    }

    if (curve.resolutionStatus === "AMBIGUOUS") {
      ambiguousCount++;
    }

    for (const entry of curve.auditTrail) {
      if (entry.reason.startsWith("Bloccato ")) {
        blockedDegradationsCount++;
      }
    }
  }

  if (ambiguousCount > 0) {
    warnings.push(
      `Presenti ${ambiguousCount} curve AMBIGUOUS conservate senza soppressione automatica.`
    );
  }
  if (uncertainCount > 0) {
    warnings.push(
      `Presenti ${uncertainCount} curve con visibilità UNCERTAIN da verificare.`
    );
  }

  return {
    totalLevel1Curves,
    visibleCount,
    hiddenCount,
    uncertainCount,
    suppressedCount,
    ambiguousCount,
    blockedDegradationsCount,
    warnings,
  };
}
```

---

# 4. SUITE DI TEST CON ORACOLI GEOMETRICI INDIPENDENTI

Implementa una suite di test automatici (es. Vitest/Jest) che confronti l'output di Livello 2 contro **verità matematiche analitiche indipendenti**:

| ID Test | Geometria | Oracolo analitico da verificare | Criterio di superamento |
| :--- | :--- | :--- | :--- |
| **O-01** | Cilindro ($R, H$) | Due generatrici di silhouette simmetriche rispetto all'asse | Presenza di `SILHOUETTE` a $\pm R$ entro `geometricCoincidenceMm`. |
| **O-02** | Cono ($R, H$) | Generatrici del contorno apparente convergenti nel vertice $V$ | Distanza tra retta prolungata e proiezione analitica di $V \le$ tolleranza. |
| **O-03** | Sfera ($R$) | Circonferenza apparente centrata sul centro proiettato | Raggio proiettato $= R$ esatto, nessun segmento spurio interno. |
| **O-04** | Toro ($R_{\text{maj}}, r_{\text{min}}$) | Contorni esterni/interni e auto-occultamento | Corretta segmentazione `VISIBLE` / `HIDDEN` senza salti. |
| **O-05** | Foro trasversale | Curve di intersezione tra due cilindri | Identificazione `INTERSECTION_CURVE` e corretta partizione visibile/nascosta. |
| **O-06** | Raccordo tangente | Spigoli $G^1$ tra piano e cilindro | Classificazione `TANGENT_EDGE`, non duplicata come `TOPOLOGICAL_EDGE`. |
| **O-07** | Flange sovrapposte | Occlusione di archi/fori posteriori | Nessuna curva `VISIBLE` attraversa l'area coperta dalla flangia anteriore. |
| **O-08** | Superficie B-spline | Scostamento della proiezione campionata dalla valutazione 3D | `maxChordalErrorMm` rispettato su tutti i campioni. |
| **O-09** | Sezioni | Piano di taglio ortogonale su solido cavo | Contorni chiusi, nessuna curva duplicata, frame coerente con vista padre. |

---

# 5. PROTOCOLLO DI ESECUZIONE INCREMENTALE (OBBLIGATORIO)

**NON** riscrivere l'intera applicazione in una sola risposta. Procedi a milestone, rispettando rigorosamente questo ordine:

1. **Analisi e mappatura preliminare**: esamina i file sorgente di **OrthoLab2** allegati e restituisci una tabella:
   `File / Funzione attuale → Livello (1/2/3) → Anomalia / Rischio rilevato → Intervento previsto`
2. **Milestone 1 – Fondamenta e Livello 1 immutabile**: crea `projectionEvidence.ts` e `tolerancePolicy.ts`; adatta il punto di uscita di OCCT HLR affinché conservi tutte le curve con `sourceEdgeIds`, `sourceFaceIds` e `auditTrail`.
3. **Milestone 2 – Guardie e Resolver topologico (Livello 2)**: integra `decisionGuard.ts` e `coincidenceResolver.ts`, rimuovendo cancellazioni/fusioni silenziose basate su soglie fisse.
4. **Milestone 3 – Frame canonici delle viste (Livello 3)**: allinea viste ortogonali e sezioni a `CANONICAL_STANDARD_VIEWS`, separando proiezione e `physicalScale`.
5. **Milestone 4 – Diagnostica**: integra `diagnosticsBuilder.ts` e rendi esportabile/ispezionabile il report di ogni vista.
6. **Milestone 5 – Suite di regressione analitica**: implementa i test O-01..O-09 basati sugli oracoli geometrici indipendenti.

Per **ogni** milestone indicata, prima di passare alla successiva:
- Elenca esattamente i file creati o modificati.
- Spiega quale rischio geometrico viene eliminato.
- Riporta il comando o test di verifica per confermare che la build e i test passano.