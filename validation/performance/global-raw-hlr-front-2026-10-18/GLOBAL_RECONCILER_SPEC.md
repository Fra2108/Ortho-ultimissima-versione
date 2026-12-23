# Global Raw HLR: codice realmente eseguito

Consegna del 18 ottobre, esecuzione del 26 ottobre 2026. Un'implementazione minimale, una correzione dei domini, STOP al gate 5.2. Non e una specifica di sviluppo futuro.

## Input e firewall

Il candidato tools/global_raw_hlr_reconciler.py riceve solo RawSegment(curve, source). Non legge file, normalized, trace, eventi risolti, fragment f#### o identita di casi/modelli. I 286 record vengono ricostruiti da input-emitted.json/.brep; source metadata e native-context sono congelati in input-source-mapping.json. L'oracolo e identificato dal manifest ma non fornito al candidato.

Il validatore esterno tools/run_global_raw_hlr_front.py usa i tre ID stress per trovare SOLO la corrispondente identita sorgente; seleziona il primo altro record raw con bounds conservativi sovrapposti e definizione differente, secondo l'ordinamento semantico. Non passa candidate set, range finali o output dei Cut storici. Ogni stress slice termina alla prima relazione essenziale non certificata: non e un confronto completo con i sei/dieci tool intermedi dell'antico Cut.

## Supporti ed eventi

RawSegment conserva Curve2D sul carrier originale e i metadati verificati; UNKNOWN rimane UNKNOWN. build_supports raggruppa per definizione completa analitica o spline razionale (grado, periodicita, nodi, molteplicità, poli e pesi), con confronto dei coefficienti, non equivalenza da hash. Produce 129 gruppi su 286 record. Non promuove l'identita funzionale a equivalenza di split/fuzzy o ownership.

line_parameter_map dimostra con aritmetica razionale la relazione affine fra due rette, compresa inversione. interaction distingue supporti identici, mappe affini, crossing razionali analitici, prossimita fuzzy e relazioni non risolte. conservative_bounds usa OCCT AddOptimal e margine fuzzy + tolleranza edge; un box ignoto non rigetta la coppia.

Per la prima coppia non analitica potenzialmente rilevante, probe_native chiama IntTools_EdgeEdge.Perform con fuzzy invariato 1e-6. CommonParts viene registrato come osservazione, non come certificato di equivalenza alla catena Boolean. Un risultato vuoto non viene usato come veto generale; il problema attuale ha invece CommonPart VERTEX positivo in tutti e tre i casi.

La slice analitica implementa raccolta di supporti/eventi e sottrazione globale di intervalli sul carrier originale con precedence. Il suo stato e ANALYTIC_SLICE_ONLY: l'algebra esatta non e promossa a APPLICATION_CONTRACT_EQUIVALENCE per endpoint corti/fuzzy della pipeline. Il ramo spline si ferma prima di emettere output, quindi nessun assert sull'oracolo viene allentato.

## Unica correzione ammessa

Nel primo tentativo i CommonPart range erano registrati nel dominio dell'edge BRep ricostruito. Per una retta Curve2D quel dominio puo essere, per esempio, [2.866772..., 5.850892...] mentre to_edge crea un edge con parametro [0, 2.984120...]. La correzione registra entrambi i domini, offset/scala endpoint-affini come frazioni, bande trasportate e tolleranze edge/vertici realmente lette. Non dichiara che il trasporto endpoint-affine certifichi l'errore continuo di ricostruzione o lo split fuzzy.

Gli output iniziali restano nella radice; quelli corretti sono in correction-1-parameter-domains/. Nessun overwrite, nessuna seconda correzione del solver.

## Primo blocco riproducibile

| Caso | Sorgenti raw | Banda dominio retta | Banda dominio spline | Stato |
|---|---|---|---|---|
| cut-102 | SHARP:VISIBLE:40 / SHARP:HIDDEN:138 | [2.8667720358692077, 2.8667732831975465] | [[0.0, 1.269555405194474e-07]] | UNRESOLVED |
| cut-105 | SHARP:VISIBLE:45 / SHARP:HIDDEN:31 | [25.574598800000295, 25.574600000000004] | [[0.9999997610009371, 1.0]] | UNRESOLVED |
| cut-103 | SHARP:VISIBLE:48 / SHARP:HIDDEN:145 | [2.8667720358870405, 2.866773283201842] | [[0.9999998730524765, 1.0]] | UNRESOLVED |

Le bande sono contatti VERTEX prossimi agli endpoint, non una mappa continua di intervalli coincidenti ne univoci parametri di split certificati. Le tolleranze BRep osservate sono 1e-7; fuzzy resta 1e-6. Le tolleranze endpoint HLR non esposte rimangono null. La loro sola assenza NON e il motivo dello STOP: il codice OCCT HLRToShape::DrawEdge legge tolsta/tolend ma ricostruisce MakeEdge(Geometry, sta, end) senza passarli. Manca invece il certificato che traduca le bande native in partizione/vertici/tolleranze e precedence globali osservabilmente equivalenti alla normalizzazione corrente.

Non e dimostrato un mismatch finale: il candidato non emette una geometria non certificata. Continuare richiederebbe nuovi predicati/prove cross-carrier o riutilizzare risposte Boolean, oltre il budget del ciclo. Non e un teorema che qualunque riconciliatore globale sia impossibile.

## Conteggi e misure

observe_kernel strumenta Cut.Build, PaveFiller.Perform, BooleanBuilder.Perform, HLR.Update ed EdgeEdge.Perform e vieta Boolean/nuovi solve nel replay frozen. Ogni run ha 3 EdgeEdge e zero altre chiamate osservate; iniziale + correzione totalizzano 6 EdgeEdge, 0 Boolean, 0 nuovi HLR. Non sono zero Cut di una FRONT equivalente: questa non e stata costruita.

Il passaggio corretto misura grouping 0.028236s; harness slice+selezione 0.131762s, CPU 0.125000s, process high-water 245284864 byte (include caricamento input). I costi delle tre primitive sono nei JSON. Nessuno di questi timer e una FRONT completa o uno speedup di prodotto. Complessita non assunta O(N): il broad phase del prototipo e potenzialmente quadratico.

## Riproduzione

Dalla radice, senza sovrascrivere gli output:

```powershell
.venv/Scripts/python.exe -B tools/run_global_raw_hlr_front.py --evidence-subdir reproduce-unique
.venv/Scripts/python.exe -B -m pytest tests_v5/test_global_raw_hlr_reconciler.py -q -p no:cacheprovider
```

Il primo comando usa sempre gli input frozen della radice e richiede una sottocartella nuova. I file FIRST_FAILURE/GLOBAL_EVENTS corretti sono il riferimento conclusivo. Nessuna integrazione server, estensione ad altre viste o ulteriore solver eseguita.

I contatori osservano le chiamate Python ai confini OCCT; non sono un profiler interno C++. Il candidato chiama direttamente solo IntTools_EdgeEdge come predicato eventi. Il sorgente locale OCCT 7.9.3 IntTools_EdgeEdge.cxx e stato verificato: non contiene Cut/PaveFiller/BooleanBuilder. Nessuna catena Boolean viene importata nel modulo candidato. I tre stress slice, non una FRONT equivalente, costituiscono il perimetro dei conteggi.
