# Audit del percorso Exact corrente

Stato: audit eseguito sulla working copy preservata; nessuna modifica a src. Riferimenti relativi alla radice del repository, verificati sulla copia attuale.

## HYPOTHESIS

OCCT produce già la visibilità esatta e il costo dominante è la riconciliazione 2D successiva, non una nuova necessità di risolvere la visibilità.

## IMPLEMENTATION

`src/ortholearn/api/v2/server.py` inoltra i job al CAD actor seriale persistente, con isolamento di processo e cancellation. `facade.py:117` esegue importazione/sessione, frame, bounds, feature e sei viste, poi face projection, annotazioni e serializzazione. La cache di sessione usa frame e offset: una vista warm può evitare il solve.

`src/orthocore_v5/projection.py:31` applica l'eventuale sezione, chiama semantic_hlr, emission policy, normalize_overlaps e drafting/hatching. `curves.py:115` chiama il solver nativo e HLRBRep_HLRToShape per categorie e visibilità.

`src/orthocore/geometry/hlr_exact.py:16` costruisce HLRBRep_Algo, Add(shape,0), Projector, Update e Hide. Il projector è ortografico e usa la convenzione degli assi definita in hlr_projector.py. Sono **sei solve indipendenti per sei viste non in cache**, non un solve supplementare introdotto dall'audit.

`hlr_result.py:78` estrae CompoundOfEdges con risultato proiettato 2D. Lo Z degli endpoint raw misurato è zero. Si conservano cinque classi per due visibilità; nbIso=0. La policy esistente emette SHARP e OUTLINE e sopprime SMOOTH_G1, SEWN_CN e ISO: una scelta preesistente, non introdotta dall'esperimento.

`src/orthocore_v5/overlap.py:127` ordina visible prima di hidden e risolve le precedenze di classe, sottrae intervalli analitici su rette/cerchi e usa filtri spaziali più Cut fuzzy (tolleranza 1e-6) dove necessario. `_exact_remainders:174` ricostruisce carrier e frammenti. Il lavoro tratta sovrapposizioni e precedenze delle curve proiettate, non l'occlusione 3D originale.

`facade.py:66` serializza curve campionate, classificazione, drafting/hatching, metriche e provenance. La provenance corrente di questo percorso contiene ID sintetici di emissione HLR, non ownership STEP completa. La serializzazione wire è separata nei timer; l'export SVG/PDF è un percorso downstream non esercitato come download nell'audit.

L'harness tools/audit_exact_path.py intercetta questi confini nello stesso processo senza modificare src. Misura Add, Projector, Update, Hide, estrazione, conversione, normalizzazione, Cut.Build, drafting, wire e fasi globali. Il modo raw sostituisce solo il normalizzatore dentro il processo sperimentale.

## DATASET / CONFIG

Nove STEP del manifest, sei viste ciascuno, orientamento del benchmark storico. Entrambe le valvole: tre run full e tre raw. Cilindro e piastra: anche tre run raw di controllo. Mesh, box animation e sheet disabilitati; nessuna sezione richiesta. Config e SHA256 STEP sono in ogni profile.json.

## WALL / CPU / MEMORY

Mediana full, sei viste: Valvola 1 raw 11,080s, normalizzazione 58,563s, Cut 56,172s/1467 chiamate; Valvola 2 raw 5,754s, normalizzazione 23,490s, Cut 22,614s/672 chiamate. Cut è annidato nel tempo di normalizzazione. exact-path-profile.json include distribuzioni wall e CPU; exact-path-per-view.csv contiene 1508 righe per vista/fase/run. I profili originali riportano fasi globali e picco di memoria del processo.

## CORRECTNESS / MISMATCHES

9/9 firme canoniche correnti coincidono con i riferimenti storici; tutte le ripetizioni full delle valvole coincidono. Nessun output raw è promosso a prodotto. Suite finale 2218 passati. Produzione/frontend/dataset verificati invariati rispetto alla baseline della fase.

## OBSERVATIONS / LIMITATIONS

La normalizzazione è il collo di bottiglia osservato. I timer inclusivi non vanno sommati ai loro figli. Non è un benchmark HTTP né un gate end-to-end del prodotto; condizioni hardware non controllate e catture possono alterare le cache. Vedere PERFORMANCE_MEASUREMENT_NOTES.md.

## DECISION / NEXT ACTION

KEEP: conservare kernel e strumentazione separata. Prossima azione: adapter source-aware isolato sulla FRONT della Valvola 2, senza seconda esecuzione HLR.
