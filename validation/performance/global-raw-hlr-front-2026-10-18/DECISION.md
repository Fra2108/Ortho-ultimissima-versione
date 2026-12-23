# ORTHOLEARN — GLOBAL RAW HLR FRONT DECISION

**DECISION: REJECT_GLOBAL_RECONCILER**

Product final: NO. Production bypass: OFF. Valve 2 / FRONT. Il ramo locale resta REJECT_LOCAL_COMPONENT_BYPASS. Questo esperimento globale termina dopo una implementazione minimale e una correzione, senza una nuova fase di ricerca nella stessa consegna.

## Evidenza decisiva

Il candidato legge solo input HLR e sorgenti, costruisce 129 gruppi per 286 record e prova la prima relazione raw rilevante per ciascuno dei tre stress case. Tutte e tre restano UNRESOLVED_FUZZY_RELATION dopo la correzione del dominio parametrico. La prima riguarda SHARP:VISIBLE:40, retta visibile, e SHARP:HIDDEN:138, spline nascosta: IntTools_EdgeEdge trova una banda VERTEX fuzzy all'estremo. Il parametro nativo della retta parte da zero, il Curve2D originale da 2.8667720358692077; i domini sono ora distinti correttamente. Native tolleranze edge/vertici 1e-7, fuzzy 1e-6 invariato.

Il codice non dimostra come ricavare da queste bande una partizione finale con tolleranze/vertici e precedence equivalenti alla catena Boolean. Non copia l'oracolo, non accetta witness e non emette frammenti non certificati. Il gate 5.2 fallisce per insufficienza dei predicati implementati: servirebbe aprire il programma di solver/prove che la consegna vieta. STOP del ciclo, non impossibilita matematica universale.

## Baseline e candidato

Dati FRONT del 16 ottobre, STORICI/EXPLORATORY: HLR+conversione 1.594025s; full wall 8.143139s; Cut.Build esclusivo 6.307012s; 130 Cut. Non rieseguiti.

Candidato frozen: source records caricati 286; support groups 129; ownership DIRECT 238 / UNKNOWN 48; 3 coppie cross-carrier esaminate per tentativo, 0 eventi cross-carrier accettati come certificati di split globale, 3 ambigui. Un tentativo e una correzione: 6 EdgeEdge complessivi. Conteggi strumentati Cut.Build=0, PaveFiller.Perform=0, BooleanBuilder.Perform=0, nuovi HLR.Update=0. HLR gia presente nelle fixture: nessun full live path eseguito. Cut di produzione realmente eliminati=0.

FRONT completa equivalente: NOT_RUN_GATE_5_2_FAILED. APPLICATION_CONTRACT/WIRE PARITY: NOT_RUN_NO_FINAL_RESPONSE. Nessun nuovo digest wire inventato. Provenance conservata come metadata, ownership sconosciuta non rietichettata. Nessun confronto finale bidirezionale asserito, perche non esiste un output candidato accettato.

## Prestazioni e test

A/B: NOT_RUN_CORRECTNESS_GATE_FAILED. Preflight CPU: NOT_RUN, perche il gate che autorizza il benchmark non e superato. Nessuna nuova diagnosi ambientale, attesa o modifica del computer. Paired speedup NOT_CERTIFIED. I timer diagnostici corretti sono 0.131762s wall della slice/harness, 0.125000s CPU, grouping 0.028236s e high-water di processo 245284864 byte; non sono paragonabili a 8.143s di FRONT.

Test mirati correnti: 10 passati, zero errori/fallimenti. I tre stress case sono fallimenti attesi del gate di certificazione, non test di parita superati. FULL BACKEND: NOT_RUN_THIS_PHASE_EARLY_STOP. 9/9 STEP: HISTORICAL_ONLY. Browser/export/sezioni: NOT_RUN_OUT_OF_SCOPE.

HEAD e2911bb3f6378f65e5e4798d795e21f53e548885; STEP SHA256 9ad45658fbcacb6ac8023e3fb632fcb6b518a519e21ffbbff9d871ac6d2868b9; runtime OCP 7.9.3.1. HEAD+WIP/input/oracolo congelati in INPUT_ORACLE_MANIFEST.json. Verificati invariati 1118 file protetti, incluse le evidenze precedenti. Nuovi file soltanto tools/, tests_v5/ e questa cartella. Nessuna modifica production, runtime, tolleranze, preview o sources/.

## Artefatti e chiusura

La radice conserva il primo tentativo; correction-1-parameter-domains/ contiene FIRST_FAILURE.json, GLOBAL_EVENTS.json, SUPPORT_GROUPS.json, FRONT_GLOBAL_PARITY.json e misure corretti. Per i dettagli del codice chiamato leggere GLOBAL_RECONCILER_SPEC.md; conteggi e preservazione sono nei JSON. Il controllo di generalita usa anche riordinamento degli input nella slice analitica; non e un'estensione della validazione CAD.

**Verdetto finale: REJECT_GLOBAL_RECONCILER — zero Boolean nello stress slice, ma nessuna FRONT globale certificata; esperimento chiuso nel budget, prodotto NON FINALE.**

Nessun nuovo incarico su cut-102, DistPC, cache, parallelismo, three-plane, fork o GPU avviato o proposto come prosecuzione automatica in questo ciclo.
