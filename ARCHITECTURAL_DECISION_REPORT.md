# ORTHOLEARN — EXACT HLR ARCHITECTURAL DECISION

Data della consegna: 14 ottobre 2026. Evidenze della fase avviata il 12 ottobre.

**PHASE COMPLETE — PRODUCT NOT FINAL. Decisione: ADOPT_RAW_HLR_ADAPTER.**

La scelta riguarda lo sviluppo del prossimo prototipo isolato, non l'approvazione di un nuovo output di produzione. Conservare OCCT Exact HLR e sostituire progressivamente la riconciliazione mediante Boolean con un adapter consapevole di sorgenti, carrier e intervalli. Il bypass di produzione resta OFF; custom certified coverage 0%. Nessun nuovo archivio denominato Final.

## Evidenza che determina la scelta

HLRBRep_Algo è già il motore di visibilità della pipeline corrente. La normalizzazione successiva, che risolve precedenze e sovrapposizioni 2D, domina il costo. Le mediane sotto sono somme delle sei viste, tre ripetizioni per esperimento, in secondi; sono misure esplorative, non un A/B controllato.

| Segmento | Valvola 1 | Valvola 2 |
|---|---:|---:|
| Raw HLR incl. conversione nel percorso completo | 11,080 | 5,754 |
| Normalizzazione corrente | 58,563 | 23,490 |
| Cut.Build, già incluso nella normalizzazione | 56,172 | 22,614 |
| Chiamate Cut per esecuzione | 1467 | 672 |
| Raw HLR incl. conversione nel percorso sperimentale senza normalizzazione | 12,933 | 5,885 |

La Valvola 2 supera il filtro esplorativo raw <=10s in tutte e tre le prove (5,342–6,053s). Questi numeri identificano un budget di normalizzazione da attaccare: **non dimostrano che tutti i 23,490/58,563s siano eliminabili**. Anche il solo raw osservato supera il target finale di 5s: l'adapter non basta a promettere il completamento del prodotto.

Il kernel espone già edge status, intervalli visible/hidden e parte delle relazioni con gli edge originali. Non serve eseguire di nuovo HLR. I dati native-context sono salvati; outline generati e associazioni con le facce richiedono un mapping esplicito.

## Correttezza e ostacoli

Raw ed emitted coincidono esattamente fra catture full/raw nelle 12 viste. Il risultato emitted non coincide con normalized come rappresentazione ordinata in nessuna delle 12 viste. Questo è coerente con deduplicazione, precedenze, split e conversioni, ma non autorizza a saltarli.

Su 4598 frammenti normalized, 4521 sono sottointervalli dello stesso carrier esatto della sorgente; 77 richiedono analisi di limiti o rappresentazione. I 17 punti diagnostici per eccezione sono tutti entro 1e-6mm, massimo osservato 2,134e-8mm. **Non è una certificazione continua né una prova simmetrica di copertura visible/hidden.** Non sono emersi source ID sintetici mancanti o cambi di classificazione in questo confronto; quei source ID non identificano già gli edge STEP originali.

Il candidato isolato di sola aritmetica degli intervalli impiega 0,331s complessivi sulle 12 viste congelate, ma ha 0/12 corrispondenze ordinate con l'oracolo. Decisione sul candidato: **REVISE**, nessuna integrazione. Mancano coincidenze tra carrier con rappresentazioni differenti e regole di frammentazione; discrepanza di record non significa automaticamente discrepanza geometrica.

## Alternative e rami chiusi

| Alternativa | Decisione motivata |
|---|---|
| ADOPT_RAW_HLR_ADAPTER | Selezionata come architettura di sviluppo: riusare la visibilità esistente e riconciliare gli intervalli con fallback locale. |
| TARGETED_OCCT_HLR_FORK | Non selezionata: nessun blocco dimostrato richiede oggi un fork; verificare prima le API esposte. |
| PROTOTYPE_EDGE_FACE_COMPILER | Non selezionata: non sostituire l'intero calcolo della visibilità per risolvere una normalizzazione dominante. |
| REJECT_BOTH_REASSESS | Non selezionata: esiste un esperimento limitato e giustificato sui dati già prodotti. |

DistPC avoidable-wall census, three-plane sharing, edge-face BVH census e one-view edge-face slice: **NOT RUN — NOT REQUIRED BY DECISION**. Il wall totale PaveFiller evitabile resta sconosciuto; nessun GO/NO-GO percentuale inventato. FindBestSolution rimane nativo. I precedenti esperimenti DistPC non diventano automaticamente una certificazione di questo ramo.

## Baseline e stato della consegna

Baseline HEAD `e2911bb3f6378f65e5e4798d795e21f53e548885`, branch `ortholearn-v5-dev`, con WIP preservato: il commit da solo non descrive il checkout. Manifest, archivio e diff binario compresso sono nella cartella delle evidenze. Python 3.12.9, OCP 7.9.3.1.1.

Backend: 2214 test prima, **2218 passati dopo in 44,65s**. I quattro nuovi test proteggono le conclusioni del confronto e i limiti del candidato. Tutti i 9 STEP hanno sei viste in esecuzioni correnti e firma canonica coincidente con l'oracolo storico. È una verifica degli output inclusi nella firma, non una certificazione completa di browser, export o sezioni. I 148 file di produzione/frontend/dataset selezionati dal manifest sono invariati; nessuna integrazione server effettuata.

Frontend, browser, SVG/PDF di prodotto e sezioni non rieseguiti in questa fase. Nessun before/after causale o gate cold ufficiale rivendicato. L'alimentazione risultava AC, ma overlay non massimo e carico di fondo elevato: vedere PERFORMANCE_MEASUREMENT_NOTES.md.

La fase di decisione è conclusa perché mappa, benchmark delle due valvole, confronto strutturato, scelta univoca, rischi, dati riproducibili e verifica di preservazione sono consegnati. Il prodotto rimane non finale.

**Unica prossima azione:** realizzare il prototipo source-aware sulla FRONT della Valvola 2, con verifica esatta rispetto all'oracolo e fallback Cut locale per i casi non dimostrati. Specifica e criteri di uscita in NEXT_STEP_AFTER_DECISION.md.

## Artefatti

Cartella: `validation/performance/hlr-architecture-2026-10-12/`. Contiene baseline-manifest.json, environment.json, exact-path-profile.json, exact-path-per-view.csv, raw-hlr-benchmarks.json, raw-hlr-parity.json, raw-hlr-diffs/, decision-matrix.json, regression.xml, regression-post-audit.xml, production-preservation.json e catture native/JSON delle prove. I file di riepilogo derivano da tools/report_hlr_architecture.py; i profili originali restano disponibili.
